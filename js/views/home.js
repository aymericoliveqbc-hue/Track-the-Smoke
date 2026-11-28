// ACCUEIL — épuré : la journée en un coup d'œil, quatre gestes, la semaine.

import { h } from '../ui/dom.js';
import { icon, logo } from '../ui/icons.js';
import { art, sprig } from '../ui/art.js';
import { card, badge } from '../ui/components.js';
import { barChart, COLORS } from '../ui/charts.js';
import { entryRow, nightRow, entriesOfDay } from '../ui/entries.js';
import { openCravingForm, quickLog, openQuickAdd } from '../ui/forms.js';
import { orderedCategories, runningCard } from '../ui/record.js';
import { openHabits } from './profile.js';
import { state, derived, isDemo, catById, saveSettings } from '../core/store.js';
import { addDays, formatDayLong, WEEKDAYS_LETTER, weekday, nowLocal, minutesSince, formatElapsed } from '../core/dates.js';
import { fmtGrams, fmtMoney, fmtNum } from '../core/format.js';
import { summarize, dailySeries, measures } from '../domain/stats.js';
import { observationStatus } from '../domain/goals.js';
import { CAT } from '../domain/models.js';
import { pendingReminders, dismissReminder } from '../app-reminders.js';
import { sinceLastConsumption } from '../domain/sessions.js';
import { followRows, openPackForm, cigarettesLeft } from './packs.js';
import { homeProjectRow } from './projects.js';
import { beforeHomeCard, openBeforeForm } from './before.js';
import { beforeMonthly } from '../domain/before.js';

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Bonne nuit' : hr < 12 ? 'Bonjour' : hr < 18 ? 'Bon après-midi' : 'Bonsoir';
}

export const sleepOn = () => state.settings.features?.sleep === true;

/** Dernier bouton touché : sert à l'animation « +1 » au rendu suivant. */
let lastTap = { id: null, at: 0 };

export function renderHome() {
  const { ctx, today } = derived();
  const root = h('div', { class: 'view view-home' });

  root.append(h('header', { class: 'home-head' },
    h('div', null, h('span', { class: 'brand-date' }, formatDayLong(today)), h('h1', { class: 'hello' }, greeting())),
    isDemo() ? badge('Démo', 'orange') : logo(34)));

  const r = pendingReminders().filter((x) => sleepOn() || !/nuit|sommeil/i.test(`${x.id} ${x.text}`))[0];
  if (r) {
    root.append(h('div', { class: 'reminder' },
      h('button', { class: 'reminder-main', onclick: () => { dismissReminder(r.id); r.action(); } }, icon(r.icon, 18), h('span', null, r.text)),
      h('button', { class: 'icon-btn', 'aria-label': 'Masquer', onclick: () => { dismissReminder(r.id); window.dispatchEvent(new Event('tts:render')); } }, icon('close', 16))));
  }

  const run = runningCard();
  if (run) root.append(run);
  const fresh = Date.now() - lastTap.at < 1200;
  root.append(todayCard(ctx, today, fresh));
  root.append(pad(ctx, today, fresh ? lastTap.id : null));
  if (beforeMonthly(state.settings.before)) { const sav = beforeHomeCard(); if (sav) root.append(sav); }
  const follow = followCard();
  if (follow) root.append(follow);

  const list = entriesOfDay(today).slice().reverse();
  const night = sleepOn() ? state.nights.find((n) => n.date === addDays(today, -1)) : null;
  if (list.length || night) {
    root.append(h('section', { class: 'stack-sm' },
      h('div', { class: 'section-title' }, h('h2', null, 'Aujourd’hui'), h('a', { class: 'link', href: '#/journal' }, 'Tout le journal')),
      h('div', { class: 'timeline card' }, list.slice(0, 5).map((e) => entryRow(e)), list.length < 5 && night ? nightRow(night) : null)));
  }
  return root;
}

/* « À suivre » : paquets, puff, projet et au plus deux suggestions de configuration. */
const dismissed = (id) => (state.settings.dismissedTips || []).includes(id);
const dismissTip = (id) => saveSettings({ dismissedTips: [...(state.settings.dismissedTips || []), id] });

function nudge(id, title, sub, onclick, extraClass = '') {
  return h('div', { class: 'follow-row nudge' },
    h('button', { class: `nudge-main ${extraClass}`, onclick }, h('span', { class: 'nudge-dot' }, icon('sparkle', 14)),
      h('span', { class: 'follow-main' }, h('b', null, title), h('span', { class: 'muted small' }, sub))),
    h('button', { class: 'icon-btn', 'aria-label': 'Masquer cette suggestion', onclick: () => dismissTip(id) }, icon('close', 14)));
}

function followCard() {
  const rows = [...followRows(), homeProjectRow()].filter(Boolean);
  const tips = [];
  const enabled = state.settings.habits?.enabled || [];
  const usesGrams = !enabled.length || enabled.some((id) => ['joint', 'rolled', 'cbd', 'pipe', 'cigarette'].includes(id));
  if (!beforeMonthly(state.settings.before) && !dismissed('before')) tips.push(nudge('before', 'Combien dépensais-tu avant ?', 'Pour voir tes économies dès aujourd’hui', openBeforeForm));
  if (usesGrams && !state.packs.some((p) => !p.finishedAt) && !dismissed('packs')) tips.push(nudge('packs', 'Ton paquet en cours', 'Tabac, cigarettes ou CBD : l’app suit ce qu’il reste', () => openPackForm(), 'pack-cta'));
  if (!rows.length && !tips.length) return null;
  return h('section', { class: 'stack-sm' },
    h('div', { class: 'section-title' }, h('h2', null, 'À suivre')),
    h('div', { class: 'card follow' }, ...rows, ...tips));
}

