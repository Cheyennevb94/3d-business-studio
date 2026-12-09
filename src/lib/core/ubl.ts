/* eslint-disable @typescript-eslint/no-explicit-any */
import { XMLParser } from "fast-xml-parser";
import { D, r2, Decimal } from "./money";
import { computeTotals, type DocInput, type VatCategory } from "./vat";

/**
 * Peppol BIS Billing 3.0 (UBL 2.1) generator, basisvalidatie en import.
 * Specificatie: https://docs.peppol.eu/poacc/billing/3.0/
 */

export interface UblParty {
  name: string;
  street?: string | null;
  city?: string | null;
  postalCode?: string | null;
  country: string;
  vatNumber?: string | null; // volledig, bv. BE0123456789
  enterpriseNumber?: string | null; // KBO zonder punten
  endpointId?: string | null; // "0208:0123456789"
  email?: string | null;
  phone?: string | null;
  contactName?: string | null;
}

export interface UblLine {
  id: string | number;
  name: string;
  description?: string | null;
  quantity: string | number;
  unitCode?: string; // C62 = stuk
  unitPrice: string | number; // in prijsmodus van het document
  vatRate: string | number;
  discountType?: "pct" | "amount" | null;
  discountValue?: string | number | null;
  sellerItemId?: string | null;
}

export interface UblDoc {
  kind: "invoice" | "credit_note";
  typeCode?: string; // 380 factuur, 386 voorschotfactuur, 381 creditnota
  number: string;
  issueDate: string; // YYYY-MM-DD
  dueDate?: string | null;
  deliveryDate?: string | null;
  buyerReference?: string | null;
  orderReference?: string | null;
  billingReference?: { number: string; issueDate?: string | null } | null; // gecrediteerde factuur
  note?: string | null;
  currency?: string;
  supplier: UblParty;
  customer: UblParty;
  priceMode: "excl" | "incl";
  category: VatCategory;
  forceZero?: boolean;
  exemptionReason?: string | null;
  lines: UblLine[];
  docDiscountType?: "pct" | "amount" | null;
  docDiscountValue?: string | number | null;
  shipping?: string | number | null;
  shippingVatRate?: string | number | "follow" | null;
  prepaid?: string | number | null;
  payment?: { iban?: string | null; bic?: string | null; reference?: string | null; accountName?: string | null; terms?: string | null };
  pdfBase64?: string | null; // optionele visuele weergave als bijlage
}

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const amt = (v: Decimal, cur: string, tag: string) => `<cbc:${tag} currencyID="${cur}">${v.toFixed(2)}</cbc:${tag}>`;

const VATEX: Partial<Record<VatCategory, string>> = { K: "VATEX-EU-IC", G: "VATEX-EU-G", AE: "VATEX-EU-AE", O: "VATEX-EU-O" };

/** Afleiden van Peppol-endpoint: BE → 0208 + ondernemingsnummer. Anders btw-schema per land. */
export function deriveEndpoint(p: UblParty): { scheme: string; id: string } | null {
  if (p.endpointId && p.endpointId.includes(":")) {
    const [scheme, ...rest] = p.endpointId.split(":");
    return { scheme, id: rest.join(":") };
  }
  const cc = p.country?.toUpperCase();
  if (cc === "BE") {
    const ent = (p.enterpriseNumber || p.vatNumber || "").replace(/[^0-9]/g, "");
    if (ent.length >= 9) return { scheme: "0208", id: ent.padStart(10, "0") };
  }
  const vatSchemes: Record<string, string> = { NL: "9944", DE: "9930", FR: "9957", LU: "9938", AT: "9914", IT: "0211", ES: "9920", IE: "9935", PT: "9946", SE: "9955", DK: "0184", FI: "0216", PL: "9945", GR: "9933", EL: "9933" };
  if (p.vatNumber && cc && vatSchemes[cc]) return { scheme: vatSchemes[cc], id: p.vatNumber.replace(/\s/g, "").toUpperCase() };
  return null;
}

