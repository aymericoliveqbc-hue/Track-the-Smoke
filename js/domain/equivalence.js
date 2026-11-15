// Équivalent cigarette et exposition à la fumée.
//
// Pourquoi : additionner des « consommations » de méthodes différentes n'a pas
// de sens (trois bouffées de puff ne valent pas une cigarette). Pour comparer
// et suivre une réduction quand on mélange plusieurs méthodes, l'application
// propose une unité commune, l'ÉQUIVALENT CIGARETTE, orientée tabac/nicotine.
//
// Règles :
//  - les hypothèses sont des ordres de grandeur, visibles et modifiables
//    (Réglages › Mes moyennes › Équivalences) ; jamais présentées comme des
//    mesures ;
//  - une consommation qu'on ne sait pas convertir (cigare, chicha, e-liquide
//    sans réglage, quantité inconnue) est comptée « non convertie » et
//    signalée, jamais estimée en silence ;
//  - CBD et THC ne contiennent pas de nicotine : ils comptent 0 en équivalent
//    cigarette, mais une consommation fumée reste comptée dans l'exposition
//    à la fumée (combustion), suivie séparément ;
//  - aucune conclusion médicale : c'est un repère de suivi personnel.

import { isNum } from '../core/format.js';
import { components } from './methods.js';

export const EQUIV_DEFAULTS = {
  tobaccoGramsPerCig: 0.7, // tabac dans une cigarette industrielle : ordre de grandeur courant
  puffsPerCig: 12,         // une cigarette se fume en 10 à 15 bouffées environ
  cigarPerCig: null,       // 1 cigare = ? cigarettes : très variable, à renseigner
  cigarilloPerCig: null,   // 1 cigarillo = ? cigarettes
  hookahPerCig: null,      // 1 session de chicha = ? cigarettes
  mlPerCig: null,          // e-liquide : ml pour l'équivalent d'une cigarette
};

export const EQUIV_FIELDS = [
  { id: 'tobaccoGramsPerCig', label: 'Tabac dans une cigarette', unit: 'g', step: 0.05, hint: 'Sert à convertir roulées, joints et pipe (grammes de tabac).' },
  { id: 'puffsPerCig', label: 'Bouffées pour une cigarette', unit: 'bouffées', step: 1, hint: 'Sert à convertir les puffs (bouffées).' },
  { id: 'cigarPerCig', label: '1 cigare équivaut à', unit: 'cigarettes', step: 0.5, hint: 'Laisse vide si tu ne sais pas : les cigares resteront « non convertis ».' },
  { id: 'cigarilloPerCig', label: '1 cigarillo équivaut à', unit: 'cigarettes', step: 0.5 },
  { id: 'hookahPerCig', label: '1 session de chicha équivaut à', unit: 'cigarettes', step: 1 },
  { id: 'mlPerCig', label: 'E-liquide pour une cigarette', unit: 'ml', step: 0.05, hint: 'Ex. si 1 ml te dure à peu près autant que 10 cigarettes : 0,1 ml.' },
];

/** Paramètres effectifs (réglages de l'utilisateur, sinon valeurs par défaut). */
export function equivOf(settings) {
  const u = settings?.equivalence || {};
  const out = { ...EQUIV_DEFAULTS };
  for (const k of Object.keys(EQUIV_DEFAULTS)) if (isNum(u[k]) && u[k] > 0) out[k] = u[k];
  return out;
}

/** Méthodes avec combustion (fumée inhalée). */
const SMOKE = new Set(['cigarette', 'rolled', 'joint', 'cigar', 'cigarillo', 'pipe', 'hookah']);
const VAPOR = new Set(['vape', 'puff']);

/** 'smoke' | 'vapor' | 'other' (CBD seul : vaporisé, huile… ; personnalisée). */
export function exposureOf(e) {
  if (SMOKE.has(e.categoryId)) return 'smoke';
  if (VAPOR.has(e.categoryId)) return 'vapor';
  return 'other';
}

/**
 * Équivalent cigarette d'une consommation.
 * @returns {{ value: number, converted: boolean, reason: string|null }}
 *   value : part convertie ; converted=false si une part nicotinée n'a pas pu l'être.
 */
export function cigEquivalent(e, eq) {
  if (!e || e.kind !== 'consumption' || e.status === 'running') return { value: 0, converted: true, reason: null };
  let value = 0; let converted = true; let reason = null;
  const miss = (r) => { converted = false; reason = reason || r; };
  for (const c of components(e)) {
    if (c.substance === 'cannabis') continue; // pas de nicotine
    if (!isNum(c.amount)) { miss('quantité inconnue'); continue; }
    if (c.substance === 'units') {
      if (c.productKind === 'cigars') {
        const k = e.categoryId === 'cigarillo' ? eq.cigarilloPerCig : eq.cigarPerCig;
        if (isNum(k)) value += c.amount * k; else miss(e.categoryId === 'cigarillo' ? 'cigarillo non converti' : 'cigare non converti');
      } else value += c.amount;
    } else if (c.substance === 'tobacco') {
      if (e.categoryId === 'hookah') {
        if (isNum(eq.hookahPerCig)) value += eq.hookahPerCig; else miss('chicha non convertie');
      } else value += c.amount / eq.tobaccoGramsPerCig;
    } else if (c.substance === 'puffs') {
      value += c.amount / eq.puffsPerCig;
    } else if (c.substance === 'liquid') {
      if (isNum(eq.mlPerCig)) value += c.amount / eq.mlPerCig; else miss('e-liquide non converti');
    }
  }
  // Une chicha sans quantité de tabac saisie : conversion par session.
  if (e.categoryId === 'hookah' && !components(e).some((c) => c.substance === 'tobacco')) {
    if (isNum(eq.hookahPerCig)) value += eq.hookahPerCig; else miss('chicha non convertie');
  }
  return { value, converted, reason };
}

/** Agrégat sur une liste de consommations. */
export function equivalenceSummary(list, settings) {
  const eq = equivOf(settings);
  const out = { total: 0, entries: 0, unconverted: 0, reasons: {}, byCategory: {} };
  for (const e of list) {
    if (e.kind !== 'consumption' || e.status === 'running') continue;
    const r = cigEquivalent(e, eq);
    out.entries += 1;
    out.total += r.value;
    out.byCategory[e.categoryId] = (out.byCategory[e.categoryId] || 0) + r.value;
    if (!r.converted) { out.unconverted += 1; out.reasons[r.reason] = (out.reasons[r.reason] || 0) + 1; }
  }
  return out;
}
