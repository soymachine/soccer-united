// U17/M1 — name alteration and invented names (tools/data/manager/names.mjs). Invented names only: the check of
// every real name in the cache runs tool-side (tools/data/manager/build.mjs writes data/manager-cache/build/<year>-audit.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { alterName, alterWord, alterIsDifferent, splitName, genName, rng32, fnv1a } from '../tools/data/manager/names.mjs';
import { fold } from '../tools/data/manager/wikitext.mjs';

const INVENTED = ['Gaspard Lemoulin', 'Holger Brinkwerth', 'Ottavio Brembilla', 'Íñigo Zuloarte', 'Tam Quillby', 'Dax', 'Ze Pombinho',
  'Jean-Rémi Vautrain', 'Kees van der Plas', 'Brannoc Ahearne', 'Ollo Bi', 'Ugo', 'Marlon Tetteh-Adjei', 'Piet de Wolf', 'Sandro Ass',
  'Ronny Kauz', 'Lars Øvrebø', 'Stuart McFennick', 'Aitor Ibarrabide II', 'Mbaye Sow Jr.'];

test('altered name never folds to the real name (surname and full name)', () => {
  for (const real of INVENTED) for (const nat of [null, 'ENG', 'ESP', 'GER', 'ITA', 'FRA']) {
    const { name, short } = alterName(real, 'k', nat);
    assert.ok(alterIsDifferent(real, name), `${real} → ${name}`);
    assert.notEqual(fold(short), fold(splitName(real).surname.toUpperCase()), `${real} → ${short}`);
  }
});

test('altered names are deterministic and keep the shipped shape', () => {
  assert.deepEqual(alterName('Gaspard Lemoulin', 'Q1', 'FRA'), alterName('Gaspard Lemoulin', 'Q1', 'FRA'));
  const a = alterName('Jean-Rémi Vautrain', 'x', 'FRA');
  assert.match(a.name, /^J\.-R\. \S+$/);
  assert.equal(a.short, a.name.split(' ').pop().toUpperCase());
  const m = alterName('Dax', 'x');
  assert.ok(!m.name.includes('.'), 'mononym keeps one word');
  const s = alterName('Aitor Ibarrabide II', 'x', 'ESP');
  assert.match(s.name, / II$/);
  assert.match(alterName('Kees van der Plas', 'x', 'NED').name, /^K\. van der \S+$/);
  assert.match(a.shortAscii ?? a.short, /^[A-Z .'-]+$/);
});

test('alterWord always changes short words too', () => {
  for (const w of ['Bi', 'Ugo', 'Sow', 'Ass', 'Ox']) for (let s = 0; s < 30; s++) assert.notEqual(fold(alterWord(w, s)), fold(w));
});

test('splitName handles particles and suffixes', () => {
  assert.deepEqual(splitName('Kees van der Plas'), { first: 'Kees', surname: 'van der Plas' });
  assert.deepEqual(splitName('Mbaye Sow Jr.'), { first: 'Mbaye', surname: 'Sow' });
  assert.deepEqual(splitName('Ugo'), { first: '', surname: 'Ugo' });
});

test('generated names come from the nationality bank and are seeded', () => {
  const a = genName('ITA', rng32(fnv1a('s1'))), b = genName('ITA', rng32(fnv1a('s1')));
  assert.deepEqual(a, b);
  assert.match(a.name, /^[A-ZÁÉÍÓÚÄÖÜ]\. /);
  const unknown = genName('XYZ', rng32(1));
  assert.ok(unknown.name.length > 3);
});
