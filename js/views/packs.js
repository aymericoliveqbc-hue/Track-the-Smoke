// Mes paquets — base de l'estimation automatique (sans balance).

import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { art } from '../ui/art.js';
import { card, field, segmented, chips, decimalInput, textInput, toast, openSheet, confirmDialog, note, emptyState } from '../ui/components.js';
import { state, save, remove, saveSettings, currentCalibration, productById } from '../core/store.js';
import { nowLocal, dayKey, formatDayShort, diffDays } from '../core/dates.js';
import { fmtGrams, fmtNum, fmtMoney, isNum } from '../core/format.js';
import { newPack, packRemaining, packUsage, REMAINING_CHOICES, priorsOf, precisionLabel } from '../domain/autoqty.js';
import { uid, newProduct } from '../domain/models.js';
import { puffLifetime } from '../domain/finance.js';

const KIND_LABEL = { tobacco: 'Tabac', cbd: 'CBD', liquid: 'E-liquide', cigarettes: 'Cigarettes' };
const UNIT = (kind) => (kind === 'liquid' ? 'ml' : kind === 'cigarettes' ? 'cig.' : 'g');
const SUB = { tobacco: 'tobacco', cbd: 'cannabis', liquid: 'liquid' };
const fmtU = (v, kind, d = 2) => (isNum(v) ? `${fmtNum(v, kind === 'cigarettes' ? 1 : d)} ${UNIT(kind)}` : '—');
const openPacks = () => state.packs.filter((p) => !p.finishedAt).sort((a, b) => (a.openedAt < b.openedAt ? 1 : -1));
const artOf = (kind) => (kind === 'tobacco' ? 'pack' : kind === 'liquid' ? 'vape' : kind === 'cigarettes' ? 'cigarette' : 'cbd');

/** Types de paquets proposés à l'ajout. */
export const PACK_TYPES = [
  { kind: 'tobacco', title: 'Tabac à rouler', sub: 'blague ou pot', sizes: [30, 40, 50, 100], def: 30, step: 5 },
  { kind: 'cigarettes', title: 'Cigarettes', sub: 'blondes ou brunes, en paquet', sizes: [20, 25, 30], def: 20, step: 1 },
  { kind: 'cbd', title: 'CBD / THC', sub: 'fleurs ou résine', sizes: [1, 2, 5, 10], def: 5, step: 1 },
  { kind: 'liquid', title: 'E-liquide', sub: 'flacon', sizes: [10, 30, 50], def: 10, step: 1 },
];
const typeOf = (kind) => PACK_TYPES.find((t) => t.kind === kind) || PACK_TYPES[0];

/** Quantité actuellement estimée par consommation (roulée, joint…) pour un paquet. */
function perUnitFor(pack) {
  const cal = currentCalibration();
  const pr = priorsOf(state.settings);
  if (pack.kind === 'cigarettes') return 1;
  if (pack.kind === 'liquid') return cal.openAdjust?.get(pack.id)?.k ?? cal.byProduct.get(pack.productId)?.k ?? cal.factors.liquid;
  const k = cal.openAdjust?.get(pack.id)?.k ?? cal.byProduct.get(pack.productId)?.k ?? cal.factors[SUB[pack.kind]] ?? 1;
  return (pack.kind === 'tobacco' ? pr.rolled.tobacco : pr.jointMix.cannabis) * k;
}

function perUnitText(kind) {
  const cal = currentCalibration();
  const pr = priorsOf(state.settings);
  if (kind === 'liquid') return cal.factors.liquid ? `≈ ${fmtNum(cal.factors.liquid, 2)} ml par session` : 'Données insuffisantes';
  const k = cal.factors[SUB[kind]] ?? 1;
  return kind === 'tobacco'
    ? `≈ ${fmtGrams(pr.rolled.tobacco * k)} par roulée · ${fmtGrams(pr.jointMix.tobacco * k)} par joint`
    : `≈ ${fmtGrams(pr.jointMix.cannabis * k)} par joint`;
}

