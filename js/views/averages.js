// Réglages › Mes moyennes — valeurs de départ, valeurs calculées, moyennes
// pesées / estimées séparées, historique des modifications.

import { h } from '../ui/dom.js';
import { card, decimalInput, toast, note, chips } from '../ui/components.js';
import { state, saveSettings, currentCalibration } from '../core/store.js';
import { formatDayShort } from '../core/dates.js';
import { fmtQty, fmtNum, isNum, round2 } from '../core/format.js';
import { averagesTable, priorsOf, PRIOR_LABELS, DEFAULT_PRIORS_V2, precisionLabel } from '../domain/autoqty.js';
import { RELIABILITY } from '../domain/methods.js';
import { EQUIV_FIELDS, EQUIV_DEFAULTS, equivOf } from '../domain/equivalence.js';

const KEYS_BY_METHOD = {
  rolled: [['rolled', 'tobacco'], ['rolledSlim', 'tobacco']],
  joint: [['jointMix', 'tobacco'], ['jointMix', 'cannabis'], ['jointPure', 'cannabis'], ['jointExtra', 'cannabis']],
  cbd: [['cbd', 'cannabis']],
  pipe: [['pipe', 'tobacco']],
  hookah: [['hookah', 'tobacco']],
  vape: [['vape', 'liquid']],
};
const SUB_LABEL = { tobacco: 'tabac', cannabis: 'CBD / cannabinoïde', liquid: 'e-liquide' };
const UNIT = { tobacco: 'g', cannabis: 'g', liquid: 'ml' };

