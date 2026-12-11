/* eslint-disable @typescript-eslint/no-explicit-any, jsx-a11y/alt-text */
import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { DocTotals } from "../core/vat";
import { docLabels, type DocLang } from "../i18n";
import { formatIBAN } from "../core/payment-codes";
import { companyId } from "../core/company-id";

const idLabel = (country: string | null | undefined, fallback: string) => (!country || country === "BE" ? fallback : companyId(country).short);
const differs = (a?: string | null, b?: string | null) => !!a && a.replace(/\D/g, "") !== (b || "").replace(/\D/g, "");

export interface PdfProps {
  kind: "quote" | "invoice" | "deposit" | "final" | "proforma" | "credit_note" | "delivery_note" | "reminder";
  template: "modern" | "classic" | "minimal";
  lang: DocLang;
  doc: any;
  lines: any[];
  seller: any;
  customer: any;
  totals: DocTotals;
  logoUrl?: string | null;
  qrDataUrl?: string | null;
  brand: string;
  accent: string;
  creditedNumber?: string | null;
  reminderText?: string | null;
}

const fmt = (v: any, lang: DocLang) =>
  new Intl.NumberFormat(lang === "en" ? "en-IE" : lang === "fr" ? "fr-BE" : "nl-BE", { style: "currency", currency: "EUR" }).format(Number(v ?? 0));
const fdate = (d: string | null | undefined, lang: DocLang) => (d ? new Date(d + "T00:00:00").toLocaleDateString(lang === "en" ? "en-GB" : lang === "fr" ? "fr-BE" : "nl-BE") : "—");
const num = (v: any) => String(Number(v ?? 0)).replace(".", ",");

