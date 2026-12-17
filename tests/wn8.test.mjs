import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastN, rollingWn8, summarize, wn8Band, wn8FromRatios } from '../docs/js/wn8.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('all ratios = 1 gives 1565', () => {
  close(wn8FromRatios({ rDAMAGE: 1, rSPOT: 1, rFRAG: 1, rDEF: 1, rWIN: 1 }), 980 + 210 + 155 + 75 + 145);
});

test('all ratios 0 gives 0', () => {
  assert.equal(wn8FromRatios({ rDAMAGE: 0, rSPOT: 0, rFRAG: 0, rDEF: 0, rWIN: 0 }), 0);
});

test('hand-computed example', () => {
  const r = { rDAMAGE: 1.3, rSPOT: 0.9, rFRAG: 1.1, rDEF: 0.5, rWIN: 1.05 };
  const rWINc = (1.05 - 0.71) / 0.29;
  const rDAMAGEc = (1.3 - 0.22) / 0.78;
  const rFRAGc = Math.min(rDAMAGEc + 0.2, (1.1 - 0.12) / 0.88);
  const rSPOTc = Math.min(rDAMAGEc + 0.1, (0.9 - 0.38) / 0.62);
  const rDEFc = Math.min(rDAMAGEc + 0.1, (0.5 - 0.1) / 0.9);
  const want = 980 * rDAMAGEc + 210 * rDAMAGEc * rFRAGc + 155 * rFRAGc * rSPOTc + 75 * rDEFc * rFRAGc + 145 * Math.min(1.8, rWINc);
  close(wn8FromRatios(r), want);
});

test('frag/spot/def are capped by damage', () => {
  // rDAMAGEc = 0 → rFRAGc ≤ 0.2, rSPOTc ≤ 0.1, rDEFc ≤ 0.1
  const v = wn8FromRatios({ rDAMAGE: 0.22, rSPOT: 5, rFRAG: 5, rDEF: 5, rWIN: 0 });
  close(v, 155 * 0.2 * 0.1 + 75 * 0.1 * 0.2);
});

test('win component capped at 1.8', () => {
  const a = wn8FromRatios({ rDAMAGE: 0, rSPOT: 0, rFRAG: 0, rDEF: 0, rWIN: 10 });
  close(a, 145 * 1.8);
});

test('negative components clamp to 0', () => {
  const v = wn8FromRatios({ rDAMAGE: 0.1, rSPOT: 0.1, rFRAG: 0.05, rDEF: 0.01, rWIN: 0.5 });
  assert.equal(v, 0);
});

const EV = { 1: [1000, 1, 1, 1, 50], 2: [2000, 2, 0.5, 0.5, 50] };

test('summarize: exactly expected on one tank → 1565', () => {
  const s = summarize([{ tank_id: 1, battles: 10, wins: 5, damage: 10000, spotted: 10, frags: 10, def: 10 }], EV);
  close(s.wn8, 1565);
  assert.equal(s.wn8Battles, 10);
});

test('summarize is sample-level, not average of per-tank WN8', () => {
  const rows = [
    { tank_id: 1, battles: 10, wins: 7, damage: 15000, spotted: 5, frags: 12, def: 2 },
    { tank_id: 2, battles: 30, wins: 12, damage: 45000, spotted: 70, frags: 14, def: 20 },
  ];
  const s = summarize(rows, EV);
  const exp = { d: 1000 * 10 + 2000 * 30, s: 10 + 60, f: 10 + 15, def: 10 + 15, w: 50 * 40 };
  const want = wn8FromRatios({ rDAMAGE: 60000 / exp.d, rSPOT: 75 / exp.s, rFRAG: 26 / exp.f, rDEF: 22 / exp.def, rWIN: (100 * 19) / exp.w });
  close(s.wn8, want);
});

test('tanks without expected values are excluded and reported', () => {
  const s = summarize(
    [
      { tank_id: 1, battles: 10, wins: 5, damage: 10000, spotted: 10, frags: 10, def: 10 },
      { tank_id: 999, battles: 3, wins: 3, damage: 9000, spotted: 9, frags: 9, def: 9 },
    ],
    EV,
  );
  close(s.wn8, 1565);
  assert.equal(s.battles, 13);
  assert.equal(s.wn8Battles, 10);
  assert.deepEqual(s.missing, [999]);
  assert.equal(s.missingBattles, 3);
});

test('summarize with no battles → wn8 null', () => {
  assert.equal(summarize([], EV).wn8, null);
});

test('lastN splits the boundary record proportionally', () => {
  const recs = [
    { tank_id: 1, battles: 1, wins: 1, damage: 100 },
    { tank_id: 1, battles: 4, wins: 2, damage: 400 },
    { tank_id: 1, battles: 1, wins: 0, damage: 50 },
  ];
  const { rows, battles, boundary } = lastN(recs, 3);
  assert.equal(battles, 3);
  assert.equal(boundary, 4);
  assert.equal(rows.length, 2);
  close(rows[1].battles, 2);
  close(rows[1].damage, 200);
  close(rows[1].wins, 1);
});

test('lastN exact boundary has no approximation', () => {
  const { boundary, battles } = lastN([{ battles: 2 }, { battles: 3 }, { battles: 1 }], 5);
  assert.equal(boundary, 0);
  assert.equal(battles, 5);
});

test('rollingWn8 window', () => {
  const recs = [
    { ts: 1, tank_id: 1, battles: 1, wins: 1, damage: 1000, spotted: 1, frags: 1, def: 1 },
    { ts: 2, tank_id: 1, battles: 1, wins: 0, damage: 0, spotted: 0, frags: 0, def: 0 },
    { ts: 3, tank_id: 1, battles: 1, wins: 1, damage: 1000, spotted: 1, frags: 1, def: 1 },
  ];
  const pts = rollingWn8(recs, EV, 1);
  assert.equal(pts.length, 3);
  assert.equal(pts[1].wn8, 0);
  assert.ok(pts[2].wn8 > 1565); // one won battle with expected values → rWIN = 2
});

test('original WN8 colour bands (WN Efficiency)', () => {
  const cases = [
    [0, '#000000'], [299, '#000000'], [300, '#cd3333'], [599, '#cd3333'], [600, '#d77900'], [899, '#d77900'],
    [900, '#d7b600'], [1249, '#d7b600'], [1250, '#6d9521'], [1599, '#6d9521'], [1600, '#4c762e'], [1899, '#4c762e'],
    [1900, '#4a92b7'], [2349, '#4a92b7'], [2350, '#83579d'], [2899, '#83579d'], [2900, '#5a3175'], [5000, '#5a3175'],
  ];
  for (const [v, c] of cases) assert.equal(wn8Band(v).color, c, `WN8 ${v}`);
  assert.equal(wn8Band(1565).label, 'Добре');
  assert.equal(wn8Band(null), null);
});