function gauge(pack) {
  const r = packRemaining(pack, state.entries, state.settings, state.packs);
  const frac = Math.max(0, Math.min(1, r.remaining / pack.size));
  const per = perUnitFor(pack);
  return { r, frac, left: per ? Math.floor(r.remaining / per + 1e-9) : null, adjust: currentCalibration().openAdjust?.get(pack.id) || null };
}

const leftLabel = (pack, left) => (left == null ? '' : pack.kind === 'cigarettes' ? `cigarette${left > 1 ? 's' : ''}`
  : `~${left} ${pack.kind === 'tobacco' ? 'roulée' : pack.kind === 'liquid' ? 'session' : 'joint'}${left > 1 ? 's' : ''}`);

/** Carte d'accueil. */
/** Puffs en cours (non terminées, avec une date d'ouverture ou d'achat). */
function activePuffs() {
  const today = dayKey();
  return state.products.filter((p) => p.kind === 'puff' && !p.archived && !p.finishedAt)
    .map((p) => ({ p, life: puffLifetime(p, state.purchases, state.entries, today) }))
    .filter((x) => x.life && isNum(x.life.announced) && x.life.recorded != null);
}

/** Lignes compactes pour la carte « À suivre » de l'accueil. */
export function followRows() {
  const rows = [];
  for (const pack of openPacks().slice(0, 2)) {
    const prod = productById(pack.productId);
    const { r, frac } = gauge(pack);
    rows.push(followRow(artOf(pack.kind), prod?.name || KIND_LABEL[pack.kind],
      pack.kind === 'cigarettes' ? `${fmtNum(r.remaining, 1)} restante${r.remaining > 1 ? 's' : ''}` : `≈ ${fmtU(r.remaining, pack.kind, 1)} restant${r.remaining > 1 ? 's' : ''}`,
      frac, () => openPackActions(pack.id), pack.kind === 'cigarettes' ? smokeOne : null));
  }
  for (const { p, life } of activePuffs().slice(0, 2)) {
    const days = life.daysLeft != null ? Math.round(life.daysLeft) : null;
    rows.push(followRow('puff', p.name || 'Puff', `≈ ${fmtNum(life.remaining, 0)} bouffées${days != null ? ` · ${days <= 1 ? '< 2 j' : `~${days} j`}` : ''}`,
      life.announced ? life.remaining / life.announced : 0, () => { location.hash = '#/profile/products'; }));
  }
  return rows;
}