function party(p: UblParty, role: "supplier" | "customer"): string {
  const ep = deriveEndpoint(p);
  const lines: string[] = ["<cac:Party>"];
  if (ep) lines.push(`<cbc:EndpointID schemeID="${esc(ep.scheme)}">${esc(ep.id)}</cbc:EndpointID>`);
  lines.push(`<cac:PartyName><cbc:Name>${esc(p.name)}</cbc:Name></cac:PartyName>`);
  lines.push("<cac:PostalAddress>");
  if (p.street) lines.push(`<cbc:StreetName>${esc(p.street)}</cbc:StreetName>`);
  if (p.city) lines.push(`<cbc:CityName>${esc(p.city)}</cbc:CityName>`);
  if (p.postalCode) lines.push(`<cbc:PostalZone>${esc(p.postalCode)}</cbc:PostalZone>`);
  lines.push(`<cac:Country><cbc:IdentificationCode>${esc(p.country.toUpperCase() === "EL" ? "GR" : p.country.toUpperCase())}</cbc:IdentificationCode></cac:Country>`);
  lines.push("</cac:PostalAddress>");
  if (p.vatNumber) lines.push(`<cac:PartyTaxScheme><cbc:CompanyID>${esc(p.vatNumber.replace(/\s|\./g, "").toUpperCase())}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`);
  lines.push("<cac:PartyLegalEntity>");
  lines.push(`<cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName>`);
  if (p.enterpriseNumber && p.country.toUpperCase() === "BE") lines.push(`<cbc:CompanyID schemeID="0208">${esc(p.enterpriseNumber.replace(/[^0-9]/g, "").padStart(10, "0"))}</cbc:CompanyID>`);
  lines.push("</cac:PartyLegalEntity>");
  if (p.email || p.phone || p.contactName) {
    lines.push("<cac:Contact>");
    if (p.contactName) lines.push(`<cbc:Name>${esc(p.contactName)}</cbc:Name>`);
    if (p.phone) lines.push(`<cbc:Telephone>${esc(p.phone)}</cbc:Telephone>`);
    if (p.email) lines.push(`<cbc:ElectronicMail>${esc(p.email)}</cbc:ElectronicMail>`);
    lines.push("</cac:Contact>");
  }
  lines.push("</cac:Party>");
  return role === "supplier" ? `<cac:AccountingSupplierParty>${lines.join("")}</cac:AccountingSupplierParty>` : `<cac:AccountingCustomerParty>${lines.join("")}</cac:AccountingCustomerParty>`;
}

function taxCategory(cat: VatCategory, rate: Decimal, tag = "TaxCategory", exemption?: string | null) {
  const pct = cat === "O" ? "" : `<cbc:Percent>${rate.toFixed(2)}</cbc:Percent>`;
  let ex = "";
  if (tag === "TaxCategory" && ["E", "AE", "K", "G", "O"].includes(cat)) {
    const code = VATEX[cat];
    ex = (code ? `<cbc:TaxExemptionReasonCode>${code}</cbc:TaxExemptionReasonCode>` : "") + (exemption ? `<cbc:TaxExemptionReason>${esc(exemption)}</cbc:TaxExemptionReason>` : "");
  }
  return `<cac:${tag}><cbc:ID>${cat}</cbc:ID>${pct}${ex}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:${tag}>`;
}

export function toDocInput(doc: UblDoc): DocInput {
  return {
    priceMode: doc.priceMode,
    category: doc.category,
    forceZero: doc.forceZero,
    lines: doc.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, vatRate: l.vatRate, discountType: l.discountType ?? null, discountValue: l.discountValue })),
    docDiscountType: doc.docDiscountType ?? null,
    docDiscountValue: doc.docDiscountValue,
    shipping: doc.shipping,
    shippingVatRate: doc.shippingVatRate ?? "follow",
    prepaid: doc.prepaid,
  };
}

