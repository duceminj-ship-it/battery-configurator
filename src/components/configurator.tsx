import { useEffect, useMemo, useState } from "react";
import { clsx } from "clsx";
import {
  AlertTriangle,
  Battery,
  Bookmark,
  Check,
  CircuitBoard,
  Copy,
  Info,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";
import { CHEMISTRIES, DEFAULT_DRAFT, SCENARIOS, SYSTEMS } from "@/lib/battery/catalog";
import {
  capacityOptions,
  chargeAmps,
  constraintSentence,
  customCell,
  planFor,
  rankBms,
  rankCells,
  resolveSeries,
  wireFor,
  type BmsPick,
  type CellPlan,
} from "@/lib/battery/calc";
import { fmt, fmtAuto, fmtEnergy } from "@/lib/battery/format";
import type { ChemistryId, Draft, UseCase } from "@/lib/battery/types";

const SAVE_KEY = "packlab.saves.v1";

const USES: { id: UseCase; label: string; hint: string }[] = [
  { id: "mobilite", label: "Mobilité", hint: "vélo, scooter" },
  { id: "stockage", label: "Stockage", hint: "solaire, onduleur" },
  { id: "polyvalent", label: "Polyvalent", hint: "les deux" },
];

interface SavedPack {
  id: string;
  name: string;
  draft: Draft;
  at: number;
}

interface Note {
  tone: "warn" | "info";
  text: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function parseLoose(raw: string): number | null {
  const n = Number(raw.replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
}

function fmtInput(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function isChemistry(value: unknown): value is ChemistryId {
  return value === "liion" || value === "lifepo4" || value === "lto";
}

function isUse(value: unknown): value is UseCase {
  return value === "mobilite" || value === "stockage" || value === "polyvalent";
}

function sanitize(value: unknown): Draft | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<Draft>;
  if (!isChemistry(raw.chemistry)) return null;
  return {
    ...DEFAULT_DRAFT,
    ...raw,
    chemistry: raw.chemistry,
    systemId: typeof raw.systemId === "string" ? raw.systemId : DEFAULT_DRAFT.systemId,
    customVoltage: typeof raw.customVoltage === "number" ? raw.customVoltage : DEFAULT_DRAFT.customVoltage,
    seriesManual: typeof raw.seriesManual === "number" ? raw.seriesManual : null,
    ah: typeof raw.ah === "number" ? raw.ah : DEFAULT_DRAFT.ah,
    amps: typeof raw.amps === "number" ? raw.amps : DEFAULT_DRAFT.amps,
    margin: Boolean(raw.margin),
    useCase: isUse(raw.useCase) ? raw.useCase : DEFAULT_DRAFT.useCase,
    cellLock: typeof raw.cellLock === "string" ? raw.cellLock : null,
    bmsLock: typeof raw.bmsLock === "string" ? raw.bmsLock : null,
    customName: typeof raw.customName === "string" ? raw.customName : DEFAULT_DRAFT.customName,
    customAh: typeof raw.customAh === "number" ? raw.customAh : DEFAULT_DRAFT.customAh,
    customA: typeof raw.customA === "number" ? raw.customA : DEFAULT_DRAFT.customA,
  };
}

function chipClass(active: boolean): string {
  return clsx(
    "min-h-11 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors",
    active
      ? "border-brass bg-brass text-brass-ink"
      : "border-line bg-raised text-ink hover:border-brass",
  );
}

export function Configurator() {
  const [draft, setDraft] = useState<Draft>(DEFAULT_DRAFT);
  const [saves, setSaves] = useState<SavedPack[]>([]);
  const [packName, setPackName] = useState("");
  const [copied, setCopied] = useState(false);
  const [specOpen, setSpecOpen] = useState(false);
  const [stored, setStored] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      const next: SavedPack[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const row = item as Partial<SavedPack>;
        const clean = sanitize(row.draft);
        if (!clean || typeof row.id !== "string" || typeof row.name !== "string") continue;
        next.push({ id: row.id, name: row.name, draft: clean, at: typeof row.at === "number" ? row.at : 0 });
      }
      setSaves(next.slice(0, 12));
    } catch {
      /* mémoire locale illisible : on ignore */
    }
  }, []);

  const seriesChoice = useMemo(() => resolveSeries(draft), [draft]);
  const chem = CHEMISTRIES[draft.chemistry];
  const ranked = useMemo(
    () => rankCells(draft.chemistry, seriesChoice.series, draft.ah, draft.amps),
    [draft.chemistry, draft.ah, draft.amps, seriesChoice.series],
  );

  const plan = useMemo(() => {
    if (draft.cellLock === "custom") {
      return planFor(customCell(draft), seriesChoice.series, draft.ah, draft.amps, true);
    }
    if (draft.cellLock) {
      const locked = ranked.find((item) => item.cell.id === draft.cellLock);
      if (locked) return locked;
    }
    return ranked[0] ?? planFor(customCell(draft), seriesChoice.series, draft.ah, draft.amps, true);
  }, [draft, ranked, seriesChoice.series]);

  const bmsPicks = useMemo(
    () => rankBms(draft.chemistry, plan.series, draft.amps, draft.margin, draft.useCase),
    [draft.chemistry, draft.amps, draft.margin, draft.useCase, plan.series],
  );
  const pinnedBms = bmsPicks.find((item) => item.model.id === draft.bmsLock) ?? null;
  const bms = pinnedBms ?? bmsPicks[0] ?? null;
  const wire = wireFor(draft.amps);
  const options = capacityOptions(draft.ah, draft.amps);
  const charge = chargeAmps(draft.chemistry, plan.packAh, bms?.tier ?? null);
  const cRate = chem.chargeC * plan.packAh;
  const shownCells = ranked.filter((item) => item.parallel <= 12 && item.cellCount <= 240);
  const baseCells = shownCells.length > 0 ? shownCells : ranked.slice(0, 4);
  const cellsToShow =
    draft.cellLock && !baseCells.some((item) => item.cell.id === draft.cellLock)
      ? [...ranked.filter((item) => item.cell.id === draft.cellLock), ...baseCells]
      : baseCells;

  const bestId = ranked[0]?.cell.id ?? null;
  const notes = useMemo(() => buildNotes(draft, plan, bms), [draft, plan, bms]);

  const spec = buildSpec(draft, plan, bms, wire, charge);
  const suggestedName = `${chem.name} ${fmtAuto(plan.packV)} V ${fmtAuto(plan.packAh)} Ah`;

  function patch(partial: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...partial }));
  }

  function chooseSystem(id: string) {
    setDraft((current) => {
      if (id === "custom") {
        const currentSeries = resolveSeries(current).series;
        const volts = Math.round(currentSeries * CHEMISTRIES[current.chemistry].vNom * 10) / 10;
        return { ...current, systemId: "custom", customVoltage: volts, seriesManual: null, bmsLock: null };
      }
      return { ...current, systemId: id, seriesManual: null, bmsLock: null };
    });
  }

  function nudgeSeries(delta: number) {
    setDraft((current) => {
      const series = resolveSeries(current).series;
      return { ...current, seriesManual: clamp(series + delta, 1, 36), bmsLock: null };
    });
  }

  function applyScenario(id: string) {
    const scenario = SCENARIOS.find((item) => item.id === id);
    if (!scenario) return;
    setDraft((current) => ({
      ...current,
      ...scenario.draft,
      seriesManual: null,
      bmsLock: null,
    }));
  }

  function persist(next: SavedPack[]) {
    setSaves(next);
    localStorage.setItem(SAVE_KEY, JSON.stringify(next));
  }

  function savePack() {
    const entry: SavedPack = {
      id: crypto.randomUUID(),
      name: packName.trim() || suggestedName,
      draft,
      at: Date.now(),
    };
    persist([entry, ...saves].slice(0, 12));
    setPackName("");
    setStored(true);
    window.setTimeout(() => setStored(false), 1600);
  }

  async function copySpec() {
    try {
      await navigator.clipboard.writeText(spec);
      setCopied(true);
      setSpecOpen(false);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
      setSpecOpen(true);
    }
  }

  const voltageLabel = seriesChoice.preset?.label ?? "libre";

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 md:py-10">
      <header className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-brass text-brass-ink">
          <Battery className="size-6" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="font-mono text-xs tracking-widest text-brass">PACKLAB</p>
          <h1 className="mt-1 text-3xl font-semibold text-ink md:text-4xl">
            Le pack, les cellules, le BMS JBD.
          </h1>
          <p className="mt-2 max-w-2xl text-base text-muted">
            Choisissez la chimie, la tension et les ampères. PackLab donne le nombre de cellules,
            leur capacité et la carte JBD à commander.
          </p>
        </div>
      </header>

      <div className="mt-6 flex flex-wrap gap-2">
        {SCENARIOS.map((scenario) => (
          <button key={scenario.id} type="button" className={chipClass(false)} onClick={() => applyScenario(scenario.id)}>
            {scenario.label}
          </button>
        ))}
      </div>

      <section
        className="mt-6 rounded-xl border border-line bg-surface p-4 md:p-6"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="font-mono text-xs tracking-widest text-muted">
              {chem.name} · système {voltageLabel}
            </p>
            <p className="mt-2 font-mono text-5xl font-medium tabular-nums text-brass">
              {plan.series}S{plan.parallel}P
            </p>
            <p className="mt-3 max-w-xl text-base text-ink">
              {plan.cellCount} × {plan.cell.name} de {fmtAuto(plan.cell.ah)} Ah.
              {bms
                ? ` BMS ${bms.model.name} ${fmtAuto(bms.tier)} A.`
                : " Aucun BMS JBD du catalogue ne couvre cette série."}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Metric label="Nominale" value={`${fmtAuto(plan.packV)} V`} />
            <Metric label="Capacité" value={`${fmtAuto(plan.packAh)} Ah`} />
            <Metric label="Énergie" value={fmtEnergy(plan.energyWh)} />
            <Metric label="Cellules" value={fmtAuto(plan.cellCount)} />
          </dl>
        </div>
        <VoltageSpan cutoff={plan.cutoffV} nominal={plan.packV} charge={plan.chargeV} />
      </section>

      {notes.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {notes.map((note) => {
            const Icon = note.tone === "warn" ? AlertTriangle : Info;
            return (
              <li
                key={note.text}
                className={clsx(
                  "flex gap-3 rounded-lg border px-3 py-3 text-sm",
                  note.tone === "warn" ? "border-warn/50 bg-surface" : "border-line bg-surface",
                )}
              >
                <Icon
                  className={clsx("mt-0.5 size-4 shrink-0", note.tone === "warn" ? "text-warn" : "text-brass")}
                  aria-hidden
                />
                <span className="text-ink">{note.text}</span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-6 grid min-w-0 items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <section className="min-w-0 rounded-xl border border-line bg-surface p-4 md:p-5">
          <h2 className="text-lg font-semibold">Consigne</h2>
          <div className="mt-4 space-y-5">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Chimie</legend>
              <div className="grid grid-cols-3 gap-2">
                {(Object.values(CHEMISTRIES)).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={chipClass(draft.chemistry === item.id)}
                    aria-pressed={draft.chemistry === item.id}
                    onClick={() =>
                      patch({
                        chemistry: item.id,
                        cellLock: draft.cellLock === "custom" ? "custom" : null,
                        bmsLock: null,
                      })
                    }
                  >
                    <span className="block">{item.name}</span>
                    <span className={clsx("mt-0.5 block text-xs font-normal", draft.chemistry === item.id ? "text-brass-ink/80" : "text-muted")}>
                      {fmtAuto(item.vNom)} V
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{chem.chargeNote}</p>
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-medium">Tension du système</legend>
              <div className="grid grid-cols-4 gap-2">
                {SYSTEMS.map((system) => (
                  <button
                    key={system.id}
                    type="button"
                    className={chipClass(draft.systemId === system.id)}
                    aria-pressed={draft.systemId === system.id}
                    onClick={() => chooseSystem(system.id)}
                  >
                    {system.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={chipClass(draft.systemId === "custom")}
                  aria-pressed={draft.systemId === "custom"}
                  onClick={() => chooseSystem("custom")}
                >
                  Autre
                </button>
              </div>
              {draft.systemId !== "custom" && seriesChoice.preset ? (
                <p className="mt-2 text-xs text-muted">
                  {seriesChoice.preset.hint} · standard {chem.name} : {seriesChoice.preset.s[draft.chemistry]}S,{" "}
                  {fmtAuto(seriesChoice.preset.s[draft.chemistry] * chem.vNom)} V.
                </p>
              ) : null}
              {draft.systemId === "custom" ? (
                <div className="mt-3">
                  <NumericField
                    label="Tension visée"
                    suffix="V"
                    min={3}
                    max={150}
                    value={draft.customVoltage}
                    onChange={(customVoltage) => patch({ customVoltage, seriesManual: null, bmsLock: null })}
                  />
                </div>
              ) : null}
            </fieldset>

            <div>
              <p className="mb-2 text-sm font-medium">Nombre de séries</p>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-raised px-2 py-1">
                <button
                  type="button"
                  className="grid size-11 place-items-center rounded-md text-ink disabled:opacity-40"
                  onClick={() => nudgeSeries(-1)}
                  disabled={plan.series <= 1}
                  aria-label="Retirer une série"
                >
                  <Minus className="size-4" aria-hidden />
                </button>
                <p className="text-center">
                  <span className="block font-mono text-xl tabular-nums">{plan.series}S</span>
                  <span className="block text-xs text-muted">{fmtAuto(plan.packV)} V nominaux</span>
                </p>
                <button
                  type="button"
                  className="grid size-11 place-items-center rounded-md text-ink disabled:opacity-40"
                  onClick={() => nudgeSeries(1)}
                  disabled={plan.series >= 36}
                  aria-label="Ajouter une série"
                >
                  <Plus className="size-4" aria-hidden />
                </button>
              </div>
              {draft.seriesManual != null ? (
                <button
                  type="button"
                  className="mt-2 text-sm text-brass underline-offset-2 hover:underline"
                  onClick={() => patch({ seriesManual: null, bmsLock: null })}
                >
                  Recalculer S automatiquement
                </button>
              ) : null}
            </div>

            <NumericField
              label="Capacité du pack"
              suffix="Ah"
              min={0.5}
              max={2000}
              value={draft.ah}
              onChange={(ah) => patch({ ah })}
              hint="Ampères-heures stockés, pas le courant."
            />
            <NumericField
              label="Courant continu"
              suffix="A"
              min={1}
              max={1000}
              value={draft.amps}
              onChange={(amps) => patch({ amps, bmsLock: null })}
              hint="Ce que le pack doit pouvoir débiter en continu."
            />

            <fieldset>
              <legend className="mb-2 text-sm font-medium">Usage du BMS</legend>
              <div className="grid gap-2">
                {USES.map((use) => (
                  <button
                    key={use.id}
                    type="button"
                    className={clsx(chipClass(draft.useCase === use.id), "flex items-baseline justify-between gap-3")}
                    aria-pressed={draft.useCase === use.id}
                    onClick={() => patch({ useCase: use.id, bmsLock: null })}
                  >
                    <span>{use.label}</span>
                    <span className={clsx("text-xs font-normal", draft.useCase === use.id ? "text-brass-ink/80" : "text-muted")}>
                      {use.hint}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <button
              type="button"
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-line bg-raised px-3 py-2 text-left"
              aria-pressed={draft.margin}
              onClick={() => patch({ margin: !draft.margin, bmsLock: null })}
            >
              <span>
                <span className="block text-sm font-medium">Marge 25 % sur le BMS</span>
                <span className="block text-xs text-muted">
                  Cherche un calibre ≥ {fmtAuto(draft.amps * 1.25)} A
                </span>
              </span>
              <span
                className={clsx(
                  "flex h-6 w-11 shrink-0 items-center rounded-full px-0.5",
                  draft.margin ? "justify-end bg-brass" : "justify-start bg-line",
                )}
                aria-hidden
              >
                <span className={clsx("size-5 rounded-full", draft.margin ? "bg-brass-ink" : "bg-ink")} />
              </span>
            </button>
          </div>
        </section>

        <div className="min-w-0 space-y-6">
          <section className="rounded-xl border border-line bg-surface p-4 md:p-5">
            <h2 className="text-lg font-semibold">Capacité de chaque cellule</h2>
            <p className="mt-1 text-sm text-muted">
              Pour tenir {fmtAuto(draft.ah)} Ah et {fmtAuto(draft.amps)} A en {plan.series}S, la cellule unitaire
              doit au moins faire :
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs tracking-wide text-muted">
                  <tr>
                    <th className="pb-2 font-medium">Montage</th>
                    <th className="pb-2 font-medium">Capacité</th>
                    <th className="pb-2 font-medium">Courant mini</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {options.map((option) => (
                    <tr key={option.p} className="border-t border-line">
                      <td className="py-2">{plan.series}S{option.p}P</td>
                      <td className="py-2">{fmtAuto(option.cellAh)} Ah</td>
                      <td className="py-2">{fmtAuto(option.cellA)} A</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 md:p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-semibold">Cellules</h2>
              {draft.cellLock ? (
                <button
                  type="button"
                  className="text-sm text-brass underline-offset-2 hover:underline"
                  onClick={() => patch({ cellLock: null })}
                >
                  Meilleur choix
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-muted">{constraintSentence(plan)}</p>
            <div className="mt-4 space-y-2">
              {cellsToShow.map((item) => (
                <CellRow
                  key={item.cell.id}
                  plan={item}
                  active={plan.cell.id === item.cell.id && !plan.custom}
                  best={item.cell.id === bestId}
                  onSelect={() => patch({ cellLock: item.cell.id })}
                />
              ))}
              <button
                type="button"
                className={clsx(
                  "w-full rounded-lg border px-3 py-3 text-left",
                  plan.custom ? "border-brass bg-brass/10" : "border-line bg-raised hover:border-brass",
                )}
                aria-pressed={plan.custom}
                onClick={() => patch({ cellLock: "custom" })}
              >
                <span className="block text-sm font-medium">Cellule sur mesure</span>
                <span className="mt-0.5 block text-sm text-muted">Entrer une capacité et un courant qui ne sont pas au catalogue.</span>
              </button>
            </div>
            {plan.custom ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <label className="block sm:col-span-3">
                  <span className="mb-2 block text-sm font-medium">Nom</span>
                  <input
                    className="w-full rounded-lg border border-line bg-canvas px-3 py-3 text-base text-ink outline-none"
                    value={draft.customName}
                    maxLength={48}
                    onChange={(event) => patch({ customName: event.target.value, cellLock: "custom" })}
                  />
                </label>
                <NumericField
                  label="Capacité unitaire"
                  suffix="Ah"
                  min={0.2}
                  max={2000}
                  value={draft.customAh}
                  onChange={(customAh) => patch({ customAh, cellLock: "custom" })}
                />
                <NumericField
                  label="Courant unitaire"
                  suffix="A"
                  min={0.5}
                  max={2000}
                  value={draft.customA}
                  onChange={(customA) => patch({ customA, cellLock: "custom" })}
                />
              </div>
            ) : null}
            <PackMatrix plan={plan} />
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Mini label="Charge max" value={`${fmtAuto(plan.chargeV)} V`} />
              <Mini label="Coupure" value={`${fmtAuto(plan.cutoffV)} V`} />
              <Mini label="Courant cellules" value={`${fmtAuto(plan.packA)} A`} />
              {plan.massKg != null ? <Mini label="Masse indicative" value={`${fmt(plan.massKg, plan.massKg >= 20 ? 0 : 1)} kg`} /> : null}
            </dl>
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 md:p-5">
            <div className="flex items-center gap-2">
              <CircuitBoard className="size-5 text-brass" aria-hidden />
              <h2 className="text-lg font-semibold">BMS JBD</h2>
            </div>
            {bms ? (
              <>
                <p className="mt-3 font-mono text-2xl tabular-nums text-brass">
                  {bms.model.name}
                  <span className="text-ink"> · {fmtAuto(bms.tier)} A</span>
                </p>
                <p className="mt-2 text-sm text-ink">{bms.model.note}</p>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <Mini label="Séries couvertes" value={`${bms.model.minS}–${bms.model.maxS}S`} />
                  <Mini label="Port" value="Commun (charge et décharge)" />
                  <Mini label="Communication" value={bms.model.comms.join(", ")} />
                  <Mini label="Équilibrage" value={bms.model.balance} />
                  <Mini
                    label="Pointe"
                    value={bms.model.peakFactor ? `≈ ${fmtAuto(bms.tier * bms.model.peakFactor)} A / 1 s` : "à confirmer"}
                  />
                  <Mini label="Sondes" value={bms.model.sensors} />
                </dl>
                <p className="mt-3 text-sm text-muted">
                  Commander la version {chem.name}, {plan.series}S. Appli Bluetooth Xiaoxiang / JBD, ou logiciel PC JBDTools.
                  {draft.bmsLock && !pinnedBms ? " Le BMS épinglé ne couvre plus ce pack." : ""}
                </p>
                {bmsPicks.length > 1 ? (
                  <div className="mt-4 space-y-2">
                    <p className="text-xs tracking-widest text-muted">AUTRES CARTES COMPATIBLES</p>
                    {bmsPicks
                      .filter((item) => item.model.id !== bms.model.id)
                      .slice(0, 3)
                      .map((item) => (
                        <button
                          key={item.model.id}
                          type="button"
                          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-line bg-raised px-3 py-2 text-left hover:border-brass"
                          onClick={() => patch({ bmsLock: item.model.id })}
                        >
                          <span className="text-sm font-medium">{item.model.name}</span>
                          <span className="font-mono text-sm tabular-nums text-muted">
                            {fmtAuto(item.tier)} A{item.fitsCurrent ? "" : " max"}
                          </span>
                        </button>
                      ))}
                    {draft.bmsLock ? (
                      <button
                        type="button"
                        className="text-sm text-brass underline-offset-2 hover:underline"
                        onClick={() => patch({ bmsLock: null })}
                      >
                        Revenir au BMS recommandé
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="mt-3 text-sm text-ink">
                Pas de famille JBD dans la plage {plan.series}S pour cette chimie. Le LTO s'arrête ici à 24S,
                le Li-ion / LiFePO4 haute tension à 30S sur SP30S005.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 md:p-5">
            <h2 className="text-lg font-semibold">Câblage</h2>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <Mini label="Fils d'équilibrage" value={`${plan.series + 1} fils, B0 à B${plan.series}`} />
              <Mini label="Section de puissance" value={wire.section} />
              <Mini label="Fusible positif" value={`≤ ${fmtAuto(wire.fuseMaxA)} A`} />
              <Mini
                label="Chargeur"
                value={
                  bms && cRate > bms.tier + 0.5
                    ? `${fmtAuto(plan.chargeV)} V · ≤ ${fmtAuto(charge)} A`
                    : `${fmtAuto(plan.chargeV)} V · ${fmtAuto(charge)} A`
                }
              />
            </dl>
            <p className="mt-3 text-sm text-muted">
              B0 sur le moins du premier groupe, puis B1, B2, jusqu'à B{plan.series} sur le plus du dernier.
              Une inversion détruit la carte. La section est prévue pour {fmtAuto(wire.sizedForA)} A (courant visé × 1,25),
              pas pour le courant de pointe des cellules. Le fusible protège le câble.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brass px-4 text-sm font-medium text-brass-ink"
                onClick={() => void copySpec()}
              >
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? "Fiche copiée" : "Copier la fiche"}
              </button>
            </div>
            {specOpen ? (
              <textarea
                readOnly
                className="mt-3 w-full rounded-lg border border-line bg-canvas p-3 font-mono text-xs text-ink"
                rows={10}
                value={spec}
                aria-label="Fiche du pack"
              />
            ) : null}
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 md:p-5">
            <h2 className="text-lg font-semibold">Packs enregistrés</h2>
            <p className="mt-1 text-sm text-muted">Restent sur cet appareil.</p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-base text-ink outline-none"
                placeholder={suggestedName}
                value={packName}
                maxLength={60}
                onChange={(event) => setPackName(event.target.value)}
                aria-label="Nom du pack"
              />
              <button
                type="button"
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-line bg-raised px-4 text-sm font-medium"
                onClick={savePack}
              >
                <Bookmark className="size-4" aria-hidden />
                {stored ? "Enregistré" : "Enregistrer"}
              </button>
            </div>
            {saves.length > 0 ? (
              <ul className="mt-4 space-y-2">
                {saves.map((item) => (
                  <li key={item.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      className="min-h-11 min-w-0 flex-1 truncate rounded-lg border border-line bg-raised px-3 text-left text-sm hover:border-brass"
                      onClick={() => {
                        const clean = sanitize(item.draft);
                        if (clean) setDraft(clean);
                      }}
                    >
                      {item.name}
                    </button>
                    <button
                      type="button"
                      className="grid size-11 place-items-center rounded-lg border border-line text-muted hover:text-ink"
                      aria-label={`Supprimer ${item.name}`}
                      onClick={() => persist(saves.filter((row) => row.id !== item.id))}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      </div>

      <p className="mt-8 max-w-3xl text-xs text-muted">
        Prédimensionnement à partir des familles Jiabaida publiées (SP, DB, AP, UP) et de fiches cellules courantes.
        Les seuils exacts dépendent de la révision. Fusible, appairage et ordre des fils d'équilibrage ne sont pas optionnels.
      </p>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono text-lg tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-raised px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-ink">{value}</dd>
    </div>
  );
}

function NumericField({
  label,
  value,
  onChange,
  min,
  max,
  suffix,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  suffix: string;
  hint?: string;
}) {
  const [text, setText] = useState(() => fmtInput(value));

  useEffect(() => {
    setText((prev) => {
      const parsed = parseLoose(prev);
      if (parsed != null && Math.abs(parsed - value) < 1e-6) return prev;
      return fmtInput(value);
    });
  }, [value]);

  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium">{label}</span>
      <span className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 focus-within:border-brass">
        <input
          className="w-full bg-transparent py-3 font-mono text-base tabular-nums text-ink outline-none"
          inputMode="decimal"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            const parsed = parseLoose(event.target.value);
            if (parsed != null && parsed > 0) onChange(parsed);
          }}
          onBlur={() => {
            const parsed = parseLoose(text);
            const next = parsed == null ? value : clamp(parsed, min, max);
            onChange(next);
            setText(fmtInput(next));
          }}
        />
        <span className="font-mono text-sm text-muted">{suffix}</span>
      </span>
      {hint ? <span className="mt-2 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

function CellRow({
  plan,
  active,
  best,
  onSelect,
}: {
  plan: CellPlan;
  active: boolean;
  best: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={clsx(
        "flex w-full items-center gap-3 rounded-lg border px-3 py-3 text-left",
        active ? "border-brass bg-brass/10" : "border-line bg-raised hover:border-brass",
      )}
      aria-pressed={active}
      onClick={onSelect}
    >
      <span className="w-16 shrink-0 font-mono text-sm tabular-nums text-brass">
        {plan.series}S{plan.parallel}P
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{plan.cell.name}</span>
        <span className="block truncate text-sm text-muted">
          {plan.cell.format} · {fmtAuto(plan.cell.ah)} Ah · {fmtAuto(plan.cell.continuousA)} A · {plan.cellCount} pcs
        </span>
      </span>
      {best ? <span className="shrink-0 text-xs font-medium text-brass">Idéale</span> : null}
    </button>
  );
}

function PackMatrix({ plan }: { plan: CellPlan }) {
  const showS = Math.min(plan.series, 24);
  const showP = Math.min(plan.parallel, 6);
  const truncated = showS < plan.series || showP < plan.parallel;
  return (
    <figure className="mt-4 min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <span className="font-mono text-xs text-muted">B−</span>
        <div className="flex min-w-0 gap-1 overflow-x-auto pb-1">
          {Array.from({ length: showS }, (_, series) => (
            <div key={series} className="flex flex-col gap-1 rounded-md bg-canvas p-1">
              {Array.from({ length: showP }, (_, parallel) => (
                <span
                  key={parallel}
                  className={clsx(
                    "bg-brass",
                    plan.cell.shape === "cyl" ? "size-3.5 rounded-full" : "h-5 w-3.5 rounded-sm",
                  )}
                />
              ))}
            </div>
          ))}
        </div>
        <span className="font-mono text-xs text-muted">B+</span>
      </div>
      <figcaption className="mt-2 text-sm text-muted">
        {plan.parallel > 1 ? `${plan.parallel} cellules en parallèle par colonne, ` : "Une cellule par colonne, "}
        {plan.series} colonnes en série.
        {truncated ? " Aperçu partiel." : ""} Lecture du négatif vers le positif.
      </figcaption>
    </figure>
  );
}

function VoltageSpan({ cutoff, nominal, charge }: { cutoff: number; nominal: number; charge: number }) {
  const span = Math.max(charge - cutoff, 0.1);
  const pos = clamp(((nominal - cutoff) / span) * 100, 2, 98);
  return (
    <div className="mt-6">
      <div className="relative h-2 rounded-full bg-raised">
        <div className="absolute inset-y-0 left-0 rounded-full bg-brass" style={{ width: `${pos}%` }} />
      </div>
      <div className="mt-2 flex justify-between gap-3 font-mono text-xs tabular-nums text-muted">
        <span>{fmtAuto(cutoff)} V coupure</span>
        <span className="text-ink">{fmtAuto(nominal)} V</span>
        <span>{fmtAuto(charge)} V charge</span>
      </div>
    </div>
  );
}

function buildNotes(draft: Draft, plan: CellPlan, bms: BmsPick | null): Note[] {
  const chem = CHEMISTRIES[draft.chemistry];
  const notes: Note[] = [];
  const preset = draft.systemId === "custom" ? null : SYSTEMS.find((item) => item.id === draft.systemId) ?? null;

  if (draft.chemistry === "lto") {
    notes.push({
      tone: "warn",
      text: "Le catalogue officiel JBD couvre le Li-ion NMC et le LiFePO4, pas le LTO. Il faut une carte dont la fiche affiche des seuils autour de 2,3 V. Une carte Li-ion ou LiFePO4 ne se reprogramme pas d'un clic.",
    });
  }
  if (!bms) {
    notes.push({
      tone: "warn",
      text: `Aucune famille JBD retenue ne couvre ${plan.series}S en ${chem.name}. Descendez en série, ou faites fabriquer la carte.`,
    });
  } else if (!bms.fitsCurrent) {
    notes.push({
      tone: "warn",
      text: `Le plus gros calibre compatible fait ${fmtAuto(bms.tier)} A, sous les ${fmtAuto(bms.need)} A demandés.`,
    });
  }
  if (draft.seriesManual != null && preset) {
    const standard = preset.s[draft.chemistry];
    if (standard !== plan.series) {
      notes.push({
        tone: "info",
        text: `Le standard ${preset.label} ${chem.name} est ${standard}S (${fmtAuto(standard * chem.vNom)} V). Ici la série est forcée à ${plan.series}S.`,
      });
    }
  }
  if (draft.systemId === "custom" && draft.seriesManual == null) {
    const delta = plan.packV - draft.customVoltage;
    if (Math.abs(delta) / Math.max(draft.customVoltage, 1) > 0.02) {
      notes.push({
        tone: "info",
        text: `Le pack sort à ${fmtAuto(plan.packV)} V nominaux, soit ${fmtAuto(delta)} V par rapport aux ${fmtAuto(draft.customVoltage)} V demandés.`,
      });
    }
  }
  if (!draft.seriesManual && preset?.id === "48" && draft.chemistry === "lifepo4") {
    notes.push({
      tone: "info",
      text: "Un « 48 V » LiFePO4 est un 16S : 51,2 V nominaux et 58,4 V en charge. Les onduleurs 48 V sont prévus pour cette fenêtre.",
    });
  }
  if (plan.waste > 0.15) {
    notes.push({
      tone: "info",
      text: `Cette cellule donne ${fmtAuto(plan.packAh)} Ah, soit ${fmt(plan.waste * 100, 0)} % au-dessus des ${fmtAuto(draft.ah)} Ah visés.`,
    });
  }
  if (plan.packAh >= 100) {
    notes.push({
      tone: "info",
      text: "L'équilibrage JBD est passif, souvent sous 120 mA. Au-dessus de 100 Ah, il est lent : trier les cellules avant de fermer le pack.",
    });
  }
  if (bms && plan.packA > bms.tier * 1.5) {
    notes.push({
      tone: "info",
      text: `Les cellules peuvent fournir environ ${fmtAuto(plan.packA)} A. Le BMS coupera vers ${fmtAuto(bms.tier)} A continus.`,
    });
  }
  return notes;
}

function buildSpec(
  draft: Draft,
  plan: CellPlan,
  bms: BmsPick | null,
  wire: { section: string; fuseMaxA: number },
  charge: number,
): string {
  const chem = CHEMISTRIES[draft.chemistry];
  const lines = [
    `Pack ${chem.name} ${plan.series}S${plan.parallel}P`,
    `Cellules : ${plan.cellCount} × ${plan.cell.name} ${fmtAuto(plan.cell.ah)} Ah (${fmtAuto(chem.vNom)} V, ${fmtAuto(plan.cell.continuousA)} A continus)`,
    `Tension nominale : ${fmtAuto(plan.packV)} V`,
    `Tension de charge : ${fmtAuto(plan.chargeV)} V`,
    `Coupure : ${fmtAuto(plan.cutoffV)} V`,
    `Capacité : ${fmtAuto(plan.packAh)} Ah · ${fmtEnergy(plan.energyWh)}`,
    `Courant continu cellules : ${fmtAuto(plan.packA)} A`,
    `Courant d'usage visé : ${fmtAuto(draft.amps)} A`,
    "",
  ];
  if (bms) {
    lines.push(`BMS : ${bms.model.name} version ${chem.name}, ${plan.series}S, ${fmtAuto(bms.tier)} A continus`);
    lines.push(`Port commun · ${bms.model.comms.join(" / ")}`);
    if (!bms.fitsCurrent) {
      lines.push(`Attention : calibre max ${fmtAuto(bms.tier)} A, besoin ${fmtAuto(bms.need)} A.`);
    }
  } else {
    lines.push("BMS : aucune famille JBD du catalogue ne couvre ce nombre de séries.");
  }
  lines.push(`Fils d'équilibrage : ${plan.series + 1} (B0 à B${plan.series})`);
  lines.push(`Câble de puissance : ${wire.section}`);
  lines.push(`Fusible : ≤ ${fmtAuto(wire.fuseMaxA)} A sur le positif`);
  lines.push(`Chargeur : ${fmtAuto(plan.chargeV)} V · ${fmtAuto(charge)} A`);
  return lines.join("\n");
}