function todayCard(ctx, today, bump = false) {
  const s = summarize(state.entries, { start: today, end: today }, ctx);
  const week = summarize(state.entries, { start: addDays(today, -7), end: addDays(today, -1) }, ctx);
  const obs = observationStatus(state.settings, today);
  const avg = week.coverage ? week.counts.total / week.coverage.days : null;
  const total = s.counts.total;
  let compare = null;
  if (avg != null && avg > 0) {
    const diff = total - avg;
    compare = diff <= -0.5 ? { tone: 'good', text: `${fmtNum(Math.abs(diff), 0)} de moins que d’habitude` }
      : diff >= 0.5 ? { tone: 'neutral', text: `habituellement ${fmtNum(avg, 1)}` }
        : { tone: 'neutral', text: 'comme d’habitude' };
  }
  const qty = [...heroQuantities(s).filter((q) => !q.includes('€')), s.cigEq.total > 0 ? `≈ ${fmtNum(s.cigEq.total, 1)} éq. cig.` : null].filter(Boolean).join(' · ');
  return h('section', { class: 'hero', 'aria-label': 'Résumé du jour' },
    sprig(150, 'hero-sprig'),
    h('div', { class: 'hero-top' },
      h('span', { class: 'hero-label' }, 'Aujourd’hui'),
      obs && !obs.done ? h('span', { class: 'pill' }, `Observation · jour ${obs.elapsed}/${obs.days}`)
        : compare ? h('span', { class: `hero-cmp ${compare.tone}` }, compare.text) : null),
    h('div', { class: 'hero-main' },
      h('span', { class: `hero-num ${bump ? 'bump' : ''}` }, String(total)),
      h('span', { class: 'hero-unit' }, total > 1 ? 'consommations' : 'consommation')),
    qty ? h('p', { class: 'hero-qty' }, qty) : null,
    h('div', { class: 'hero-strip' },
      strip('clock', sinceLast(), 'depuis la dernière'),
      strip('wallet', s.cost.total > 0 ? fmtMoney(s.cost.total) : '0 €', 'dépensé'),
      strip('wave', String(s.cravings.resisted), s.cravings.resisted > 1 ? 'envies tenues' : 'envie tenue')));
}

const strip = (ic, value, label) => h('div', { class: 'strip-item' }, h('b', null, value), h('span', null, label));


/** Temps écoulé depuis la fin de la dernière consommation (donnée réelle, sinon —). */
function sinceLast() {
  const r = sinceLastConsumption(state.entries, () => true, nowLocal());
  if (r.running) return 'en cours';
  if (r.sinceMin == null) return '—';
  return r.sinceMin < 1 ? '0 min' : formatElapsed(r.sinceMin);
}

/**
 * Le pavé : un gros bouton par habitude. Une touche = +1, compteur du jour
 * sur le bouton, « Annuler » dans la confirmation.
 */
function pad(ctx, today, tappedId) {
  let cats = orderedCategories().slice(0, 6);
  if (!cats.length) cats = [catById(CAT.JOINT), catById(CAT.ROLLED)].filter(Boolean);
  const s = summarize(state.entries, { start: today, end: today }, ctx);
  const tap = (id, fn) => async () => { lastTap = { id, at: Date.now() }; await fn(); };
  const btn = (c) => {
    const n = s.counts.byCategory[c.id] || 0;
    const left = c.id === 'cigarette' ? cigarettesLeft() : null;
    const sub = left != null ? `${fmtNum(left, 0)} dans le paquet` : n ? `${fmtNum(n, 0)} aujourd’hui` : 'aucune aujourd’hui';
    return h('button', { class: `pad-btn ${tappedId === c.id ? 'just' : ''}`, 'aria-label': `Noter : ${c.name}`, onclick: tap(c.id, () => quickLog(c.id)) },
      art(c.icon, 48),
      h('span', { class: 'pad-text' }, h('b', null, c.short || c.name), h('span', null, sub)),
      h('span', { class: 'pad-count' }, n ? String(n) : icon('plus', 18, 'bold')));
  };
  return h('section', { class: 'pad', 'aria-label': 'Noter en une touche' },
    h('div', { class: `pad-grid ${cats.length === 1 ? 'one' : ''}` }, ...cats.map(btn)),
    h('div', { class: 'pad-row' },
      h('button', { class: 'pad-mini craving', onclick: () => openCravingForm() }, art('craving', 30), h('span', null, 'J’ai une envie')),
      h('button', { class: 'pad-mini', onclick: () => openQuickAdd() }, icon('plus', 18), h('span', null, 'Autre'))));
}

/** Quantités du jour, seulement pour ce qui est réellement concerné. */
function heroQuantities(s) {
  const out = [];
  if (s.tobacco.total) out.push(`${fmtGrams(s.tobacco.total)} tabac`);
  if (s.cbd.total) out.push(`${fmtGrams(s.cbd.total)} CBD`);
  if (s.thc.total) out.push(`${fmtGrams(s.thc.total)} THC`);
  if (s.units.cigarettes) out.push(`${fmtNum(s.units.cigarettes, 1)} cig.`);
  if (s.liquid.total) out.push(`${fmtNum(s.liquid.total, 1)} ml`);
  if (s.puffs) out.push(`${fmtNum(s.puffs, 0)} bouffées`);
  if (s.cost.total > 0) out.push(fmtMoney(s.cost.total));
  return out;
}
