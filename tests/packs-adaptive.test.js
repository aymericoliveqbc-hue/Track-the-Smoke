import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrate, autoUpdates, autoEstimateFor, packRemaining, packUsage, newPack, OPEN_RESERVE } from '../js/domain/autoqty.js';
import { defaultSettings } from '../js/domain/models.js';
import { addDays } from '../js/core/dates.js';

const near = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const settings = defaultSettings();
let n = 0;
const rolled = (at) => ({ id: `r${n++}`, kind: 'consumption', categoryId: 'rolled', at, tobacco: { grams: null, method: 'auto', productId: null }, cbd: null, accessories: [] });
const cig = (at, count = 1, productId = 'prd_cig') => ({ id: `c${n++}`, kind: 'consumption', categoryId: 'cigarette', at, units: { count, kind: 'cigarettes', productId, method: 'counted' } });
const day = (i, h = 12) => `${addDays('2026-11-01', i)}T${String(h).padStart(2, '0')}:00`;

function apply(entries, packs) {
  const c = calibrate(entries, packs, settings);
  const up = new Map(autoUpdates(entries, c).map((e) => [e.id, e]));
  return { c, entries: entries.map((e) => up.get(e.id) || e) };
}

// Paquet précédent : 30 g pour seulement 20 roulées → 1,5 g par roulée (k = 5).
function history() {
  const entries = []; for (let i = 0; i < 20; i++) entries.push(rolled(day(i % 10, 8 + (i % 2) * 6)));
  const old = { ...newPack({ productId: 'prd_tobacco', kind: 'tobacco', size: 30, openedAt: '2026-10-31T20:00' }), finishedAt: day(10, 0) };
  return { entries, old };
}

test('paquet en cours : le calcul ne déclare plus vide un paquet qu’on continue d’utiliser', () => {
  const { entries, old } = history();
  const cur = newPack({ productId: 'prd_tobacco', kind: 'tobacco', size: 30, openedAt: day(10, 1) });
  // 37 roulées dans le nouveau paquet : au rythme appris (1,5 g), il serait vide dès la 20e.
  for (let i = 0; i < 37; i++) entries.push(rolled(day(10 + Math.floor(i / 4), 8 + (i % 4) * 3)));
  const { c, entries: up } = apply(entries, [old, cur]);
  const adj = c.openAdjust.get(cur.id);
  assert.ok(adj, 'ajustement en direct attendu');
  near(adj.kBefore, 5, 1e-9);
  near(adj.k, (30 - 30 * OPEN_RESERVE) / (37 * 0.3), 1e-9);
  const r = packRemaining(cur, up, settings);
  near(r.remaining, 3, 0.2); // « presque vide », pas vide
  // Une nouvelle roulée utilise l’estimation ajustée.
  const est = autoEstimateFor(rolled(day(20)), 'tobacco', settings, c);
  assert.equal(est.basis, 'open');
  near(est.amount, 0.3 * adj.k);
});

test('paquet terminé après 37 roulées : la quantité par roulée devient 30 / 37', () => {
  const { entries, old } = history();
  const cur = newPack({ productId: 'prd_tobacco', kind: 'tobacco', size: 30, openedAt: day(10, 1) });
  for (let i = 0; i < 37; i++) entries.push(rolled(day(10 + Math.floor(i / 4), 8 + (i % 4) * 3)));
  cur.finishedAt = day(20, 0);
  const { c, entries: up } = apply(entries, [old, cur]);
  assert.equal(c.openAdjust.size, 0);
  const usage = packUsage(cur, up, settings);
  assert.equal(usage[0].key, 'rolled');
  assert.equal(usage[0].count, 37);
  near(usage[0].avg, 30 / 37, 0.01);
  // Le paquet le plus récent pèse plus que l’ancien dans la moyenne.
  const k = c.byProduct.get('prd_tobacco').k;
  assert.ok(Math.abs(k - 30 / 11.1) < Math.abs(k - 5), `k=${k}`);
});

test('pas d’ajustement tant que le paquet n’est pas censé être vide', () => {
  const entries = []; for (let i = 0; i < 10; i++) entries.push(rolled(day(i)));
  const cur = newPack({ productId: 'prd_tobacco', kind: 'tobacco', size: 30, openedAt: day(0, 1) });
  const { c } = apply(entries, [cur]);
  assert.equal(c.openAdjust.size, 0);
});

test('paquet de cigarettes : décompte exact', () => {
  const s = { ...settings, defaultProducts: { ...settings.defaultProducts, cigarettes: 'prd_cig' } };
  const pack = newPack({ productId: 'prd_cig', kind: 'cigarettes', size: 20, openedAt: day(0, 7) });
  const entries = [cig(day(0, 8)), cig(day(0, 12), 0.5), cig(day(1, 9), 1, null), cig(day(1, 10), 1, 'prd_other')];
  const r = packRemaining(pack, entries, s);
  assert.equal(r.exact, true);
  near(r.remaining, 16.5, 1e-9); // l'autre marque, sans paquet ouvert, compte aussi
  // Les cigarettes ne passent pas par le calcul des grammes.
  const c = calibrate(entries, [pack], s);
  assert.equal(c.segments.length, 0);
  assert.equal(packUsage(pack, entries, s)[0].count, 3);
});

test('cigarettes d’une autre marque ou sans produit : retirées du paquet ouvert', () => {
  const s = { ...settings, defaultProducts: { ...settings.defaultProducts, cigarettes: 'prd_old' } };
  const pack = newPack({ productId: 'prd_cig', kind: 'cigarettes', size: 20, openedAt: day(0, 7) });
  const entries = [cig(day(0, 8), 1, 'prd_old'), cig(day(0, 9), 1, null), cig(day(0, 10)), cig(day(0, 6))];
  near(packRemaining(pack, entries, s, [pack]).remaining, 17, 1e-9);
  // Deux paquets ouverts de marques différentes : chacun garde les siennes.
  const other = newPack({ productId: 'prd_old', kind: 'cigarettes', size: 20, openedAt: day(0, 5) });
  near(packRemaining(pack, entries, s, [pack, other]).remaining, 19, 1e-9);
});
