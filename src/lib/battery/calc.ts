import { BMS_MODELS, CELLS, CHEMISTRIES, SYSTEMS } from "./catalog";
import type { BmsModel, CellModel, ChemistryId, Draft, SystemVoltage, UseCase } from "./types";

export interface SeriesChoice {
  series: number;
  preset: SystemVoltage | null;
  /** Tension demandée en mode libre, sinon null. */
  customTarget: number | null;
  manual: boolean;
}

export interface CellPlan {
  cell: CellModel;
  series: number;
  parallel: number;
  pFromAh: number;
  pFromA: number;
  packAh: number;
  packA: number;
  packV: number;
  chargeV: number;
  cutoffV: number;
  energyWh: number;
  cellCount: number;
  waste: number;
  score: number;
  massKg: number | null;
  custom: boolean;
}

export interface BmsPick {
  model: BmsModel;
  tier: number;
  need: number;
  fitsCurrent: boolean;
  score: number;
}

export interface WireChoice {
  section: string;
  fuseMaxA: number;
  sizedForA: number;
}

const WIRES: { maxA: number; section: string }[] = [
  { maxA: 15, section: "1,5 mm²" },
  { maxA: 25, section: "2,5 mm²" },
  { maxA: 40, section: "4 mm²" },
  { maxA: 63, section: "6 mm²" },
  { maxA: 80, section: "10 mm²" },
  { maxA: 100, section: "16 mm²" },
  { maxA: 125, section: "25 mm²" },
  { maxA: 160, section: "35 mm²" },
  { maxA: 200, section: "50 mm²" },
  { maxA: 250, section: "70 mm²" },
  { maxA: 320, section: "95 mm²" },
  { maxA: 400, section: "120 mm²" },
];

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function clampInt(n: number, min: number, max: number): number {
  return clamp(Math.round(n), min, max);
}

/** Arrondi supérieur stable (évite 2,0000001 → 3). */
export function groupsNeeded(target: number, unit: number): number {
  if (!(unit > 0) || !(target > 0)) return 1;
  return Math.max(1, Math.ceil(target / unit - 1e-9));
}

export function resolveSeries(draft: Draft): SeriesChoice {
  const chem = CHEMISTRIES[draft.chemistry];
  const preset = draft.systemId === "custom" ? null : (SYSTEMS.find((s) => s.id === draft.systemId) ?? null);
  if (draft.seriesManual != null) {
    return {
      series: clampInt(draft.seriesManual, 1, 36),
      preset,
      customTarget: preset ? null : clamp(draft.customVoltage, 3, 150),
      manual: true,
    };
  }
  if (preset) {
    return { series: preset.s[draft.chemistry], preset, customTarget: null, manual: false };
  }
  const voltage = clamp(draft.customVoltage, 3, 150);
  return {
    series: clampInt(Math.round(voltage / chem.vNom), 1, 36),
    preset: null,
    customTarget: voltage,
    manual: false,
  };
}

export function customCell(draft: Draft): CellModel {
  return {
    id: "custom",
    chemistry: draft.chemistry,
    name: draft.customName.trim() || "Cellule sur mesure",
    format: "sur mesure",
    shape: "prism",
    ah: clamp(draft.customAh, 0.2, 2000),
    continuousA: clamp(draft.customA, 0.5, 2000),
  };
}

export function planFor(cell: CellModel, series: number, ah: number, amps: number, custom = false): CellPlan {
  const chem = CHEMISTRIES[cell.chemistry];
  const safeAh = clamp(ah, 0.5, 2000);
  const safeA = clamp(amps, 1, 2000);
  const pFromAh = groupsNeeded(safeAh, cell.ah);
  const pFromA = groupsNeeded(safeA, cell.continuousA);
  const parallel = Math.max(pFromAh, pFromA);
  const packAh = parallel * cell.ah;
  const packA = parallel * cell.continuousA;
  const packV = series * chem.vNom;
  const waste = (packAh - safeAh) / safeAh;
  const cellCount = series * parallel;
  let score = Math.max(0, waste) * 10;
  score += (parallel - 1) * 0.15;
  score += Math.max(0, cellCount - 32) * 0.01;
  if (cellCount > 200) score += 2;
  if (waste <= 0.05) score -= 1;
  if (waste <= 0.001) score -= 1;
  return {
    cell,
    series,
    parallel,
    pFromAh,
    pFromA,
    packAh,
    packA,
    packV,
    chargeV: series * chem.vMax,
    cutoffV: series * chem.vMin,
    energyWh: packV * packAh,
    cellCount,
    waste,
    score,
    massKg: cell.massG ? (cell.massG * cellCount) / 1000 : null,
    custom,
  };
}

