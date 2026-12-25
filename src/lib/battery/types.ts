export type ChemistryId = "liion" | "lifepo4" | "lto";

export type UseCase = "mobilite" | "stockage" | "polyvalent";

export interface Chemistry {
  id: ChemistryId;
  name: string;
  detail: string;
  vNom: number;
  vMax: number;
  vMin: number;
  /** Part de la capacité utilisable conseillée en charge continue. */
  chargeC: number;
  chargeNote: string;
}

export interface SystemVoltage {
  id: string;
  label: string;
  hint: string;
  /** Nombre de séries usuel pour un « système » 12/24/36/48/60/72 V. */
  s: Record<ChemistryId, number>;
}

export interface CellModel {
  id: string;
  chemistry: ChemistryId;
  name: string;
  format: string;
  shape: "cyl" | "prism";
  /** Capacité nominale, Ah. */
  ah: number;
  /** Courant de décharge continu réaliste, A. */
  continuousA: number;
  /** Masse indicative, grammes. Omise si trop incertaine. */
  massG?: number;
  note?: string;
}

export interface BmsModel {
  id: string;
  name: string;
  chemistries: ChemistryId[];
  minS: number;
  maxS: number;
  /** Calibres continus réellement proposés, A. */
  currents: number[];
  /** Pointe typique = continu × facteur, pendant ~1 s. */
  peakFactor: number | null;
  port: "commun";
  comms: string[];
  balance: string;
  sensors: string;
  uses: UseCase[];
  /** Plus petit = famille à préférer à score égal. */
  rank: number;
  note: string;
}

export interface Draft {
  chemistry: ChemistryId;
  /** Id de système, ou "custom". */
  systemId: string;
  customVoltage: number;
  /** Forçage manuel du nombre de séries. */
  seriesManual: number | null;
  ah: number;
  amps: number;
  /** Dimensionne le BMS sur le courant × 1,25. */
  margin: boolean;
  useCase: UseCase;
  /** Null = meilleure cellule du catalogue. */
  cellLock: string | null;
  /** Null = meilleur BMS compatible. */
  bmsLock: string | null;
  customName: string;
  customAh: number;
  customA: number;
}
