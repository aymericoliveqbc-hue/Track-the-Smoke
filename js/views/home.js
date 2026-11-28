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

export function renderHome() {
  const { ctx, today } = derived();
  const root = h('div', { class: 'view view-home' });

  root.append(h('header', { class: 'home-head' },
    h('div', null, h('span', { class: 'brand-date' }, formatDayLong(today)), h('h1', { class: 'hello' }, greeting())),
    isDemo() ? badge('Démo', 'orange') : logo(34)));

  // Un seul rappel à la fois, discret.
  const r = pendingReminders()[0];
  if (r) {
    root.append(h('div', { class: 'reminder' },
      h('button', { class: 'reminder-main', onclick: () => { dismissReminder(r.id); r.action(); } }, icon(r.icon, 18), h('span', null, r.text)),
      h('button', { class: 'icon-btn', 'aria-label': 'Masquer', onclick: () => { dismissReminder(r.id); window.dispatchEvent(new Event('tts:render')); } }, icon('close', 16))));
  }

  const run = runningCard();
  if (run) root.append(run);
  if (!state.settings.v2IntroSeen && state.entries.length && state.settings.onboarded) root.append(v2Intro());
  // 1. La journée en un coup d'œil, 2. les gestes, 3. ce qui mérite attention, 4. la journée.
  root.append(todayCard(ctx, today));
  root.append(actions());
  if (beforeMonthly(state.settings.before)) { const sav = beforeHomeCard(); if (sav) root.append(sav); }
  const follow = followCard();
  if (follow) root.append(follow);

  const list = entriesOfDay(today).slice().reverse();
  const night = state.nights.find((n) => n.date === addDays(today, -1));
  if (list.length || night) {
    root.append(h('section', { class: 'stack-sm' },
      h('div', { class: 'section-title' }, h('h2', null, 'Aujourd’hui'), h('a', { class: 'link', href: '#/journal' }, 'Journal')),
      h('div', { class: 'timeline card' }, list.slice(0, 4).map((e) => entryRow(e)), list.length < 4 && night ? nightRow(night) : null)));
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

function todayCard(ctx, today) {
  const s = summarize(state.entries, { start: today, end: today }, ctx);
  const week = summarize(state.entries, { start: addDays(today, -7), end: addDays(today, -1) }, ctx);
  const obs = observationStatus(state.settings, today);
  const avg = week.coverage ? week.counts.total / week.coverage.days : null;
  let compare = null;
  if (avg != null && avg > 0) {
    const diff = s.counts.total - avg;
    compare = diff <= -0.5 ? { tone: 'good', icon: 'arrowDown', text: `${fmtNum(Math.abs(diff), 0)} de moins que ta moyenne` }
      : diff >= 0.5 ? { tone: 'neutral', icon: 'clock', text: `Ta moyenne : ${fmtNum(avg, 1)} par jour` }
        : { tone: 'neutral', icon: 'check', text: 'Dans ta moyenne' };
  }
  const total = s.counts.total;
  // Seulement les méthodes réellement utilisées aujourd'hui (sinon la principale, à 0).
  const used = heroMethods(s).filter(([, n]) => n > 0).slice(0, 3);
  const methods = used.length ? used : heroMethods(s).slice(0, 1);
  return h('section', { class: 'hero', 'aria-label': 'Résumé du jour' },
    sprig(150, 'hero-sprig'),
    h('div', { class: 'hero-top' },
      h('span', { class: 'hero-label' }, 'Aujourd’hui'),
      obs && !obs.done ? h('span', { class: 'pill' }, `Observation · jour ${obs.elapsed}/${obs.days}`) : null),
    h('div', { class: 'hero-main' },
      h('span', { class: 'hero-num count-up', 'data-value': total }, String(total)),
      h('span', { class: 'hero-unit' }, total > 1 ? 'consommations' : 'consommation')),
    methods.length ? h('div', { class: 'hero-methods' }, methods.map(([id, n]) => h('span', { class: `hero-chip ${n ? '' : 'zero'}` },
      art(catById(id)?.icon || 'custom', 22), ...(id === 'puff' && s.puffs
        ? [h('b', null, fmtNum(s.puffs, 0)), ` bouffée${s.puffs > 1 ? 's' : ''}`]
        : [h('b', null, fmtNum(n, 0)), ' ', shortName(id, n)])))) : null,
    h('p', { class: 'hero-qty' }, [...heroQuantities(s).filter((q) => !q.includes('€')), s.cigEq.total > 0 ? `≈ ${fmtNum(s.cigEq.total, 1)} éq. cigarette` : null].filter(Boolean).join(' · ') || 'Aucune quantité aujourd’hui'),
    h('div', { class: 'hero-metrics' },
      metric(s.cost.total > 0 ? fmtMoney(s.cost.total) : '0 €', 'dépensé'),
      metric(String(s.cravings.resisted), s.cravings.resisted > 1 ? 'envies résistées' : 'envie résistée'),
      metric(sinceLast(), 'depuis la fin de la dernière')),
    compare ? h('div', { class: 'hero-foot' }, h('span', { class: `hero-cmp ${compare.tone}` }, icon(compare.icon, 15), compare.text)) : null);
}

const metric = (value, label) => h('div', { class: 'hero-metric' }, h('b', null, value), h('span', null, label));

/** Temps écoulé depuis la fin de la dernière consommation (donnée réelle, sinon —). */
function sinceLast() {
  const r = sinceLastConsumption(state.entries, () => true, nowLocal());
  if (r.running) return 'en cours';
  if (r.sinceMin == null) return '—';
  return r.sinceMin < 1 ? '0 min' : formatElapsed(r.sinceMin);
}

/** Gestes rapides : méthode principale en premier, autres habitudes, envie. « Autre » = bouton +. */
function actions() {
  let cats = orderedCategories().slice(0, 4);
  if (!cats.length) cats = [catById(CAT.JOINT), catById(CAT.ROLLED)].filter(Boolean);
  const primaryId = state.settings.habits?.primary;
  const tile = (label, artName, fn, cls = '') => h('button', { class: `action ${cls}`, onclick: fn },
    art(artName, 46), h('span', { class: 'action-label' }, label));
  return h('div', { class: 'actions', role: 'group', 'aria-label': 'Noter en un geste' },
    ...cats.map((c, i) => {
      const t = tile(c.short || c.name, c.icon, () => quickLog(c.id), i === 0 && (c.id === primaryId || !primaryId) ? 'action-primary' : '');
      const left = c.id === 'cigarette' ? cigarettesLeft() : null;
      if (left != null) t.append(h('span', { class: 'action-sub' }, `${fmtNum(left, 0)} restante${left > 1 ? 's' : ''}`));
      return t;
    }),
    tile('Envie', 'craving', () => openCravingForm(), 'action-craving'));
}

/** Méthodes du jour à afficher : habitudes activées, puis celles réellement utilisées. */
function heroMethods(s) {
  const enabled = orderedCategories().map((c) => c.id);
  const used = Object.entries(s.counts.byCategory).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const ids = [...new Set([...enabled.slice(0, 2), ...used])];
  return ids.map((id) => [id, s.counts.byCategory[id] || 0]).sort((a, b) => b[1] - a[1] || enabled.indexOf(a[0]) - enabled.indexOf(b[0]));
}
function shortName(id, n) {
  const c = catById(id);
  const base = (c?.short || c?.name || id).toLowerCase();
  return n > 1 && !base.endsWith('s') && !base.includes(' ') ? `${base}s` : base;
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

function v2Intro() {
  return h('section', { class: 'v2-intro' }, h('span', { class: 'setup-ic' }, icon('sparkle', 18)),
    h('div', { class: 'grow' }, h('b', null, 'Nouveau : toutes tes habitudes'),
      h('span', { class: 'muted small' }, 'Cigarettes, vape, puff, chicha, sessions chronométrées… Tes données sont conservées. Vérifie tes méthodes en un instant.'),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn btn-primary btn-sm', onclick: async () => { await saveSettings({ v2IntroSeen: true }); openHabits(); } }, 'Mes habitudes'),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => saveSettings({ v2IntroSeen: true }) }, 'Plus tard'))));
}

