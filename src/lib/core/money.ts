import Decimal from "decimal.js";

// Alle geldberekeningen via decimal.js (geen floating-point fouten).
// Afronding: half-up (weg van nul) op 2 decimalen, zoals gebruikelijk in België en vereist door EN 16931.
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Num = Decimal.Value | null | undefined;
export const D = (v: Num): Decimal => {
  if (v === null || v === undefined || v === "") return new Decimal(0);
  if (typeof v === "string") {
    const s = v.replace(/\s/g, "").replace(",", ".");
    if (!/^-?\d*\.?\d*(e-?\d+)?$/i.test(s) || s === "" || s === "-" || s === ".") return new Decimal(0);
    return new Decimal(s);
  }
  if (typeof v === "number" && !Number.isFinite(v)) return new Decimal(0);
  return new Decimal(v);
};
export const r2 = (v: Num): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const r4 = (v: Num): Decimal => D(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
export const sum = (vals: Num[]): Decimal => vals.reduce<Decimal>((a, b) => a.plus(D(b)), new Decimal(0));
export const toNum = (v: Num): number => D(v).toNumber();
export const fix2 = (v: Num): string => r2(v).toFixed(2);

const fmtCache = new Map<string, Intl.NumberFormat>();
export function formatEUR(v: Num, locale = "nl-BE", currency = "EUR"): string {
  const key = locale + currency;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    fmtCache.set(key, f);
  }
  return f.format(r2(v).toNumber());
}
export function formatNum(v: Num, digits = 2, locale = "nl-BE"): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: digits }).format(D(v).toNumber());
}
export function formatPct(v: Num, digits = 1, locale = "nl-BE"): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: digits }).format(D(v).toNumber()) + "%";
}
export { Decimal };
