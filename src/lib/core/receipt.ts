/**
 * Haalt suggesties uit OCR-tekst van een bonnetje of factuur. Dit zijn enkel SUGGESTIES:
 * de gebruiker moet ze altijd bevestigen. Wat niet zeker gevonden wordt, blijft leeg.
 */
export interface ReceiptGuess { date: string | null; total: string | null; vat: string | null; vatRate: string | null; vatNumber: string | null; supplier: string | null; invoiceNumber: string | null }

const AMOUNT = /(-?\d{1,3}(?:[.\s]\d{3})*(?:[.,]\d{2})|-?\d+[.,]\d{2})(?!\d)/g;
export function toAmount(s: string): string | null {
  let t = s.replace(/\s/g, "");
  if (/,\d{2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/\.\d{2}$/.test(t)) t = t.replace(/,/g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n.toFixed(2) : null;
}

export function parseReceiptText(text: string): ReceiptGuess {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const g: ReceiptGuess = { date: null, total: null, vat: null, vatRate: null, vatNumber: null, supplier: null, invoiceNumber: null };

  const dm = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/) ?? null;
  const im = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (im) g.date = `${im[1]}-${im[2]}-${im[3]}`;
  else if (dm) {
    const y = dm[3].length === 2 ? `20${dm[3]}` : dm[3];
    const d = Number(dm[1]), m = Number(dm[2]);
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) g.date = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  const vn = text.replace(/\s/g, "").match(/\b(BE)?0?([01]\d{3})\.?(\d{3})\.?(\d{3})\b/i);
  const vatLine = text.match(/(?:BTW|TVA|VAT|BE)[^\n]{0,6}?\b(?:BE)?\s?(0?[01]\d{2,3}[.\s]?\d{3}[.\s]?\d{3})\b/i);
  if (vatLine) { const digits = vatLine[1].replace(/\D/g, "").padStart(10, "0"); g.vatNumber = `BE${digits}`; }
  else if (vn && vn[1]) g.vatNumber = `BE${(vn[2] + vn[3] + vn[4]).padStart(10, "0")}`;

  // totaal: lijn met totaal/te betalen; anders grootste bedrag
  const totalKeys = /(te betalen|totaal|total|montant|à payer|a payer|amount due|grand total)/i;
  const exclKeys = /(excl|hors|subtotal|subtotaal|netto|btw|tva|vat)/i;
  let best: string | null = null;
  for (const l of lines) {
    if (totalKeys.test(l) && !exclKeys.test(l)) { const ms = l.match(AMOUNT); if (ms) best = toAmount(ms[ms.length - 1]); }
  }
  if (!best) {
    const all = (text.match(AMOUNT) ?? []).map(toAmount).filter((x): x is string => !!x).map(Number);
    if (all.length) best = Math.max(...all).toFixed(2);
  }
  g.total = best;

  for (const l of lines) {
    const rm = l.match(/(?:btw|tva|vat)[^\d]{0,10}(21|12|6|0)\s?%/i) ?? l.match(/\b(21|12|6)\s?%/);
    if (rm && !g.vatRate) g.vatRate = rm[1];
    if (/(btw|tva|vat)/i.test(l) && !/(nr|nummer|number|n°|BE\s?0)/i.test(l)) { const ms = l.match(AMOUNT); if (ms && !g.vat) g.vat = toAmount(ms[ms.length - 1]); }
  }
  const nm = text.match(/(?:factuur|invoice|facture|bon|ticket)\s*(?:nr\.?|nummer|n°|no\.?|#)?\s*[:.]?\s*([A-Z0-9][A-Z0-9/\-]{2,})/i);
  if (nm) g.invoiceNumber = nm[1];
  g.supplier = lines.find((l) => /[A-Za-z]{3,}/.test(l) && !totalKeys.test(l) && l.length <= 60) ?? null;
  return g;
}