export function followRow(artName, title, sub, frac, onclick, quick = null) {
  const row = h('button', { class: 'follow-row', onclick },
    art(artName, 36),
    h('span', { class: 'follow-main' }, h('b', null, title), frac != null ? h('span', { class: 'follow-bar' }, h('i', { style: { width: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` } })) : null),
    h('span', { class: 'follow-sub' }, sub),
    quick ? null : icon('chevron', 14, 'row-chevron'));
  if (!quick) return row;
  return h('div', { class: 'follow-quick' }, row,
    h('button', { class: 'quick-one', 'aria-label': 'J’ai fumé une cigarette', onclick: quick }, icon('plus', 16), '1'));
}

/** Une cigarette fumée, en une touche (retirée du paquet ouvert). */
async function smokeOne() {
  const { quickLog } = await import('../ui/record.js');
  await quickLog('cigarette');
}

/** Cigarettes restantes du paquet ouvert le plus récent (pour les raccourcis). */
export function cigarettesLeft() {
  const pack = openPacks().find((p) => p.kind === 'cigarettes');
  return pack ? packRemaining(pack, state.entries, state.settings, state.packs).remaining : null;
}

function packRow(pack, compact = false) {
  const prod = productById(pack.productId);
  const { r, frac, left, adjust } = gauge(pack);
  const cig = pack.kind === 'cigarettes';
  return h('div', { class: 'pack' },
    h('div', { class: 'pack-head' },
      art(artOf(pack.kind), 40),
      h('div', { class: 'grow' }, h('b', null, prod?.name || KIND_LABEL[pack.kind]), h('span', { class: 'muted small' }, `${fmtU(pack.size, pack.kind, 1)} · ouvert le ${formatDayShort(pack.openedAt.slice(0, 10))}`)),
      h('div', { class: 'pack-left' }, h('b', null, cig ? fmtNum(r.remaining, 1) : `≈ ${fmtU(r.remaining, pack.kind, 1)}`), h('span', { class: 'muted small' }, cig ? `cigarette${r.remaining > 1 ? 's' : ''} restante${r.remaining > 1 ? 's' : ''}` : leftLabel(pack, left)))),
    h('div', { class: 'pack-bar' }, h('i', { style: { width: `${Math.round(frac * 100)}%` }, class: pack.kind === 'tobacco' || cig ? 'tob' : 'cbd' })),
    adjust ? h('p', { class: 'pack-learn' }, icon('sparkle', 14), h('span', null, adjustText(pack, adjust))) : null,
    cig && r.over ? h('p', { class: 'pack-learn' }, icon('sparkle', 14), h('span', null, `${fmtNum(r.over, 1)} cigarette${r.over > 1 ? 's' : ''} de plus que le paquet : un nouveau paquet est peut-être ouvert.`)) : null,
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openCheckpoint(pack) }, 'Il en reste…'),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => finishPack(pack) }, icon('check', 14), 'Terminé')),
    compact ? null : h('p', { class: 'hint' }, cig
      ? `${fmtNum(r.used || 0, 1)} cigarette${(r.used || 0) > 1 ? 's' : ''} notée${(r.used || 0) > 1 ? 's' : ''} depuis ${pack.checkpoints?.length ? 'le dernier repère' : 'l’ouverture'}.`
      : `${r.count || 0} consommation(s) depuis le dernier repère · ${perUnitLine(pack)}`));
}

function perUnitLine(pack) {
  const per = perUnitFor(pack);
  if (!isNum(per)) return 'estimation à venir';
  return `≈ ${pack.kind === 'liquid' ? `${fmtNum(per, 2)} ml par session` : `${fmtGrams(per)} par ${pack.kind === 'tobacco' ? 'roulée' : 'joint'}`}`;
}

/** Explication de l'ajustement en direct d'un paquet en cours. */
function adjustText(pack, a) {
  const pr = priorsOf(state.settings);
  const base = pack.kind === 'tobacco' ? pr.rolled.tobacco : pack.kind === 'cbd' ? pr.jointMix.cannabis : 1;
  const what = pack.kind === 'tobacco' ? 'roulée' : pack.kind === 'cbd' ? 'joint' : 'session';
  const u = pack.kind === 'liquid' ? 'ml' : 'g';
  return `Le calcul le donnait vide, mais tu continues : l’app a ajusté de ≈ ${fmtNum(base * a.kBefore, 2)} ${u} à ≈ ${fmtNum(base * a.k, 2)} ${u} par ${what}. Dis-lui à l’œil ce qu’il reste pour affiner.`;
}

/** Fiche rapide d'un paquet (depuis l'accueil). */
export function openPackActions(packId) {
  const pack = state.packs.find((p) => p.id === packId);
  if (!pack) return;
  openSheet({
    title: productById(pack.productId)?.name || KIND_LABEL[pack.kind],
    build: (close) => h('div', { class: 'stack' },
      packRow(pack),
      h('a', { class: 'link center', href: '#/profile/packs', onclick: () => close() }, 'Tous mes paquets')),
  });
}

/* ------------------------------ Page ------------------------------ */

export function renderPacks(backHeader) {
  const cal = currentCalibration();
  const finished = state.packs.filter((p) => p.finishedAt).sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : -1));
  const list = openPacks();
  const prec = (k) => precisionLabel(cal.calibrations[k]);
  const has = (kind) => state.packs.some((p) => p.kind === kind);
  const tiles = [
    has('tobacco') || !state.packs.length ? precisionTile('Tabac', 'tobacco', prec('tobacco')) : null,
    has('cbd') || !state.packs.length ? precisionTile('CBD', 'cbd', prec('cannabis')) : null,
    has('liquid') ? precisionTile('E-liquide', 'liquid', prec('liquid')) : null,
  ].filter(Boolean);
  return h('div', { class: 'stack' }, backHeader,
    h('button', { class: 'btn btn-primary btn-block btn-lg', onclick: () => openPackForm() }, icon('plus', 18), 'Ajouter un paquet'),
    h('div', { class: 'section-title' }, h('h2', null, 'En cours')),
    list.length ? h('div', { class: 'stack' }, list.map((p) => card(packRow(p))))
      : card(emptyState({ icon: 'box', title: 'Aucun paquet en cours', text: 'Tabac à rouler, cigarettes, CBD ou e-liquide : ajoute ce que tu as, même déjà entamé.' })),
    note('Pas besoin de balance. Quand tu termines un paquet, l’app compte tes roulées et tes joints et en déduit ce que tu mets vraiment dans chacun. Si tu continues avec un paquet censé être vide, elle ajuste tout de suite.', 'positive'),
    tiles.length ? h('div', { class: `tiles tiles-${Math.min(tiles.length, 2)}` }, ...tiles) : null,
    h('a', { class: 'banner banner-soft pack-cta', href: '#/profile/averages' }, h('span', { class: 'banner-main' }, icon('stats', 18), h('div', null, h('b', null, 'Mes moyennes'), h('span', null, 'Valeurs de départ, valeurs calculées, pesées et estimations'))), icon('chevron', 16)),
    finished.length ? h('div', null, h('div', { class: 'section-title' }, h('h2', null, 'Terminés')),
      card(finished.slice(0, 12).map((p) => {
        const usage = packUsage(p, state.entries, state.settings);
        const main = usage[0];
        return h('div', { class: 'row' },
          art(artOf(p.kind), 40),
          h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, `${productById(p.productId)?.name || KIND_LABEL[p.kind]} · ${fmtU(p.size, p.kind, 1)}`),
            h('span', { class: 'row-sub' }, `${formatDayShort(p.openedAt.slice(0, 10))} → ${formatDayShort(p.finishedAt.slice(0, 10))} · ${diffDays(p.openedAt.slice(0, 10), p.finishedAt.slice(0, 10)) + 1} j${main ? ` · ${usageLine(p, main)}` : ''}`)),
          h('button', { class: 'icon-btn', 'aria-label': 'Supprimer ce paquet', onclick: async () => {
            if (await confirmDialog({ title: 'Supprimer ce paquet ?', message: 'Les quantités calculées à partir de ce paquet seront recalculées.', confirm: 'Supprimer', danger: true })) { await remove('packs', p.id); toast('Paquet supprimé'); }
          } }, icon('trash', 16)));
      }))) : null);
}

const USAGE_WORD = { rolled: 'roulée', rolledSlim: 'roulée slim', jointMix: 'joint', jointPure: 'joint', jointExtra: 'joint', cbd: 'session', pipe: 'pipe', hookah: 'chicha', vape: 'session', custom: 'conso.', cigarette: 'cigarette' };
function usageLine(pack, u) {
  const w = USAGE_WORD[u.key] || 'conso.';
  if (pack.kind === 'cigarettes') return `${fmtNum(u.total, 1)} ${w}${u.total > 1 ? 's' : ''} notée${u.total > 1 ? 's' : ''}`;
  return `${u.count} ${w}${u.count > 1 ? 's' : ''}${isNum(u.avg) ? ` · ≈ ${fmtU(u.avg, pack.kind, 2)} chacune` : ''}`;
}

function precisionTile(label, kind, p) {
  return h('div', { class: 'tile' },
    h('span', { class: 'tile-label' }, label),
    h('span', { class: `precision p${p.level}` }, h('i'), h('i'), h('i')),
    h('span', { class: 'tile-sub strong' }, p.label),
    h('span', { class: 'tile-sub' }, perUnitText(kind)));
}

/* ------------------------------ Formulaires ------------------------------ */

function lastPurchase(productId) {
  return state.purchases.filter((p) => p.productId === productId).sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
}

/**
 * Ajout d'un paquet en deux temps : le type (tuiles illustrées), puis
 * produit, contenance, état et prix — tout préremplis.
 */
export function openPackForm({ kind = null, from } = {}) {
  const pack = { kind, productId: null, newName: '', size: null, started: false, remaining: 'half', remainingValue: null, price: null, openedAt: nowLocal() };
  const prods = () => state.products.filter((p) => p.kind === pack.kind && !p.archived);
  const pick = (k) => {
    pack.kind = k;
    const list = prods();
    pack.productId = from?.productId || (list.find((p) => p.id === state.settings.defaultProducts?.[k]) || list[0])?.id || 'new';
    prefill();
  };
  const prefill = () => {
    const t = typeOf(pack.kind);
    const prod = pack.productId !== 'new' ? productById(pack.productId) : null;
    const last = prod ? lastPurchase(prod.id) : null;
    pack.size = from?.size ?? last?.packSize ?? prod?.refPackSize ?? t.def;
    pack.price = last?.packPrice ?? prod?.refPackPrice ?? null;
    if (pack.productId === 'new') pack.newName = pack.kind === 'cigarettes' ? 'Cigarettes' : '';
  };
  if (kind) pick(kind);
  openSheet({
    title: from ? 'Nouveau paquet' : 'Ajouter un paquet',
    size: 'full',
    build: (close) => {
      const root = h('div', { class: 'stack form' });
      const render = () => {
        if (!pack.kind) {
          fill(root,
            h('p', { class: 'muted' }, 'Qu’est-ce que tu ouvres ?'),
            h('div', { class: 'add-grid add-grid-2' }, ...PACK_TYPES.map((t) => h('button', { class: 'add-tile', onclick: () => { pick(t.kind); render(); } },
              h('span', { class: 'add-icon art-wrap' }, art(artOf(t.kind), 52)), h('span', { class: 'add-label' }, t.title), h('span', { class: 'add-sub' }, t.sub)))));
          return;
        }
        const t = typeOf(pack.kind);
        const u = UNIT(pack.kind);
        const cig = pack.kind === 'cigarettes';
        const list = prods();
        fill(root,
          !from ? h('button', { type: 'button', class: 'pack-type', onclick: () => { pack.kind = null; render(); } },
            art(artOf(pack.kind), 40), h('span', { class: 'grow' }, h('b', null, t.title), h('span', { class: 'muted small' }, 'Changer de type')), icon('chevron', 14)) : null,
          field(cig ? 'Marque' : 'Produit', h('div', { class: 'stack-sm' },
            chips([...list.map((p) => ({ id: p.id, label: p.name || KIND_LABEL[p.kind] })), { id: 'new', label: list.length ? '+ Autre' : '+ Nouveau' }], pack.productId, (v) => { pack.productId = v || 'new'; prefill(); render(); }, { allowNone: false }),
            pack.productId === 'new' ? textInput({ value: pack.newName, placeholder: cig ? 'Ex. Marlboro Gold, Camel…' : pack.kind === 'tobacco' ? 'Ex. Fleur du Pays, Golden Virginia…' : 'Nom', oninput: (v) => { pack.newName = v; } }) : null)),
          field(cig ? 'Cigarettes dans le paquet' : pack.kind === 'liquid' ? 'Contenance du flacon' : 'Contenance', h('div', { class: 'stack-sm' },
            chips(t.sizes.map((x) => ({ id: x, label: `${fmtNum(x, 0)} ${u}` })), t.sizes.includes(pack.size) ? pack.size : null, (v) => { if (v != null) { pack.size = v; render(); } }, { allowNone: false }),
            decimalInput({ value: pack.size, unit: u, step: t.step, onchange: (v) => { pack.size = v; } }))),
          field('État', segmented([{ id: 'new', label: cig ? 'Neuf' : 'Neuf' }, { id: 'started', label: 'Déjà entamé' }], pack.started ? 'started' : 'new', (v) => { pack.started = v === 'started'; render(); }, { small: true })),
          pack.started ? (cig
            ? field('Il en reste', decimalInput({ value: pack.remainingValue, unit: 'cig.', step: 1, onchange: (v) => { pack.remainingValue = v; } }))
            : h('div', { class: 'stack-sm' },
              h('span', { class: 'field-label' }, 'Il en reste environ'),
              h('div', { class: 'chips' }, REMAINING_CHOICES.filter((c) => c.id !== 'full').map((c) => h('button', { type: 'button', class: `chip ${pack.remaining === c.id && pack.remainingValue == null ? 'on' : ''}`, onclick: () => { pack.remaining = c.id; pack.remainingValue = null; render(); } }, c.label))),
              field(`ou en ${u}`, decimalInput({ value: pack.remainingValue, unit: u, stepper: false, onchange: (v) => { pack.remainingValue = v; } })),
              h('p', { class: 'hint' }, 'À l’œil, c’est très bien : l’app s’ajustera toute seule.'))) : null,
          !pack.started ? field('Prix payé', decimalInput({ value: pack.price, unit: '€', stepper: false, onchange: (v) => { pack.price = v; } }), 'Facultatif : compte dans tes dépenses.') : null,
          from ? note('L’ancien paquet est terminé : ses quantités ont été réparties sur tes consommations.', 'positive') : null,
          h('div', { class: 'form-actions sticky-actions' },
            h('button', { class: 'btn btn-primary btn-block btn-lg', onclick: async () => {
              if (!isNum(pack.size) || pack.size <= 0) { toast('Indique la contenance du paquet', { tone: 'warn' }); return; }
              const saved = await savePack(pack);
              if (!saved) return;
              close();
              toast(`${t.title} : paquet enregistré${isNum(pack.price) && !pack.started ? ` · ${fmtMoney(pack.price)}` : ''}`);
            } }, 'Enregistrer le paquet')));
      };
      render();
      return root;
    },
  });
}

/** Crée le produit si besoin, le paquet et l'achat. */
async function savePack(pack) {
  let productId = pack.productId;
  if (productId === 'new' || !productId) {
    const name = (pack.newName || '').trim() || typeOf(pack.kind).title;
    const prod = newProduct(pack.kind, { name, refPackSize: pack.size, refPackPrice: isNum(pack.price) ? pack.price : null, ...(pack.kind === 'cbd' ? { cbdForm: 'flower' } : {}) });
    await save('products', prod);
    productId = prod.id;
  }
  // Le paquet qu'on ouvre devient le produit utilisé par les raccourcis.
  const patch = { defaultProducts: { [pack.kind]: productId } };
  const hb = state.settings.habits;
  const method = { cigarettes: 'cigarette', tobacco: 'rolled' }[pack.kind];
  if (method && hb?.enabled?.length && !hb.enabled.includes(method) && pack.kind === 'cigarettes') patch.habits = { ...hb, enabled: [...hb.enabled, method] };
  await saveSettings(patch);
  let startRemaining = pack.size;
  if (pack.started) {
    startRemaining = isNum(pack.remainingValue) ? Math.min(pack.size, pack.remainingValue)
      : pack.kind === 'cigarettes' ? null : pack.size * REMAINING_CHOICES.find((c) => c.id === pack.remaining).fraction;
    if (startRemaining == null) { toast('Indique combien il en reste', { tone: 'warn' }); return null; }
  }
  const created = newPack({ productId, kind: pack.kind, size: pack.size, openedAt: pack.openedAt, startRemaining });
  await save('packs', created);
  if (!pack.started && isNum(pack.price)) {
    await save('purchases', { id: uid('pur'), productId, date: dayKey(), packPrice: pack.price, packSize: pack.size, packCount: 1, supplier: '', note: '', addToStock: true });
  }
  return created;
}

export function openCheckpoint(pack) {
  let remainingValue = null;
  let choice = null;
  const cig = pack.kind === 'cigarettes';
  const u = UNIT(pack.kind);
  openSheet({
    title: 'Il en reste combien ?',
    build: (close) => {
      const chipsEl = h('div', { class: 'chips' });
      const paint = () => fill(chipsEl, ...REMAINING_CHOICES.filter((c) => c.id !== 'full').map((c) => h('button', { type: 'button', class: `chip ${choice === c.id ? 'on' : ''}`, onclick: () => { choice = c.id; remainingValue = null; paint(); } }, c.label)));
      paint();
      const { r } = gauge(pack);
      return h('div', { class: 'stack form' },
        h('p', { class: 'muted' }, cig ? `D’après tes saisies, il en resterait ${fmtNum(r.remaining, 1)} sur ${fmtNum(pack.size, 0)}. Compte-les :`
          : `D’après l’app, il resterait ≈ ${fmtU(r.remaining, pack.kind, 1)} sur ${fmtU(pack.size, pack.kind, 1)}. Regarde ton paquet et corrige à l’œil :`),
        cig ? null : chipsEl,
        field(cig ? 'Cigarettes restantes' : `ou en ${u}`, decimalInput({ value: null, unit: u, step: cig ? 1 : 0.5, stepper: cig, onchange: (v) => { remainingValue = v; choice = null; paint(); } })),
        h('button', { class: 'btn btn-primary btn-block btn-lg', onclick: async () => {
          const remaining = isNum(remainingValue) ? remainingValue : choice ? pack.size * REMAINING_CHOICES.find((c) => c.id === choice).fraction : null;
          if (remaining == null) { toast(cig ? 'Indique le nombre de cigarettes' : 'Choisis une proportion ou indique une quantité', { tone: 'warn' }); return; }
          await save('packs', { ...pack, checkpoints: [...(pack.checkpoints || []), { at: nowLocal(), remaining: Math.min(pack.size, remaining) }] });
          close(); toast(cig ? 'Merci, décompte corrigé' : 'Merci ! Estimation ajustée');
        } }, 'Enregistrer'));
    },
  });
}

/**
 * Fin de paquet : confirmation, puis bilan de ce que l'app a appris
 * (quantité réelle par roulée / joint) et ouverture du suivant en une touche.
 */
export function finishPack(pack) {
  const cig = pack.kind === 'cigarettes';
  // « Avant » = ce que l'app estimait d'après les paquets précédents
  // (avant tout ajustement en direct de ce paquet).
  const before0 = packUsage(pack, state.entries, state.settings)[0] || null;
  const adj = currentCalibration().openAdjust?.get(pack.id);
  const before = before0 && adj && isNum(before0.avg) ? { ...before0, avg: before0.avg * (adj.kBefore / adj.k) } : before0;
  let done = false;
  openSheet({
    title: 'Fin du paquet',
    build: (close) => {
      const root = h('div', { class: 'stack form' });
      const render = () => {
        if (!done) {
          fill(root,
            h('p', { class: 'muted' }, cig ? 'L’app compare le paquet à tes cigarettes notées.'
              : 'L’app répartit le contenu réel du paquet sur les consommations notées depuis son ouverture. C’est ce qui lui apprend ce que tu mets vraiment dans une roulée ou un joint.'),
            h('button', { class: 'btn btn-primary btn-block btn-lg', onclick: async () => {
              await save('packs', { ...pack, finishedAt: nowLocal() });
              done = true; render();
            } }, icon('check', 16), 'Oui, il est fini'),
            h('button', { class: 'btn btn-ghost btn-block', onclick: () => { close(); openCheckpoint(pack); } }, 'Non, il en reste un peu'));
          return;
        }
        const fresh = state.packs.find((p) => p.id === pack.id) || pack;
        const after = packUsage(fresh, state.entries, state.settings)[0] || null;
        const prod = productById(pack.productId);
        const last = lastPurchase(pack.productId);
        const price = last?.packPrice ?? prod?.refPackPrice ?? null;
        fill(root,
          h('div', { class: 'pack-summary' }, art(artOf(pack.kind), 56), h('div', null, h('b', null, 'Paquet terminé'), h('span', { class: 'muted small' }, `${prod?.name || KIND_LABEL[pack.kind]} · ${fmtU(pack.size, pack.kind, 1)} · ${diffDays(pack.openedAt.slice(0, 10), dayKey()) + 1} j`))),
          learnedNote(pack, before, after),
          h('button', { class: 'btn btn-primary btn-block btn-lg', onclick: async () => {
            await savePack({ kind: pack.kind, productId: pack.productId, size: pack.size, started: false, price, openedAt: nowLocal() });
            close(); toast(`Nouveau paquet ouvert${isNum(price) ? ` · ${fmtMoney(price)}` : ''}`);
          } }, icon('plus', 16), `J’en ouvre un pareil (${fmtU(pack.size, pack.kind, 1)}${isNum(price) ? ` · ${fmtMoney(price)}` : ''})`),
          h('button', { class: 'btn btn-ghost btn-block', onclick: () => { close(); openPackForm({ kind: pack.kind, from: pack }); } }, 'Un autre paquet'),
          h('button', { class: 'btn btn-ghost btn-block', onclick: () => close() }, 'Plus tard'));
      };
      render();
      return root;
    },
  });
}

function learnedNote(pack, before, after) {
  if (pack.kind === 'cigarettes') {
    const noted = after?.total || 0;
    const gap = pack.startRemaining - noted;
    if (Math.abs(gap) < 0.5) return note(`${fmtNum(noted, 1)} cigarettes notées sur ${fmtNum(pack.startRemaining, 0)} : ton suivi est complet.`, 'positive');
    return note(gap > 0
      ? `${fmtNum(noted, 1)} cigarettes notées sur ${fmtNum(pack.startRemaining, 0)} : ${fmtNum(gap, 1)} n’ont pas été notées (oubliées, données…). Rien n’est ajouté à ta place.`
      : `${fmtNum(noted, 1)} cigarettes notées pour un paquet de ${fmtNum(pack.startRemaining, 0)} : certaines venaient sans doute d’un autre paquet.`, 'info');
  }
  if (!after || !isNum(after.avg)) return note('Pas assez de consommations rattachées à ce paquet pour en tirer une moyenne.', 'info');
  const w = USAGE_WORD[after.key] || 'consommation';
  const changed = before && isNum(before.avg) && Math.abs(before.avg - after.avg) >= 0.01;
  return h('div', { class: 'pack-learned' },
    h('span', { class: 'muted small' }, 'Ce que l’app a appris'),
    h('b', null, `≈ ${fmtU(after.avg, pack.kind, 2)} par ${w}`),
    h('span', null, `${after.count} ${w}${after.count > 1 ? 's' : ''} avec ce paquet${changed ? ` · l’app estimait ≈ ${fmtU(before.avg, pack.kind, 2)}` : ''}. ${changed ? 'Tes consommations de ce paquet ont été recalculées, et les prochaines partent de cette valeur.' : 'Les prochaines partent de cette valeur.'}`));
}
