// mgr-ui/transfers.js — U21 B-MKT: the v2 TRANSFERS screen: this season's moves as a sortable
// table, scope tabs YOUR LEAGUE / ALL CLUBS / YOUR CLUB.

import { UI } from '../../ui/palette.js';
import { T, TR, fit } from '../../ui/kit.js';
import { tabs, table, sortRows } from '../../ui/widgets.js';
import { clubName } from '../../manager/season.js';
import { fmtMoney } from '../../manager/finance.js';
import { trfRows, mdOfWeek } from './model.js';
import { marketTabs } from './common.js';

const C = UI;
const SCOPES = [['league', 'YOUR LEAGUE'], ['all', 'ALL CLUBS'], ['club', 'YOUR CLUB']];

export function createTransfers(ms, api, shell) {
  const st = ms.v2trf || (ms.v2trf = { scope: 'league', sort: { key: 'w', dir: -1 } });
  let memo = null, colsMemo = null;
  function rows() {
    const c = api.c(), w = api.world();
    const key = `${st.scope}|${c.year}|${c.mkt?.tx?.length}|${st.sort.key}${st.sort.dir}`;
    if (memo && memo.key === key && memo.c === c) return memo.rows;
    const base = trfRows(c, w, st.scope);
    memo = { key, c, rows: st.sort.key === 'w' && st.sort.dir < 0 ? base : sortRows(base, COLS, st.sort) };
    return memo.rows;
  }
  const COLS = [
    { key: 'name', label: 'PLAYER', w: 88, sort: 'asc', ink: (r) => (r.mine ? C.Y : r.inL ? C.W : C.GR) },
    { key: 'pos', label: 'POS', w: 24, sort: 'asc', ink: C.GR },
    { key: 'from', label: 'FROM', w: 104, sort: 'asc', fmt: (r) => (r.from ? clubName(api.world(), r.from) : 'FREE AGENT'), value: (r) => (r.from ? clubName(api.world(), r.from) : ''), ink: (r) => (r.from === api.c().user.club ? C.Y : C.W) },
    { key: 'to', label: 'TO', w: 104, sort: 'asc', fmt: (r) => clubName(api.world(), r.to), value: (r) => clubName(api.world(), r.to), ink: (r) => (r.to === api.c().user.club ? C.Y : C.W) },
    { key: 'fee', label: 'FEE', w: 46, align: 'r', sort: 'desc', fmt: (r) => (r.fee ? fmtMoney(r.fee) : '-') },
    { key: 'kind', label: 'TYPE', w: 36, sort: 'asc', ink: (r) => (r.kind === 'LOAN' ? C.CY : r.kind === 'TRIB' ? C.Y : C.GR) },
    { key: 'w', label: 'WHEN', w: 38, align: 'r', sort: 'desc', fmt: (r) => mdOfWeek(api.c(), r.w), ink: C.GR },
  ];

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'transfers');
    const L = ui.layer, c = api.c();
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y1 = rect.y1 - 3;
    let Y0 = rect.y0 + 3;
    if (compact) { marketTabs(ui, api, X0, Y0, 'trf'); Y0 += 15; }
    const si = SCOPES.findIndex((s) => s[0] === st.scope);
    tabs(ui, 'tr:scope', X0, Y0, SCOPES.map((s) => s[1]), si, (i) => { st.scope = SCOPES[i][0]; memo = null; }, { group: 'scope' });
    const list = rows();
    TR(L, fit(`${list.length} MOVES IN ${c.season}`, 160), X1 - 2, Y0 + 3, C.CY);
    // FROM / TO share the width the other columns leave (no empty right side; compact: narrower)
    const fw = Math.max(60, Math.min(150, ((X1 - X0 - 248) / 2) | 0));
    if (!colsMemo || colsMemo.fw !== fw) colsMemo = { fw, cols: COLS.map((x) => (x.key === 'from' || x.key === 'to' ? { ...x, w: fw } : x)) };
    const cols = colsMemo.cols;
    table(ui, 'tr:list', [X0, Y0 + 15, X1, Y1], {
      columns: cols, rows: list, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; memo = null; },
      rowKey: (r) => r.i, selectOnFocus: false,
      rowHelp: (r) => `${r.name}: ${r.from ? clubName(api.world(), r.from) : 'FREE AGENT'} TO ${clubName(api.world(), r.to)}${r.fee ? ` FOR ${fmtMoney(r.fee)}` : ''}`,
      empty: 'NO MOVES YET',
    });
    void T;
  }
  return { id: 'trf', draw, event: () => false, state: st };
}