export function rankCells(chemistry: ChemistryId, series: number, ah: number, amps: number): CellPlan[] {
  return CELLS.filter((cell) => cell.chemistry === chemistry)
    .map((cell) => planFor(cell, series, ah, amps))
    .sort((a, b) => a.score - b.score || a.cellCount - b.cellCount);
}

function bmsScore(model: BmsModel, excess: number, use: UseCase): number {
  const span = model.maxS - model.minS;
  let score = excess + span * 0.2 + model.rank * 3;
  if (use === "stockage" && model.uses.includes("stockage")) score -= 30;
  if (use === "stockage" && !model.uses.includes("stockage")) score += 10;
  if (use === "mobilite" && model.uses.includes("mobilite")) score -= 6;
  if (use === "mobilite" && model.uses.includes("stockage") && !model.uses.includes("mobilite")) score += 12;
  return score;
}

export function rankBms(chemistry: ChemistryId, series: number, amps: number, margin: boolean, use: UseCase): BmsPick[] {
  const need = clamp(amps, 1, 2000) * (margin ? 1.25 : 1);
  const compatible = BMS_MODELS.filter(
    (model) => model.chemistries.includes(chemistry) && series >= model.minS && series <= model.maxS,
  );
  const fitting: BmsPick[] = [];
  for (const model of compatible) {
    const tier = model.currents.find((current) => current + 1e-9 >= need);
    if (tier != null) {
      fitting.push({
        model,
        tier,
        need,
        fitsCurrent: true,
        score: bmsScore(model, tier - need, use),
      });
    }
  }
  if (fitting.length > 0) {
    return fitting.sort((a, b) => a.score - b.score || a.tier - b.tier);
  }
  return compatible
    .map((model) => {
      const tier = model.currents[model.currents.length - 1] ?? 0;
      return { model, tier, need, fitsCurrent: false, score: -tier };
    })
    .sort((a, b) => a.score - b.score);
}

export function wireFor(loadA: number): WireChoice {
  const sizedForA = Math.max(10, loadA * 1.25);
  const row = WIRES.find((item) => item.maxA >= sizedForA) ?? WIRES[WIRES.length - 1];
  return { section: row.section, fuseMaxA: row.maxA, sizedForA };
}

export function capacityOptions(ah: number, amps: number): { p: number; cellAh: number; cellA: number }[] {
  const parallels = ah >= 40 ? [1, 2, 3, 4] : [1, 2, 4, 8];
  return parallels
    .filter((p) => ah / p >= 0.8)
    .map((p) => ({ p, cellAh: ah / p, cellA: amps / p }));
}

export function chargeAmps(chemistry: ChemistryId, packAh: number, bmsTier: number | null): number {
  const wanted = CHEMISTRIES[chemistry].chargeC * packAh;
  if (bmsTier == null) return wanted;
  return Math.min(wanted, bmsTier);
}

export function constraintSentence(plan: CellPlan): string {
  const ahLabel = `${plan.pFromAh}P`;
  const aLabel = `${plan.pFromA}P`;
  if (plan.pFromAh > plan.pFromA) {
    return `Le parallèle est fixé par la capacité : ${ahLabel}. Le courant serait déjà couvert en ${aLabel}.`;
  }
  if (plan.pFromA > plan.pFromAh) {
    return `Le parallèle est fixé par le courant : ${aLabel}. La capacité serait déjà couverte en ${ahLabel}, le pack sort à ${plan.packAh} Ah.`;
  }
  return `Capacité et courant demandent tous les deux ${plan.parallel}P.`;
}
