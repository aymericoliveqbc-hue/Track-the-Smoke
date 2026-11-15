// Audit de précision : moments de consommation, équivalences, prévisions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countOccasions, continuations, occasionStarts } from '../js/domain/occasions.js';
import { puffMomentToExtend } from '../js/domain/sessions.js';
import { summarize } from '../js/domain/stats.js';

const P = (id, at, count, extra = {}) => ({ id, kind: 'consumption', categoryId: 'puff', at, status: 'done', accessories: [], puffs: { count, productId: 'pf' }, ...extra });
const J = (id, at) => ({ id, kind: 'consumption', categoryId: 'joint', at, status: 'done', accessories: [] });

test('puffs : des bouffées rapprochées forment un seul moment', () => {
  const list = [P('a', '2026-11-15T18:00', 1), P('b', '2026-11-15T18:05', 1), P('c', '2026-11-15T18:12', 1), P('d', '2026-11-15T19:30', 3), J('j', '2026-11-15T20:00')];
  assert.deepEqual([...continuations(list)].sort(), ['b', 'c']);
  assert.equal(countOccasions(list), 3); // 1 moment 18:00-18:12, 1 moment 19:30, 1 joint
  assert.deepEqual(occasionStarts(list).map((e) => e.id), ['a', 'd', 'j']);
  const s = summarize(list, { start: '2026-11-15', end: '2026-11-15' }, { trackingStart: '2026-11-15', today: '2026-11-15' });
  assert.equal(s.counts.total, 3);
  assert.equal(s.counts.entries, 5);
  assert.equal(s.counts.byCategory.puff, 2);
  assert.equal(s.puffs, 6); // les bouffées, elles, sont toutes comptées
});

test('puffs : l’écart se mesure depuis la fin du moment, et pas entre deux puffs différentes', () => {
  const merged = P('m', '2026-11-15T18:00', 9, { endAt: '2026-11-15T18:30' });
  assert.equal(countOccasions([merged, P('n', '2026-11-15T18:45', 2)]), 1); // 15 min après la fin
  assert.equal(countOccasions([merged, P('o', '2026-11-15T18:55', 2)]), 2); // 25 min après la fin
  const other = { ...P('x', '2026-11-15T18:05', 1), puffs: { count: 1, productId: 'autre' } };
  assert.equal(countOccasions([P('a', '2026-11-15T18:00', 1), other]), 2);
});

test('pavé puff : prolonger le moment en cours (< 20 min), sinon nouveau moment', () => {
  const list = [P('a', '2026-11-15T18:00', 3, { endAt: '2026-11-15T18:10' })];
  assert.equal(puffMomentToExtend(list, 'pf', '2026-11-15T18:25')?.id, 'a');
  assert.equal(puffMomentToExtend(list, 'pf', '2026-11-15T18:31'), null);
  assert.equal(puffMomentToExtend(list, 'autre', '2026-11-15T18:12'), null);
  assert.equal(puffMomentToExtend([{ ...list[0], status: 'running' }], 'pf', '2026-11-15T18:12'), null);
});

import { cigEquivalent, equivOf, equivalenceSummary, exposureOf } from '../js/domain/equivalence.js';
import { puffNicotinePerPuff } from '../js/domain/costs.js';

test('équivalent cigarette : chaque méthode selon ce qu’elle contient', () => {
  const eq = equivOf({});
  const C = (cat, extra) => ({ id: cat, kind: 'consumption', categoryId: cat, at: '2026-11-15T10:00', status: 'done', ...extra });
  assert.equal(cigEquivalent(C('cigarette', { units: { count: 1 } }), eq).value, 1);
  assert.equal(cigEquivalent(C('cigarette', { units: { count: 0.5 } }), eq).value, 0.5); // à moitié fumée
  assert.ok(Math.abs(cigEquivalent(C('rolled', { tobacco: { grams: 0.35, method: 'estimated' } }), eq).value - 0.5) < 1e-9);
  // Joint 0,20 g tabac + 0,20 g CBD : seul le tabac compte (le CBD n'a pas de nicotine).
  assert.ok(Math.abs(cigEquivalent(C('joint', { tobacco: { grams: 0.2, method: 'auto' }, cbd: { amount: 0.2, unit: 'g', molecule: 'cbd' } }), eq).value - 0.2 / 0.7) < 1e-9);
  assert.equal(cigEquivalent(C('joint', { cbd: { amount: 0.3, unit: 'g', molecule: 'cbd' } }), eq).value, 0);
  // 3 bouffées de puff ≠ 1 cigarette : 3 / 12 = 0,25.
  assert.equal(cigEquivalent(C('puff', { puffs: { count: 3 } }), eq).value, 0.25);
  // Cigare et e-liquide : non convertis tant que l'équivalence n'est pas renseignée.
  const cigar = cigEquivalent(C('cigar', { units: { count: 1, kind: 'cigars' } }), eq);
  assert.equal(cigar.converted, false); assert.equal(cigar.value, 0);
  assert.equal(cigEquivalent(C('cigar', { units: { count: 1, kind: 'cigars' } }), equivOf({ equivalence: { cigarPerCig: 4 } })).value, 4);
  assert.equal(cigEquivalent(C('vape', { liquid: { ml: 0.5 } }), eq).converted, false);
  assert.equal(cigEquivalent(C('vape', { liquid: { ml: 0.5 } }), equivOf({ equivalence: { mlPerCig: 0.1 } })).value, 5);
  // Quantité inconnue : signalée, jamais devinée.
  assert.equal(cigEquivalent(C('rolled', { tobacco: { grams: null, method: null } }), eq).converted, false);
  const sum = equivalenceSummary([C('cigarette', { units: { count: 2 } }), C('cigar', { units: { count: 1, kind: 'cigars' } })], {});
  assert.equal(sum.total, 2); assert.equal(sum.unconverted, 1); assert.equal(sum.reasons['cigare non converti'], 1);
  assert.equal(exposureOf(C('joint', {})), 'smoke'); assert.equal(exposureOf(C('puff', {})), 'vapor'); assert.equal(exposureOf(C('cbd', {})), 'other');
});