export function renderAverages(backHeader) {
  const cal = currentCalibration();
  const priors = priorsOf(state.settings);
  const enabled = state.settings.habits?.enabled?.length ? state.settings.habits.enabled : Object.keys(KEYS_BY_METHOD);
  const table = new Map(averagesTable(state.entries, state.settings, cal).map((r) => [`${r.key}|${r.substance}`, r]));
  const wanted = [];
  for (const m of enabled) for (const pair of KEYS_BY_METHOD[m] || []) if (!wanted.find((w) => w[0] === pair[0] && w[1] === pair[1])) wanted.push(pair);
  const draft = {};
  const rows = wanted.map(([key, sub]) => {
    const r = table.get(`${key}|${sub}`) || {};
    const start = priors[key]?.[sub] ?? null;
    const calculated = sub === 'liquid' ? (cal.calibrations.liquid ? cal.factors.liquid : null) : (cal.calibrations[sub] && isNum(start) ? start * cal.factors[sub] : null);
    const p = precisionLabel(cal.calibrations[sub]);
    return card(
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title' }, PRIOR_LABELS[key]), h('span', { class: 'muted small' }, SUB_LABEL[sub])),
      h('div', { class: 'avg-grid' },
        cell('Calculée', calculated != null ? fmtQty(round2(calculated), UNIT[sub]) : 'Données insuffisantes', calculated != null ? p.label : 'Déclare un paquet ou ton stock', 'green'),
        cell('Pesée', r.weighedN ? fmtQty(round2(r.weighedAvg), UNIT[sub]) : '—', r.weighedN ? `${r.weighedN} mesure${r.weighedN > 1 ? 's' : ''}` : 'aucune mesure', 'violet'),
        cell('Estimée', r.estimatedN ? fmtQty(round2(r.estimatedAvg), UNIT[sub]) : '—', r.estimatedN ? `${r.estimatedN} saisie${r.estimatedN > 1 ? 's' : ''}` : 'aucune saisie', 'muted')),
      h('div', { class: 'avg-start' },
        h('span', { class: 'field-label' }, sub === 'liquid' ? 'Pas de valeur de départ pour la vape (calculée depuis tes flacons)' : 'Valeur de départ (avant calcul)'),
        sub === 'liquid' ? null : decimalInput({ value: start, unit: UNIT[sub], step: 0.05, onchange: (v) => { draft[key] = { ...(draft[key] || {}), [sub]: v }; } })),
      r.provisional ? h('p', { class: 'hint' }, `${r.provisional} consommation(s) utilisent encore l’estimation provisoire.`) : null);
  });
  const history = (state.settings.autoPriorsHistory || []).slice(-8).reverse();
  return h('div', { class: 'stack' }, backHeader,
    note('Chaque méthode a ses propres moyennes. Elles sont calculées à partir de tes paquets terminés, de tes comptages de stock et de tes pesées ; sans données suffisantes, l’app l’indique au lieu d’inventer.', 'info'),
    h('div', { class: 'legend reliability' }, ['weighed', 'calculated', 'estimated', 'provisional', 'unknown'].map((k) => h('span', { class: `badge badge-${RELIABILITY[k].tone}` }, RELIABILITY[k].label))),
    enabled.includes('joint') ? jointHelper(priors) : null,
    ...rows,
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-primary', onclick: async () => {
        if (!Object.keys(draft).length) { toast('Aucune modification'); return; }
        const next = { ...(state.settings.autoPriorsV2 || {}) };
        for (const [k, v] of Object.entries(draft)) next[k] = { ...(next[k] || {}), ...Object.fromEntries(Object.entries(v).filter(([, x]) => isNum(x) && x > 0)) };
        const hist = [...(state.settings.autoPriorsHistory || []), { at: new Date().toISOString(), before: priorsOf(state.settings), changes: draft }];
        await saveSettings({ autoPriorsV2: next, autoPriorsHistory: hist.slice(-30) });
        toast('Valeurs de départ enregistrées — quantités recalculées');
      } }, 'Enregistrer'),
      h('button', { class: 'btn btn-ghost', onclick: async () => {
        const hist = [...(state.settings.autoPriorsHistory || []), { at: new Date().toISOString(), before: priorsOf(state.settings), changes: 'reset' }];
        await saveSettings({ autoPriorsV2: JSON.parse(JSON.stringify(DEFAULT_PRIORS_V2)), autoPriors: {}, autoPriorsHistory: hist.slice(-30) });
        toast('Valeurs par défaut rétablies');
      } }, 'Valeurs par défaut')),
    history.length ? card(h('h3', { class: 'card-title' }, 'Historique des valeurs de départ'),
      h('div', { class: 'list' }, history.map((x) => h('div', { class: 'row' }, h('span', { class: 'row-main' },
        h('span', { class: 'row-title' }, x.changes === 'reset' ? 'Retour aux valeurs par défaut' : Object.entries(x.changes).map(([k, v]) => `${PRIOR_LABELS[k] || k} : ${Object.entries(v).map(([s2, n]) => `${fmtNum(n, 2)} ${UNIT[s2]}`).join(', ')}`).join(' · ')),
        h('span', { class: 'row-sub' }, formatDayShort(x.at.slice(0, 10)))))))) : null,
    h('p', { class: 'hint' }, 'Pour gagner en précision : pèse quelques consommations, déclare tes paquets (« il en reste… », « terminé ») ou compte ton stock de temps en temps.'),
    equivalenceCard());
}

/* Joint habituel : proportion et taille → valeurs de départ du joint mélangé. */
const JOINT_RATIOS = [{ id: '0.67', label: 'Surtout du tabac' }, { id: '0.5', label: 'Moitié-moitié' }, { id: '0.33', label: 'Surtout du CBD' }];
const JOINT_SIZES = [{ id: '0.3', label: 'Fin · ≈ 0,3 g' }, { id: '0.45', label: 'Moyen · ≈ 0,45 g' }, { id: '0.6', label: 'Gros · ≈ 0,6 g' }];

