const FR = "fr-FR";

export function fmt(n: number, digits: number): string {
  return new Intl.NumberFormat(FR, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function fmtAuto(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) return fmt(rounded, 0);
  if (Math.abs(rounded * 10 - Math.round(rounded * 10)) < 0.001) return fmt(rounded, 1);
  return fmt(rounded, 2);
}

export function fmtEnergy(wh: number): string {
  if (wh >= 1000) return `${fmt(wh / 1000, wh >= 10000 ? 1 : 2)} kWh`;
  return `${fmtAuto(wh)} Wh`;
}
