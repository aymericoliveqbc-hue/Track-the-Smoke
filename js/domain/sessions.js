// Sessions : début / fin, durées, intervalles, temps sans consommation.
//
// Distinction stricte :
//  - temps passé à consommer   = Σ (fin − début) des sessions chronométrées ;
//  - intervalle entre consommations = début(n+1) − début(n) ;
//  - temps sans consommation   = début(n+1) − fin(n) (ou début(n) si pas de fin).
// Une session « en cours » n'entre dans aucune durée.

import { minutesBetween } from '../core/dates.js';
import { coverage, entriesIn, isConsumption, sessionMinutes, mean } from './stats.js';
import { occasionStarts, PUFF_GAP_MIN } from './occasions.js';

export const isRunning = (e) => e.kind === 'consumption' && e.status === 'running';

export function runningSessions(entries) {
  return entries.filter(isRunning).sort((a, b) => (a.at < b.at ? -1 : 1));
}

/**
 * Moment de puff à prolonger : dernière saisie de bouffées de la même puff,
 * terminée il y a au plus PUFF_GAP_MIN minutes (sinon null : nouveau moment).
 */
export function puffMomentToExtend(entries, productId, now, gapMin = PUFF_GAP_MIN) {
  let best = null;
  for (const e of entries) {
    if (e.kind !== 'consumption' || e.categoryId !== 'puff' || e.status === 'running' || !e.puffs || e.at > now) continue;
    if ((e.puffs.productId || null) !== (productId || null)) continue;
    if (!best || endOf(e) > endOf(best)) best = e;
  }
  if (!best) return null;
  const gap = minutesBetween(endOf(best), now);
  return gap != null && gap >= 0 && gap <= gapMin ? best : null;
}

/** Moment où une consommation s'est terminée : heure de fin si renseignée, sinon heure de début. */
export function endOf(e) {
  return e.status !== 'running' && e.endAt && e.endAt >= e.at ? e.endAt : e.at;
}

/**
 * Temps écoulé depuis la dernière consommation, compté depuis sa FIN.
 * Une session en cours n'est pas « finie » : running = true, sinceMin = null.
 * Les saisies datées dans le futur sont ignorées.
 * @returns {{ last: object|null, running: boolean, sinceMin: number|null }}
 */
export function sinceLastConsumption(entries, pred, now) {
  let last = null; let running = false;
  for (const e of entries) {
    if (!isConsumption(e) || !pred(e) || e.at > now) continue;
    if (e.status === 'running') { running = true; continue; }
    if (!last || endOf(e) > endOf(last)) last = e;
  }
  if (running) return { last, running: true, sinceMin: null };
  if (!last) return { last: null, running: false, sinceMin: null };
  const end = endOf(last) > now ? now : endOf(last);
  return { last, running: false, sinceMin: Math.max(0, minutesBetween(end, now)) };
}

/**
 * Sessions en cours depuis au moins `reminderMin` minutes (rappel de fin,
 * session probablement oubliée). reminderMin <= 0 : rappel désactivé.
 */
export function overdueSessions(entries, now, reminderMin) {
  if (!(reminderMin > 0)) return [];
  return runningSessions(entries).filter((e) => {
    const m = minutesBetween(e.at, now);
    return m != null && m >= reminderMin;
  });
}

/** Session en cours « identique » (même méthode et même produit). */
export function duplicateRunning(entries, categoryId, productId = null) {
  return entries.find((e) => isRunning(e) && e.categoryId === categoryId && (productId == null || productIdOf(e) === productId)) || null;
}

export function productIdOf(e) {
  return e.units?.productId || e.liquid?.productId || e.puffs?.productId || e.tobacco?.productId || e.cbd?.productId || null;
}

/** Termine une session : maintenant, ou à une heure donnée (jamais avant le début). */
export function finishSession(e, endAt, { completion = 'done' } = {}) {
  const d = minutesBetween(e.at, endAt);
  if (d == null || d < 0) throw new Error('L’heure de fin doit être après le début.');
  return { ...e, endAt, status: 'done', completion: e.completion || completion };
}

export function sessionStats(entries, range, ctx, { categoryLabel = (id) => id, productLabel = (id) => id } = {}) {
  const cov = coverage(range, ctx.trackingStart, ctx.today);
  if (!cov) return null;
  const list = occasionStarts(entriesIn(entries, cov).filter((e) => isConsumption(e) && e.status !== 'running')).sort((a, b) => (a.at < b.at ? -1 : 1));
  const timed = list.filter((e) => sessionMinutes(e) != null);
  const group = (keyFn, labelFn) => {
    const m = new Map();
    for (const e of timed) {
      const k = keyFn(e); if (!k) continue;
      const slot = m.get(k) || { id: k, label: labelFn(k), durations: [] };
      slot.durations.push(sessionMinutes(e));
      m.set(k, slot);
    }
    return [...m.values()].map((x) => ({ ...x, avg: mean(x.durations).value, n: x.durations.length, total: x.durations.reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.n - a.n);
  };
  const intervals = [];
  const gaps = [];
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1]; const cur = list[i];
    const iv = minutesBetween(prev.at, cur.at);
    if (iv != null && iv >= 0) intervals.push(iv);
    const gap = minutesBetween(prev.endAt && prev.status !== 'running' ? prev.endAt : prev.at, cur.at);
    if (gap != null && gap >= 0) gaps.push(gap);
  }
  const totalMin = timed.reduce((t, e) => t + sessionMinutes(e), 0);
  // Durée par jour : une session qui traverse minuit est rattachée à son jour de début.
  const byDay = new Map();
  for (const e of timed) byDay.set(e.at.slice(0, 10), (byDay.get(e.at.slice(0, 10)) || 0) + sessionMinutes(e));
  return {
    coverage: cov,
    count: list.length,
    timed: timed.length,
    totalMin,
    perDayMin: totalMin / cov.days,
    perWeekMin: (totalMin / cov.days) * 7,
    avgDuration: mean(timed.map(sessionMinutes)),
    byMethod: group((e) => e.categoryId, categoryLabel),
    byProduct: group((e) => productIdOf(e), productLabel),
    avgInterval: mean(intervals),
    avgGap: mean(gaps),
    longestGap: gaps.length ? Math.max(...gaps) : null,
    byDay,
  };
}