export function buildUbl(doc: UblDoc): string {
  const cur = doc.currency || "EUR";
  const t = computeTotals(toDocInput(doc));
  const isCredit = doc.kind === "credit_note";
  const root = isCredit ? "CreditNote" : "Invoice";
  const lineTag = isCredit ? "CreditNoteLine" : "InvoiceLine";
  const qtyTag = isCredit ? "CreditedQuantity" : "InvoicedQuantity";
  const catFor = (rate: Decimal): VatCategory => (doc.category === "S" && rate.isZero() ? "Z" : doc.category);
  const x: string[] = [];
  x.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  x.push(
    `<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`,
  );
  x.push(`<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>`);
  x.push(`<cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>`);
  x.push(`<cbc:ID>${esc(doc.number)}</cbc:ID>`);
  x.push(`<cbc:IssueDate>${doc.issueDate}</cbc:IssueDate>`);
  if (!isCredit && doc.dueDate) x.push(`<cbc:DueDate>${doc.dueDate}</cbc:DueDate>`);
  x.push(isCredit ? `<cbc:CreditNoteTypeCode>${doc.typeCode || "381"}</cbc:CreditNoteTypeCode>` : `<cbc:InvoiceTypeCode>${doc.typeCode || "380"}</cbc:InvoiceTypeCode>`);
  if (doc.note) x.push(`<cbc:Note>${esc(doc.note)}</cbc:Note>`);
  x.push(`<cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>`);
  x.push(`<cbc:BuyerReference>${esc(doc.buyerReference || doc.orderReference || doc.number)}</cbc:BuyerReference>`);
  if (doc.orderReference) x.push(`<cac:OrderReference><cbc:ID>${esc(doc.orderReference)}</cbc:ID></cac:OrderReference>`);
  if (doc.billingReference)
    x.push(
      `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(doc.billingReference.number)}</cbc:ID>${doc.billingReference.issueDate ? `<cbc:IssueDate>${doc.billingReference.issueDate}</cbc:IssueDate>` : ""}</cac:InvoiceDocumentReference></cac:BillingReference>`,
    );
  if (doc.pdfBase64)
    x.push(
      `<cac:AdditionalDocumentReference><cbc:ID>${esc(doc.number)}</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf" filename="${esc(doc.number)}.pdf">${doc.pdfBase64}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`,
    );
  x.push(party(doc.supplier, "supplier"));
  x.push(party(doc.customer, "customer"));
  if (doc.deliveryDate) x.push(`<cac:Delivery><cbc:ActualDeliveryDate>${doc.deliveryDate}</cbc:ActualDeliveryDate></cac:Delivery>`);
  if (doc.payment?.iban && !isCredit) {
    x.push(`<cac:PaymentMeans><cbc:PaymentMeansCode name="Credit transfer">30</cbc:PaymentMeansCode>`);
    if (doc.payment.reference) x.push(`<cbc:PaymentID>${esc(doc.payment.reference)}</cbc:PaymentID>`);
    x.push(`<cac:PayeeFinancialAccount><cbc:ID>${esc(doc.payment.iban.replace(/\s/g, ""))}</cbc:ID>`);
    if (doc.payment.accountName) x.push(`<cbc:Name>${esc(doc.payment.accountName)}</cbc:Name>`);
    if (doc.payment.bic) x.push(`<cac:FinancialInstitutionBranch><cbc:ID>${esc(doc.payment.bic)}</cbc:ID></cac:FinancialInstitutionBranch>`);
    x.push(`</cac:PayeeFinancialAccount></cac:PaymentMeans>`);
  }
  if (doc.payment?.terms) x.push(`<cac:PaymentTerms><cbc:Note>${esc(doc.payment.terms)}</cbc:Note></cac:PaymentTerms>`);

  // documentkortingen/-toeslagen per tarief (excl. btw)
  for (const b of t.breakdown) {
    if (!b.allowance.isZero())
      x.push(`<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Korting</cbc:AllowanceChargeReason>${amt(b.allowance, cur, "Amount")}${taxCategory(catFor(b.rate), b.rate)}</cac:AllowanceCharge>`);
    if (!b.charge.isZero())
      x.push(`<cac:AllowanceCharge><cbc:ChargeIndicator>true</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Verzendkosten</cbc:AllowanceChargeReason>${amt(b.charge, cur, "Amount")}${taxCategory(catFor(b.rate), b.rate)}</cac:AllowanceCharge>`);
  }

  x.push(`<cac:TaxTotal>${amt(t.vatTotal, cur, "TaxAmount")}`);
  for (const b of t.breakdown) {
    x.push(`<cac:TaxSubtotal>${amt(b.taxable, cur, "TaxableAmount")}${amt(b.vat, cur, "TaxAmount")}${taxCategory(catFor(b.rate), b.rate, "TaxCategory", doc.exemptionReason)}</cac:TaxSubtotal>`);
  }
  x.push(`</cac:TaxTotal>`);

  x.push(`<cac:LegalMonetaryTotal>`);
  x.push(amt(t.linesNetTotal, cur, "LineExtensionAmount"));
  x.push(amt(t.taxExclusive, cur, "TaxExclusiveAmount"));
  x.push(amt(t.taxInclusive, cur, "TaxInclusiveAmount"));
  if (!t.docDiscount.isZero()) x.push(amt(t.docDiscount, cur, "AllowanceTotalAmount"));
  if (!t.shippingNet.isZero()) x.push(amt(t.shippingNet, cur, "ChargeTotalAmount"));
  if (!t.prepaid.isZero()) x.push(amt(t.prepaid, cur, "PrepaidAmount"));
  if (!t.rounding.isZero()) x.push(amt(t.rounding, cur, "PayableRoundingAmount"));
  x.push(amt(t.payable, cur, "PayableAmount"));
  x.push(`</cac:LegalMonetaryTotal>`);

  doc.lines.forEach((l, i) => {
    const lr = t.lines[i];
    const qty = D(l.quantity);
    x.push(`<cac:${lineTag}><cbc:ID>${esc(l.id)}</cbc:ID>`);
    x.push(`<cbc:${qtyTag} unitCode="${esc(l.unitCode || "C62")}">${qty.toString()}</cbc:${qtyTag}>`);
    x.push(amt(lr.net, cur, "LineExtensionAmount"));
    let price: Decimal;
    if (doc.priceMode === "excl") {
      price = D(l.unitPrice);
      if (!lr.discount.isZero())
        x.push(`<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Korting</cbc:AllowanceChargeReason>${amt(lr.discount, cur, "Amount")}</cac:AllowanceCharge>`);
    } else {
      // incl. btw: nettoprijs per eenheid afgeleid van het afgeronde lijnbedrag
      price = qty.isZero() ? new Decimal(0) : lr.net.div(qty).toDecimalPlaces(6);
    }
    x.push(`<cac:Item>${l.description ? `<cbc:Description>${esc(l.description)}</cbc:Description>` : ""}<cbc:Name>${esc(l.name.slice(0, 200))}</cbc:Name>`);
    if (l.sellerItemId) x.push(`<cac:SellersItemIdentification><cbc:ID>${esc(l.sellerItemId)}</cbc:ID></cac:SellersItemIdentification>`);
    x.push(taxCategory(catFor(lr.vatRate), lr.vatRate, "ClassifiedTaxCategory"));
    x.push(`</cac:Item><cac:Price>${`<cbc:PriceAmount currencyID="${cur}">${price.abs().toString()}</cbc:PriceAmount>`}</cac:Price></cac:${lineTag}>`);
  });
  x.push(`</${root}>`);
  return x.join("\n");
}