test('nicotine d’une puff : par bouffée, seulement si les données existent', () => {
  const slot = { history: [{ date: '2026-11-01', price: 0.015, size: 600 }] };
  assert.equal(puffNicotinePerPuff({ nicotineTotalMg: 40 }, slot, '2026-11-15'), 40 / 600);
  assert.equal(puffNicotinePerPuff({ puffMl: 2, nicotineMgPerMl: 20 }, slot, '2026-11-15'), 40 / 600);
  assert.equal(puffNicotinePerPuff({ nicotineMgPerMl: 20 }, slot, '2026-11-15'), null); // ml inconnu
  assert.equal(puffNicotinePerPuff({ nicotineTotalMg: 40 }, { history: [] }, '2026-11-15'), null); // bouffées annoncées inconnues
});

import { beforeMonthly, MIN_TREND_DAYS } from '../js/domain/before.js';
import { monthForecast, puffLifetime } from '../js/domain/finance.js';
import { addDays } from '../js/core/dates.js';

test('avant l’app : cigarettes, puffs et e-liquide comptent dans la dépense d’avant', () => {
  const m = beforeMonthly({ tobaccoPacksPerMonth: 2, tobaccoPackPrice: 15, cigPacksPerMonth: 4, cigPackPrice: 12, puffsPerMonth: 6, puffPrice: 9, liquidMlPerMonth: 30, liquidPricePerMl: 0.6 });
  assert.equal(m.tobacco, 30); assert.equal(m.cigarettes, 48); assert.equal(m.puffs, 54); assert.equal(m.liquid, 18);
  assert.equal(m.total, 150);
  assert.equal(MIN_TREND_DAYS, 7);
});

test('prévision de fin de mois : seulement après 7 jours de suivi', () => {
  const cost = (e) => ({ total: e.price, complete: true, missing: [], estimatedParts: [], accessories: 0 });
  const E = (day, price) => ({ id: day, kind: 'consumption', categoryId: 'cigarette', at: `${day}T10:00`, status: 'done', price, accessories: [] });
  const entries = Array.from({ length: 10 }, (_, i) => E(addDays('2026-11-06', i), 2)); // 2 €/jour du 6 au 15
  const early = monthForecast(entries, { cost, trackingStart: '2026-11-13', today: '2026-11-15' });
  assert.equal(early.ready, false); assert.equal(early.daysTracked, 3);
  const f = monthForecast(entries, { cost, trackingStart: '2026-11-06', today: '2026-11-15' });
  assert.equal(f.ready, true);
  assert.equal(f.spent, 20); // du 6 au 15
  assert.equal(f.remaining, 15); // 16 → 30 novembre
  assert.equal(f.forecast, 20 + 2 * 15);
});

test('durée de vie d’une puff : bouffées restantes et jours au rythme récent', () => {
  const prod = { id: 'pf', kind: 'puff', openedAt: '2026-11-10T00:00', finishedAt: null, refPackSize: null };
  const purchases = [{ id: 'b', productId: 'pf', date: '2026-11-10', packSize: 600, packPrice: 9 }];
  const entries = Array.from({ length: 6 }, (_, i) => P(`p${i}`, `${addDays('2026-11-10', i)}T18:00`, 50));
  const l = puffLifetime(prod, purchases, entries, '2026-11-15');
  assert.equal(l.announced, 600); assert.equal(l.recorded, 300); assert.equal(l.remaining, 300);
  assert.equal(l.perDay, 50); assert.equal(l.daysLeft, 6); assert.equal(l.reliable, true);
  assert.equal(puffLifetime({ ...prod, finishedAt: '2026-11-14T23:59' }, purchases, entries, '2026-11-15'), null);
  assert.equal(puffLifetime({ ...prod }, [], entries, '2026-11-15').remaining, null); // bouffées annoncées inconnues
});