function jointHelper(priors) {
  const cur = priors.jointMix || {};
  const total = (cur.tobacco || 0) + (cur.cannabis || 0);
  let ratio = total ? String(JOINT_RATIOS.reduce((b, r) => (Math.abs(Number(r.id) - cur.tobacco / total) < Math.abs(Number(b.id) - cur.tobacco / total) ? r : b)).id) : '0.5';
  let size = total ? JOINT_SIZES.reduce((b, x) => (Math.abs(Number(x.id) - total) < Math.abs(Number(b.id) - total) ? x : b)).id : '0.45';
  const preview = h('p', { class: 'muted' });
  const show = () => {
    const t = round2(Number(size) * Number(ratio)); const c = round2(Number(size) - t);
    preview.textContent = `En appliquant : ${fmtNum(t, 2)} g de tabac + ${fmtNum(c, 2)} g de CBD par joint (actuellement ${fmtNum(cur.tobacco, 2)} g + ${fmtNum(cur.cannabis, 2)} g).`;
  };
  show();
  return card(h('div', { class: 'card-head' }, h('h3', { class: 'card-title' }, 'Mon joint habituel'), h('span', { class: 'muted small' }, 'joint avec tabac')),
    h('p', { class: 'hint' }, 'Il n’existe pas de dose « standard » : chacun roule à sa façon. Indique ta proportion et ta taille habituelles pour une première estimation. Dès qu’un paquet ou un sachet est déclaré, l’app calcule tes vraies quantités.'),
    h('span', { class: 'field-label' }, 'Proportion'),
    chips(JOINT_RATIOS, ratio, (v) => { ratio = v || ratio; show(); }, { allowNone: false }),
    h('span', { class: 'field-label' }, 'Taille du joint (tabac + CBD)'),
    chips(JOINT_SIZES, size, (v) => { size = v || size; show(); }, { allowNone: false }),
    preview,
    h('button', { class: 'btn btn-primary btn-sm', onclick: async () => {
      const t = round2(Number(size) * Number(ratio)); const c = round2(Number(size) - t);
      const next = { ...(state.settings.autoPriorsV2 || {}), jointMix: { tobacco: t, cannabis: c } };
      const hist = [...(state.settings.autoPriorsHistory || []), { at: new Date().toISOString(), before: priorsOf(state.settings), changes: { jointMix: { tobacco: t, cannabis: c } } }];
      await saveSettings({ autoPriorsV2: next, autoPriorsHistory: hist.slice(-30) });
      toast('Joint habituel enregistré — quantités provisoires recalculées');
    } }, 'Appliquer'));
}

/* Équivalences : hypothèses de conversion en équivalent cigarette. */
function equivalenceCard() {
  const eq = equivOf(state.settings);
  const draft = {};
  return card(h('div', { class: 'card-head' }, h('h3', { class: 'card-title' }, 'Équivalences'), h('span', { class: 'muted small' }, 'équivalent cigarette')),
    h('p', { class: 'hint' }, 'Pour comparer des méthodes différentes (Progrès › Conso, objectifs). Ce sont des ordres de grandeur, pas des mesures : ajuste-les à ta réalité. Ce qui reste vide n’est pas converti et l’app le signale.'),
    ...EQUIV_FIELDS.map((f) => h('div', { class: 'field' },
      h('span', { class: 'field-label' }, f.label, EQUIV_DEFAULTS[f.id] != null ? h('span', { class: 'muted small' }, ` · par défaut ${fmtNum(EQUIV_DEFAULTS[f.id], 2)} ${f.unit}`) : null),
      decimalInput({ value: eq[f.id], unit: f.unit, step: f.step, stepper: false, placeholder: 'non renseigné', onchange: (v) => { draft[f.id] = v; } }),
      f.hint ? h('span', { class: 'field-hint' }, f.hint) : null)),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-primary', onclick: async () => {
        const next = { ...(state.settings.equivalence || {}) };
        for (const [k, v] of Object.entries(draft)) next[k] = isNum(v) && v > 0 ? v : null;
        await saveSettings({ equivalence: next });
        toast('Équivalences enregistrées');
      } }, 'Enregistrer'),
      h('button', { class: 'btn btn-ghost', onclick: async () => { await saveSettings({ equivalence: null }); toast('Équivalences par défaut rétablies'); } }, 'Par défaut')));
}

function cell(label, value, sub, tone) {
  return h('div', { class: `avg-cell tone-${tone}` }, h('span', { class: 'avg-label' }, label), h('b', null, value), h('span', { class: 'muted small' }, sub));
}