export interface ValidationIssue { level: "error" | "warning"; rule: string; message: string }

/** Basisvalidatie op de belangrijkste EN 16931/Peppol-regels. De access point voert de volledige Schematron-validatie uit. */
export function validateDoc(doc: UblDoc): ValidationIssue[] {
  const v: ValidationIssue[] = [];
  const err = (rule: string, message: string) => v.push({ level: "error", rule, message });
  const warn = (rule: string, message: string) => v.push({ level: "warning", rule, message });
  if (!doc.number) err("BR-02", "Factuurnummer ontbreekt.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(doc.issueDate)) err("BR-03", "Factuurdatum ontbreekt of is ongeldig.");
  if (!doc.supplier.name) err("BR-06", "Naam verkoper ontbreekt.");
  if (!doc.customer.name) err("BR-07", "Naam koper ontbreekt.");
  if (!doc.supplier.country) err("BR-09", "Land verkoper ontbreekt.");
  if (!doc.customer.country) err("BR-11", "Land koper ontbreekt.");
  if (!doc.lines.length) err("BR-16", "Minstens één factuurlijn vereist.");
  doc.lines.forEach((l, i) => {
    if (!l.name) err("BR-25", `Lijn ${i + 1}: artikelnaam ontbreekt.`);
    if (D(l.unitPrice).lt(0)) err("BR-27", `Lijn ${i + 1}: prijs mag niet negatief zijn.`);
  });
  if (!deriveEndpoint(doc.supplier)) err("PEPPOL-R020", "Peppol-adres van de verkoper ontbreekt (ondernemingsnummer).");
  if (!deriveEndpoint(doc.customer)) err("PEPPOL-R010", "Peppol-adres van de klant ontbreekt (ondernemingsnummer of Peppol-ID).");
  if (["S", "K", "AE", "G"].includes(doc.category) && !doc.supplier.vatNumber) err("BR-S-02", "Btw-nummer van de verkoper is verplicht.");
  if (["K", "AE"].includes(doc.category) && !doc.customer.vatNumber) err("BR-IC-02", "Btw-nummer van de koper is verplicht bij IC-levering of verlegging.");
  if (["E", "AE", "K", "G", "O"].includes(doc.category) && !doc.exemptionReason) err("BR-E-10", "Reden van vrijstelling ontbreekt.");
  if (doc.kind === "credit_note" && !doc.billingReference) warn("BR-55", "Verwijs bij voorkeur naar de oorspronkelijke factuur.");
  if (!doc.dueDate && doc.kind === "invoice" && !doc.payment?.terms) err("BR-CO-25", "Vervaldatum of betalingsvoorwaarden zijn verplicht als er een bedrag te betalen is.");
  const t = computeTotals(toDocInput(doc));
  for (const b of t.breakdown) {
    const expected = r2(b.taxable.mul(b.rate).div(100));
    if (!expected.eq(b.vat)) err("BR-CO-17", `Btw-bedrag voor ${b.rate}% wijkt af.`);
  }
  if (!t.taxExclusive.plus(t.vatTotal).eq(t.taxInclusive)) err("BR-CO-15", "Totaal incl. btw klopt niet.");
  return v;
}

// ---------------------------------------------------------------- import

export interface ImportedInvoice {
  kind: "invoice" | "credit_note";
  number: string;
  issueDate: string | null;
  dueDate: string | null;
  currency: string;
  supplierName: string;
  supplierVat: string | null;
  supplierEndpoint: string | null;
  customerName: string | null;
  totalExcl: string;
  totalVat: string;
  totalIncl: string;
  payable: string;
  paymentReference: string | null;
  iban: string | null;
  lines: { name: string; quantity: string; net: string; vatRate: string }[];
  vat: { rate: string; taxable: string; vat: string; category: string }[];
}

export function parseUbl(xml: string): ImportedInvoice {
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, attributeNamePrefix: "@", textNodeName: "#text", parseTagValue: false });
  const obj = parser.parse(xml);
  const rootKey = obj.Invoice ? "Invoice" : obj.CreditNote ? "CreditNote" : null;
  if (!rootKey) throw new Error("Geen UBL Invoice of CreditNote gevonden.");
  const r = obj[rootKey];
  const txt = (n: unknown): string | null => (n == null ? null : typeof n === "object" ? ((n as Record<string, unknown>)["#text"] as string) ?? null : String(n));
  const arr = <T,>(n: T | T[] | undefined): T[] => (n == null ? [] : Array.isArray(n) ? n : [n]);
  const sup = r.AccountingSupplierParty?.Party ?? {};
  const cus = r.AccountingCustomerParty?.Party ?? {};
  const mt = r.LegalMonetaryTotal ?? {};
  const tax = arr(r.TaxTotal)[0] ?? {};
  const lines = arr(r.InvoiceLine ?? r.CreditNoteLine).map((l: Record<string, any>) => ({
    name: txt(l.Item?.Name) ?? "",
    quantity: txt(l.InvoicedQuantity ?? l.CreditedQuantity) ?? "1",
    net: txt(l.LineExtensionAmount) ?? "0",
    vatRate: txt(l.Item?.ClassifiedTaxCategory?.Percent) ?? "0",
  }));
  const ep = sup.EndpointID ? `${sup.EndpointID["@schemeID"] ?? ""}:${txt(sup.EndpointID)}` : null;
  const pm = arr(r.PaymentMeans)[0] ?? {};
  return {
    kind: rootKey === "Invoice" ? "invoice" : "credit_note",
    number: txt(r.ID) ?? "",
    issueDate: txt(r.IssueDate),
    dueDate: txt(r.DueDate) ?? txt(arr(r.PaymentMeans)[0]?.PaymentDueDate),
    currency: txt(r.DocumentCurrencyCode) ?? "EUR",
    supplierName: txt(sup.PartyLegalEntity?.RegistrationName) ?? txt(sup.PartyName?.Name) ?? "",
    supplierVat: txt(arr(sup.PartyTaxScheme)[0]?.CompanyID),
    supplierEndpoint: ep,
    customerName: txt(cus.PartyLegalEntity?.RegistrationName) ?? txt(cus.PartyName?.Name),
    totalExcl: txt(mt.TaxExclusiveAmount) ?? "0",
    totalVat: txt(tax.TaxAmount) ?? "0",
    totalIncl: txt(mt.TaxInclusiveAmount) ?? "0",
    payable: txt(mt.PayableAmount) ?? "0",
    paymentReference: txt(pm.PaymentID),
    iban: txt(pm.PayeeFinancialAccount?.ID),
    lines,
    vat: arr(tax.TaxSubtotal).map((s: Record<string, any>) => ({
      rate: txt(s.TaxCategory?.Percent) ?? "0",
      taxable: txt(s.TaxableAmount) ?? "0",
      vat: txt(s.TaxAmount) ?? "0",
      category: txt(s.TaxCategory?.ID) ?? "S",
    })),
  };
}