export function DocumentPdf(p: PdfProps) {
  const L = docLabels[p.lang] ?? docLabels.nl;
  const s = makeStyles(p.template, p.brand, p.accent);
  const title = p.kind === "reminder" ? (p.lang === "fr" ? "Rappel de paiement" : p.lang === "en" ? "Payment reminder" : "Betalingsherinnering") : (L as any)[p.kind] ?? L.invoice;
  const showVat = !["E", "AE", "K", "G", "O"].includes(p.doc.vat_category) || p.totals.vatTotal.toNumber() !== 0;
  const isDelivery = p.kind === "delivery_note";
  const sel = p.seller ?? {};
  const cus = p.customer ?? {};
  return (
    <Document title={`${title} ${p.doc.number ?? ""}`} author={sel.name} language={p.lang}>
      <Page size="A4" style={s.page} wrap>
        {p.template === "modern" && <View style={s.band} fixed />}
        <View style={s.header}>
          <View style={{ maxWidth: 260 }}>
            {p.logoUrl ? <Image src={p.logoUrl} style={s.logo} /> : <Text style={s.sellerName}>{sel.name}</Text>}
            <Text style={s.small}>{[sel.street, [sel.postal_code, sel.city].filter(Boolean).join(" "), sel.country !== "BE" ? sel.country : null].filter(Boolean).join("\n")}</Text>
            {sel.vat_number ? <Text style={s.small}>{L.vatNumber} {sel.vat_number}</Text> : null}
            {sel.enterprise_number && sel.enterprise_number.replace(/\D/g, "") !== (sel.vat_number || "").replace(/\D/g, "") ? <Text style={s.small}>{idLabel(sel.country, L.enterprise)} {sel.enterprise_number}</Text> : null}
            <Text style={s.small}>{[sel.email, sel.phone, sel.website].filter(Boolean).join(" · ")}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.title}>{title}</Text>
            <Text style={s.docNumber}>{p.doc.number ?? (p.lang === "en" ? "DRAFT" : p.lang === "fr" ? "BROUILLON" : "CONCEPT")}</Text>
          </View>
        </View>

        <View style={s.metaRow}>
          <View style={s.customerBox}>
            <Text style={s.label}>{L.customer}</Text>
            <Text style={s.bold}>{cus.name}</Text>
            {cus.contact ? <Text>{cus.contact}</Text> : null}
            <Text>{[cus.street, [cus.postal_code, cus.city].filter(Boolean).join(" "), cus.country && cus.country !== sel.country ? cus.country : null].filter(Boolean).join("\n")}</Text>
            {cus.vat_number ? <Text>{L.vatNumber} {cus.vat_number}</Text> : null}
            {differs(cus.enterprise_number, cus.vat_number) ? <Text>{idLabel(cus.country, L.enterprise)} {cus.enterprise_number}</Text> : null}
            {cus.shipping?.street ? <Text style={[s.small, { marginTop: 4 }]}>{`${L.delivery}: ${[cus.shipping.street, cus.shipping.postal_code, cus.shipping.city].filter(Boolean).join(", ")}`}</Text> : null}
          </View>
          <View style={s.metaBox}>
            <Meta s={s} k={L.date} v={fdate(p.doc.issue_date, p.lang)} />
            {p.kind === "quote" ? <Meta s={s} k={L.validUntil} v={fdate(p.doc.valid_until, p.lang)} /> : null}
            {p.doc.due_date && !isDelivery && p.kind !== "quote" && p.kind !== "credit_note" ? <Meta s={s} k={L.due} v={fdate(p.doc.due_date, p.lang)} /> : null}
            {p.doc.delivery_date ? <Meta s={s} k={L.delivery} v={fdate(p.doc.delivery_date, p.lang)} /> : null}
            {cus.customer_number ? <Meta s={s} k="Klantnr." v={cus.customer_number} /> : null}
            {p.creditedNumber ? <Meta s={s} k={L.creditFor} v={p.creditedNumber} /> : null}
          </View>
        </View>

        {p.reminderText ? <Text style={{ marginBottom: 12 }}>{p.reminderText}</Text> : null}
        {p.doc.intro_text ? <Text style={{ marginBottom: 12 }}>{p.doc.intro_text}</Text> : null}

        <View style={s.tableHead} fixed>
          <Text style={[s.th, { flex: 5 }]}>{L.description}</Text>
          <Text style={[s.th, s.right, { flex: 1 }]}>{L.qty}</Text>
          {!isDelivery && <Text style={[s.th, s.right, { flex: 1.6 }]}>{L.unitPrice}{p.doc.price_mode === "incl" ? " (incl.)" : ""}</Text>}
          {!isDelivery && <Text style={[s.th, s.right, { flex: 1.2 }]}>{L.discount}</Text>}
          {!isDelivery && showVat && <Text style={[s.th, s.right, { flex: 0.9 }]}>{L.vat}</Text>}
          {!isDelivery && <Text style={[s.th, s.right, { flex: 1.7 }]}>{L.total}</Text>}
        </View>
        {p.lines.map((l, i) => (
          <View key={i} style={s.row} wrap={false}>
            <View style={{ flex: 5, paddingRight: 6 }}>
              <Text style={s.bold}>{l.name}</Text>
              {l.description ? <Text style={s.small}>{l.description}</Text> : null}
            </View>
            <Text style={[s.td, s.right, { flex: 1 }]}>{num(l.quantity)}</Text>
            {!isDelivery && <Text style={[s.td, s.right, { flex: 1.6 }]}>{fmt(l.unit_price, p.lang)}</Text>}
            {!isDelivery && <Text style={[s.td, s.right, { flex: 1.2 }]}>{l.discount_value ? (l.discount_type === "pct" ? `${num(l.discount_value)}%` : fmt(l.discount_value, p.lang)) : ""}</Text>}
            {!isDelivery && showVat && <Text style={[s.td, s.right, { flex: 0.9 }]}>{num(p.totals.lines[i]?.vatRate.toNumber())}%</Text>}
            {!isDelivery && <Text style={[s.td, s.right, { flex: 1.7 }]}>{fmt(p.totals.lines[i]?.lineTotalInModeAfterDiscount.toNumber(), p.lang)}</Text>}
          </View>
        ))}

        {!isDelivery && (
          <View style={s.totalsWrap} wrap={false}>
            <View style={{ flex: 1, paddingRight: 16 }}>
              {showVat && p.totals.breakdown.length > 0 && (
                <View>
                  <View style={[s.vatRow, { borderBottomWidth: 1, borderColor: "#d0d5dd" }]}>
                    <Text style={[s.small, { flex: 1 }]}>{L.rate}</Text><Text style={[s.small, s.right, { flex: 1.5 }]}>{L.base}</Text><Text style={[s.small, s.right, { flex: 1.5 }]}>{L.vatAmount}</Text>
                  </View>
                  {p.totals.breakdown.map((b, i) => (
                    <View key={i} style={s.vatRow}>
                      <Text style={[s.small, { flex: 1 }]}>{num(b.rate.toNumber())}%</Text>
                      <Text style={[s.small, s.right, { flex: 1.5 }]}>{fmt(b.taxable.toNumber(), p.lang)}</Text>
                      <Text style={[s.small, s.right, { flex: 1.5 }]}>{fmt(b.vat.toNumber(), p.lang)}</Text>
                    </View>
                  ))}
                </View>
              )}
              {p.doc.legal_mention ? <Text style={[s.legal]}>{p.doc.legal_mention}</Text> : null}
            </View>
            <View style={{ width: 220 }}>
              {!p.totals.docDiscount.isZero() && <TotRow s={s} k={L.docDiscount} v={"- " + fmt(p.totals.docDiscount.toNumber(), p.lang)} />}
              {!p.totals.shippingNet.isZero() && <TotRow s={s} k={L.shipping} v={fmt(p.totals.shippingNet.toNumber(), p.lang)} />}
              <TotRow s={s} k={L.subtotal} v={fmt(p.totals.taxExclusive.toNumber(), p.lang)} />
              {showVat && <TotRow s={s} k={L.vatAmount} v={fmt(p.totals.vatTotal.toNumber(), p.lang)} />}
              {!p.totals.rounding.isZero() && <TotRow s={s} k={L.rounding} v={fmt(p.totals.rounding.toNumber(), p.lang)} />}
              <TotRow s={s} k={L.totalIncl} v={fmt(p.totals.taxInclusive.plus(p.totals.rounding).toNumber(), p.lang)} strong />
              {!p.totals.prepaid.isZero() && <TotRow s={s} k={L.prepaid} v={"- " + fmt(p.totals.prepaid.toNumber(), p.lang)} />}
              {p.doc.amount_paid && Number(p.doc.amount_paid) > 0 && p.kind === "reminder" ? <TotRow s={s} k="Reeds betaald" v={"- " + fmt(p.doc.amount_paid, p.lang)} /> : null}
              {p.kind !== "quote" && p.kind !== "credit_note" && (
                <View style={s.payable}><Text style={s.payableText}>{L.payable}</Text><Text style={s.payableText}>{fmt(p.kind === "reminder" ? Number(p.totals.payable) - Number(p.doc.amount_paid ?? 0) : p.totals.payable.toNumber(), p.lang)}</Text></View>
              )}
              {p.kind === "quote" && Number(p.doc.deposit_pct) > 0 && <TotRow s={s} k={`${L.deposit_req} ${num(p.doc.deposit_pct)}%`} v={fmt((p.totals.taxInclusive.toNumber() * Number(p.doc.deposit_pct)) / 100, p.lang)} />}
            </View>
          </View>
        )}

        {p.kind !== "quote" && p.kind !== "credit_note" && !isDelivery && sel.iban && (
          <View style={s.payBox} wrap={false}>
            <View style={{ flex: 1 }}>
              <Text style={s.bold}>{L.payTo}</Text>
              <Text>IBAN {formatIBAN(sel.iban)}{sel.bic ? `  ·  BIC ${sel.bic}` : ""}</Text>
              <Text>{sel.name}</Text>
              {p.doc.structured_reference ? <Text style={{ marginTop: 4 }}>{L.reference}: <Text style={s.bold}>{p.doc.structured_reference}</Text></Text> : <Text style={{ marginTop: 4 }}>{L.reference}: {p.doc.number}</Text>}
            </View>
            {p.qrDataUrl ? <View style={{ alignItems: "center" }}><Image src={p.qrDataUrl} style={{ width: 78, height: 78 }} /><Text style={s.small}>{L.scan}</Text></View> : null}
          </View>
        )}
        {p.kind === "proforma" && <Text style={[s.legal, { marginTop: 10 }]}>{L.notInvoice}</Text>}
        {p.doc.notes ? <Text style={{ marginTop: 12 }}>{p.doc.notes}</Text> : null}
        {p.doc.terms ? <View style={{ marginTop: 14 }} wrap><Text style={s.label}>{p.lang === "fr" ? "Conditions" : p.lang === "en" ? "Terms" : "Voorwaarden"}</Text><Text style={s.small}>{p.doc.terms}</Text></View> : null}

        <View style={s.footer} fixed>
          <Text>{[sel.name, sel.vat_number, sel.iban ? formatIBAN(sel.iban) : null].filter(Boolean).join("  ·  ")}</Text>
          <Text render={({ pageNumber, totalPages }) => `${L.page} ${pageNumber}/${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

function Meta({ s, k, v }: { s: any; k: string; v: string }) {
  return <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}><Text style={s.small}>{k}</Text><Text style={[s.small, s.bold, { marginLeft: 12 }]}>{v}</Text></View>;
}
function TotRow({ s, k, v, strong }: { s: any; k: string; v: string; strong?: boolean }) {
  return <View style={[{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 }, strong ? { borderTopWidth: 1, borderColor: "#d0d5dd", marginTop: 3, paddingTop: 5 } : {}]}><Text style={strong ? s.bold : undefined}>{k}</Text><Text style={strong ? s.bold : undefined}>{v}</Text></View>;
}

function makeStyles(t: PdfProps["template"], brand: string, accent: string) {
  const dark = "#0f172a";
  return StyleSheet.create({
    page: { paddingTop: t === "modern" ? 46 : 40, paddingBottom: 56, paddingHorizontal: 40, fontSize: 9.2, fontFamily: t === "classic" ? "Times-Roman" : "Helvetica", color: dark, lineHeight: 1.35 },
    band: { position: "absolute", top: 0, left: 0, right: 0, height: 8, backgroundColor: brand },
    header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 22 },
    logo: { maxWidth: 150, maxHeight: 60, objectFit: "contain", marginBottom: 6 },
    sellerName: { fontSize: 15, lineHeight: 1.2, fontFamily: t === "classic" ? "Times-Bold" : "Helvetica-Bold", marginBottom: 4, color: t === "minimal" ? dark : brand },
    title: { fontSize: t === "minimal" ? 16 : 22, lineHeight: 1.2, fontFamily: t === "classic" ? "Times-Bold" : "Helvetica-Bold", color: t === "minimal" ? dark : brand, textTransform: t === "classic" ? "none" : "uppercase", letterSpacing: t === "modern" ? 1 : 0 },
    docNumber: { fontSize: 11, lineHeight: 1.2, marginTop: 4, color: "#475467" },
    small: { fontSize: 8, color: "#475467" },
    label: { fontSize: 7.5, textTransform: "uppercase", color: t === "minimal" ? "#667085" : accent, marginBottom: 3, fontFamily: "Helvetica-Bold", letterSpacing: 0.6 },
    bold: { fontFamily: t === "classic" ? "Times-Bold" : "Helvetica-Bold" },
    metaRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 18 },
    customerBox: { width: 250, padding: t === "minimal" ? 0 : 10, backgroundColor: t === "modern" ? "#f2f4f7" : "transparent", borderWidth: t === "classic" ? 1 : 0, borderColor: "#d0d5dd", borderRadius: 4 },
    metaBox: { width: 200 },
    tableHead: { flexDirection: "row", borderBottomWidth: 1.2, borderColor: t === "minimal" ? dark : brand, paddingBottom: 4, marginBottom: 2 },
    th: { fontSize: 7.8, fontFamily: "Helvetica-Bold", textTransform: "uppercase", color: "#475467" },
    right: { textAlign: "right" },
    row: { flexDirection: "row", paddingVertical: 5, borderBottomWidth: 0.5, borderColor: "#eaecf0" },
    td: {},
    totalsWrap: { flexDirection: "row", marginTop: 12 },
    vatRow: { flexDirection: "row", paddingVertical: 2 },
    legal: { marginTop: 8, fontSize: 8.5, fontFamily: "Helvetica-Bold", color: dark },
    payable: { flexDirection: "row", justifyContent: "space-between", marginTop: 6, padding: 7, backgroundColor: t === "minimal" ? "#f2f4f7" : brand, borderRadius: 3 },
    payableText: { fontFamily: "Helvetica-Bold", fontSize: 11, color: t === "minimal" ? dark : "#ffffff" },
    payBox: { flexDirection: "row", marginTop: 18, padding: 10, borderWidth: 1, borderColor: "#d0d5dd", borderRadius: 4, alignItems: "center", gap: 12 },
    footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: "#98a2b3", borderTopWidth: 0.5, borderColor: "#eaecf0", paddingTop: 6 },
  });
}
