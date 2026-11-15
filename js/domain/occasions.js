// Moments de consommation.
//
// Une consommation « compte » pour un moment : une cigarette, un joint, une
// session de vape. Les bouffées de puff notées par petites touches (+1, +3…)
// ne doivent pas compter comme autant de consommations : des bouffées
// rapprochées forment UN moment. Le regroupement est calculé à la lecture,
// sans jamais modifier les saisies enregistrées.

import { minutesBetween } from '../core/dates.js';

/** Écart maximal (minutes) entre deux saisies de bouffées d'un même moment. */
export const PUFF_GAP_MIN = 20;

const isPuffEntry = (e) => e.kind === 'consumption' && e.categoryId === 'puff' && e.status !== 'running' && !!e.puffs;
const endOfEntry = (e) => (e.endAt && e.endAt >= e.at ? e.endAt : e.at);
const productOf = (e) => e.puffs?.productId || null;

/**
 * Identifiants des saisies qui prolongent un moment déjà commencé
 * (bouffées de la même puff à moins de PUFF_GAP_MIN minutes de la précédente).
 */
export function continuations(entries, gapMin = PUFF_GAP_MIN) {
  const puffs = entries.filter(isPuffEntry).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const out = new Set();
  const lastEnd = new Map(); // produit → fin du moment en cours
  for (const e of puffs) {
    const key = productOf(e) || '_';
    const prev = lastEnd.get(key);
    const gap = prev ? minutesBetween(prev, e.at) : null;
    if (prev && gap != null && gap >= 0 && gap <= gapMin) out.add(e.id);
    const end = endOfEntry(e);
    lastEnd.set(key, prev && prev > end ? prev : end);
  }
  return out;
}

/** Nombre de moments de consommation dans une liste. */
export function countOccasions(list, gapMin = PUFF_GAP_MIN) {
  const cons = list.filter((e) => e.kind === 'consumption');
  return cons.length - continuations(cons, gapMin).size;
}

/** Saisies qui ouvrent un moment (pour les intervalles, les heures de début…). */
export function occasionStarts(list, gapMin = PUFF_GAP_MIN) {
  const cons = list.filter((e) => e.kind === 'consumption');
  const cont = continuations(cons, gapMin);
  return cons.filter((e) => !cont.has(e.id));
}
