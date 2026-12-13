import { r2, type Num } from "./money";

/** Belgische gestructureerde mededeling (OGM/VCS): +++123/4567/89012+++ — 10 cijfers + 2 controlecijfers (mod 97, 0 → 97). */
export function makeStructuredReference(seed: number | string): string {
  const digits = String(seed).replace(/\D/g, "").slice(-10).padStart(10, "0");
  let check = Number(BigInt(digits) % BigInt(97));
  if (check === 0) check = 97;
  const all = digits + String(check).padStart(2, "0");
  return `+++${all.slice(0, 3)}/${all.slice(3, 7)}/${all.slice(7)}+++`;
}
export function isValidStructuredReference(ref: string): boolean {
  const d = ref.replace(/\D/g, "");
  if (d.length !== 12) return false;
  let check = Number(BigInt(d.slice(0, 10)) % BigInt(97));
  if (check === 0) check = 97;
  return check === Number(d.slice(10));
}

/** IBAN-controle (ISO 13616, mod 97). */
export function isValidIBAN(iban: string | null | undefined): boolean {
  if (!iban) return false;
  const s = iban.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const re = s.slice(4) + s.slice(0, 4);
  const num = re.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of num) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}
export const formatIBAN = (iban: string) => iban.replace(/\s/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();

/**
 * EPC QR-code payload (European Payments Council, EPC069-12 v3.0 "SEPA Credit Transfer").
 * Bankapps in België (KBC, Belfius, BNP, ING, Argenta…) kunnen dit scannen.
 */
export function epcPayload(opts: { name: string; iban: string; bic?: string | null; amount: Num; reference?: string | null; text?: string | null }): string {
  const amount = r2(opts.amount);
  if (amount.lte(0) || amount.gt(999999999.99)) throw new Error("Bedrag buiten bereik voor EPC-QR");
  const name = opts.name.slice(0, 70);
  const ref = opts.reference?.replace(/\+/g, "").replace(/\//g, "") ?? "";
  // Gestructureerde Belgische mededeling gaat als ongestructureerde tekst mee: veel Belgische banken herkennen ze zo.
  const isOgm = opts.reference ? isValidStructuredReference(opts.reference) : false;
  const remittance = (isOgm ? opts.reference! : opts.text || opts.reference || "").slice(0, 140);
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    (opts.bic || "").replace(/\s/g, ""),
    name,
    opts.iban.replace(/\s/g, "").toUpperCase(),
    "EUR" + amount.toFixed(2),
    "",
    "", // gestructureerde ISO 11649 RF-referentie (niet gebruikt)
    remittance || ref,
  ].join("\n");
}

/**
 * Betalingskenmerk voor op de factuur en in de QR-code. De gestructureerde mededeling (+++…+++) is
 * Belgisch: die gebruiken we enkel voor klanten in België. Anders is het factuurnummer het kenmerk (null hier).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function paymentRef(doc: any): string | null {
  if (!doc?.structured_reference) return null;
  const cc = String(doc.customer_snapshot?.country || "BE").toUpperCase();
  return cc === "BE" ? String(doc.structured_reference) : null;
}
