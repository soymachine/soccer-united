// fetch.mjs — slow, polite Wikipedia/Wikidata fetcher with a local on-disk cache.
//   • Generic User-Agent (no personal contact data).
//   • One request at a time, ≥ MIN_GAP_MS between requests (all hosts together).
//   • 429/5xx → wait Retry-After (or exponential backoff 2,4,8… s, capped), up to MAX_TRIES.
//   • Cache: data/manager-cache/raw/ (git-ignored). A cached answer (including "missing") is never refetched.
// Wikitext comes from index.php?action=raw (the action API answers 429 to this environment);
// Wikidata facts come from the SPARQL endpoint in batches.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const USER_AGENT = 'SoccerUnitedDataProbe/0.1 (research tool)';
const MIN_GAP_MS = 1100;
const MAX_TRIES = 7;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Fetcher {
  constructor({ cacheDir, minGapMs = MIN_GAP_MS, offline = false, log = () => {} } = {}) {
    this.dir = path.join(cacheDir, 'raw');
    fs.mkdirSync(this.dir, { recursive: true });
    this.minGap = minGapMs;
    this.offline = offline;
    this.log = log;
    this.last = 0;
    this.stats = { network: 0, cacheHits: 0, retries: 0, http429: 0, bytes: 0, waitMs: 0 };
  }

  snapshot() { return { ...this.stats, at: Date.now() }; }

  file(key, ext) {
    const h = crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
    const slug = key.replace(/^https?:\/\/[^/]+/, '').replace(/[^\w.-]+/g, '_').slice(0, 80);
    return path.join(this.dir, `${slug}.${h}.${ext}`);
  }

  async request(url, init = {}) {
    for (let attempt = 1; ; attempt++) {
      const wait = this.last + this.minGap - Date.now();
      if (wait > 0) { this.stats.waitMs += wait; await sleep(wait); }
      this.last = Date.now();
      this.stats.network++;
      let res;
      try {
        res = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, 'Api-User-Agent': USER_AGENT, ...(init.headers ?? {}) } });
      } catch (err) {
        if (attempt >= MAX_TRIES) throw err;
        this.stats.retries++;
        await sleep(Math.min(60000, 2000 * 2 ** (attempt - 1)));
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        if (res.status === 429) this.stats.http429++;
        if (attempt >= MAX_TRIES) throw new Error(`HTTP ${res.status} after ${attempt} tries: ${url}`);
        const ra = parseFloat(res.headers.get('retry-after'));
        const backoff = Math.min(120000, Math.max(Number.isFinite(ra) ? ra * 1000 : 0, 2000 * 2 ** (attempt - 1)));
        this.stats.retries++;
        this.log(`  ${res.status} → wait ${Math.round(backoff / 1000)} s (${attempt}/${MAX_TRIES})`);
        await res.arrayBuffer().catch(() => {});
        this.stats.waitMs += backoff;
        await sleep(backoff);
        continue;
      }
      const body = await res.text();
      this.stats.bytes += body.length;
      return { status: res.status, body };
    }
  }

  async cached(key, ext, produce) {
    const f = this.file(key, ext);
    if (fs.existsSync(f)) { this.stats.cacheHits++; return JSON.parse(fs.readFileSync(f, 'utf8')); }
    if (this.offline) return null;
    const val = await produce();
    fs.writeFileSync(f, JSON.stringify(val));
    return val;
  }

  /** Raw wikitext of a Wikipedia article (default enwiki), following up to 3 redirects. → { title, text } | null (missing). */
  async wikitext(title, hops = 0, lang = 'en') {
    const t = title.replace(/ /g, '_');
    const url = `https://${lang}.wikipedia.org/w/index.php?title=${encodeURIComponent(t)}&action=raw`;
    const got = await this.cached(url, 'json', async () => {
      const r = await this.request(url);
      return r.status === 200 ? { title, text: r.body } : { title, missing: true, status: r.status };
    });
    if (!got || got.missing) return null;
    // #REDIRECT (en) and its local spellings (fr #REDIRECTION, de #WEITERLEITUNG, it #RINVIA, es #REDIRECCIÓN)
    const red = got.text.match(/^\s*#(?:REDIRECT|REDIRECTION|WEITERLEITUNG|RINVIA|RIMANDO|REDIRECCI[OÓ]N)\s*:?\s*\[\[([^\]|#]+)/i);
    if (red && hops < 3) {
      const res = await this.wikitext(red[1].trim(), hops + 1, lang);
      return res ? { ...res, redirectedFrom: title } : null;
    }
    return { title: got.title, text: got.text };
  }

  /** SPARQL SELECT on query.wikidata.org → parsed JSON (cached by query text). */
  async sparql(query) {
    const key = `sparql:${query}`;
    return this.cached(key, 'json', async () => {
      const r = await this.request('https://query.wikidata.org/sparql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
        body: new URLSearchParams({ query }).toString(),
      });
      if (r.status !== 200) return { error: r.status, results: { bindings: [] } };
      return JSON.parse(r.body);
    });
  }
}
