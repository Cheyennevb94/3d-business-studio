"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { FileSpreadsheet, FileArchive, FileText, Download } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { db } from "@/lib/db/client";
import { Button, Card, Field, Input, Notice, PageHeader, toast } from "@/components/ui";
import { DOC_TYPES, EXPENSE_CATEGORIES, INVOICE_STATUS, PAYMENT_METHODS, customerName } from "@/lib/types";
import { periodFor, toCsv, vatReturn, inPeriod } from "@/lib/reports";
import { downloadBlob } from "@/lib/pdf/render";

const n = (v: any) => (v == null ? "" : Number(v));

export default function ExportPage() {
  const { org } = useApp();
  const q = periodFor("quarter", new Date(), -1);
  const [from, setFrom] = useState(q.from);
  const [to, setTo] = useState(q.to);
  const [busy, setBusy] = useState<string | null>(null);
  const sb = db();
  const tag = `${from}_${to}`;

  const load = async () => {
    const [inv, lines, exp, pay] = await Promise.all([
      sb.from("invoices").select("*").eq("org_id", org!.id).gte("issue_date", from).lte("issue_date", to).neq("status", "draft").order("issue_date"),
      sb.from("invoice_lines").select("*").eq("org_id", org!.id),
      sb.from("expenses").select("*").eq("org_id", org!.id).gte("date", from).lte("date", to).order("date"),
      sb.from("payments").select("*").eq("org_id", org!.id).gte("date", from).lte("date", to).order("date"),
    ]);
    const err = inv.error ?? lines.error ?? exp.error ?? pay.error;
    if (err) throw new Error(err.message);
    const byId = new Map((inv.data ?? []).map((i: any) => [i.id, i]));
    const { data: allInv } = await sb.from("invoices").select("id,number").eq("org_id", org!.id);
    const numById = new Map((allInv ?? []).map((i: any) => [i.id, i.number]));
    return {
      inv: inv.data ?? [],
      lines: (lines.data ?? []).filter((l: any) => byId.has(l.invoice_id)).map((l: any) => ({ ...l, invoices: byId.get(l.invoice_id) })),
      exp: exp.data ?? [],
      pay: (pay.data ?? []).map((p: any) => ({ ...p, invoices: { number: numById.get(p.invoice_id) ?? null } })),
    };
  };
  const sheets = (d: Awaited<ReturnType<typeof load>>) => ({
    Verkoopfacturen: [["Type", "Nummer", "Datum", "Vervaldatum", "Klant", "Btw-nr. klant", "Land", "Excl. btw", "Btw", "Incl. btw", "Te betalen", "Betaald", "Status", "Bron", "Door Etsy geïnde btw", "Gestructureerde mededeling"],
      ...d.inv.map((i: any) => [DOC_TYPES[i.doc_type], i.number, i.issue_date, i.due_date, customerName(i.customer_snapshot), i.customer_snapshot?.vat_number ?? "", i.customer_snapshot?.country ?? "", n(i.total_excl) as number * (i.doc_type === "credit_note" ? -1 : 1), n(i.total_vat) as number * (i.doc_type === "credit_note" ? -1 : 1), n(i.total_incl) as number * (i.doc_type === "credit_note" ? -1 : 1), n(i.payable), n(i.amount_paid), INVOICE_STATUS[i.status]?.label, i.source, n(i.marketplace_vat), i.structured_reference ?? ""])],
    Factuurlijnen: [["Factuur", "Omschrijving", "Aantal", "Eenheidsprijs", "Btw %", "Netto"], ...d.lines.map((l: any) => [l.invoices?.number, l.name, n(l.quantity), n(l.unit_price), n(l.vat_rate), n(l.net)])],
    Uitgaven: [["Datum", "Leverancier", "Btw-nr.", "Nummer", "Categorie", "Omschrijving", "Excl. btw", "Btw", "Incl. btw", "Btw %", "Betaalwijze", "Bon aanwezig"],
      ...d.exp.map((e: any) => [e.date, e.supplier_name, e.supplier_vat, e.invoice_number, EXPENSE_CATEGORIES[e.category], e.description, n(e.amount_excl), n(e.vat_amount), n(e.amount_incl), n(e.vat_rate), PAYMENT_METHODS[e.payment_method] ?? e.payment_method, e.receipt_path ? "ja" : "nee"])],
    Betalingen: [["Datum", "Factuur", "Bedrag", "Methode", "Referentie", "Bevestiging"], ...d.pay.map((p: any) => [p.date, p.invoices?.number, n(p.amount), PAYMENT_METHODS[p.method], p.reference, p.confirmed_by === "provider" ? `provider (${p.provider})` : "handmatig"])],
    Btw: (() => { const r = vatReturn(d.inv, d.exp); return [["Rooster", "Omschrijving", "Bedrag"], ...r.grids.map((g) => [g.code, g.label, g.amount.toNumber()]), [], ["Saldo", "", r.balance.toNumber()], ...(r.oss.length ? [[], ["OSS-land", "Grondslag", "Btw"], ...r.oss.map((o) => [o.country, o.taxable.toNumber(), o.vat.toNumber()])] : [])]; })(),
  });

  const run = (key: string, fn: () => Promise<void>) => async () => { setBusy(key); try { await fn(); } catch (e) { toast.error((e as Error).message); } setBusy(null); };

  const csv = run("csv", async () => {
    const d = await load(); const JSZip = (await import("jszip")).default; const zip = new JSZip();
    for (const [name, rows] of Object.entries(sheets(d))) zip.file(`${name}.csv`, toCsv((rows as any[][]).map((r) => r.map((c) => typeof c === "number" ? String(c).replace(".", ",") : c))));
    zip.file("LEESMIJ.txt", DISCLAIMER);
    downloadBlob(await zip.generateAsync({ type: "blob" }), `export-csv-${tag}.zip`);
  });
  const excel = run("xlsx", async () => {
    const d = await load(); const ExcelJS = (await import("exceljs")).default; const wb = new ExcelJS.Workbook();
    wb.creator = "3D Business Studio";
    for (const [name, rows] of Object.entries(sheets(d))) {
      const ws = wb.addWorksheet(name); (rows as any[][]).forEach((r) => ws.addRow(r));
      ws.getRow(1).font = { bold: true }; ws.columns.forEach((c) => { c.width = 18; });
      ws.eachRow((row) => row.eachCell((cell) => { if (typeof cell.value === "number") cell.numFmt = "#,##0.00"; }));
    }
    const info = wb.addWorksheet("Info"); info.addRow([org!.name]); info.addRow([`Periode ${from} t.e.m. ${to}`]); info.addRow([DISCLAIMER]);
    downloadBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `export-${tag}.xlsx`);
  });
  const archive = (kind: "pdf" | "ubl" | "bon") => run(kind, async () => {
    const d = await load(); const JSZip = (await import("jszip")).default; const zip = new JSZip();
    const items = kind === "bon" ? d.exp.filter((e: any) => e.receipt_path).map((e: any) => ({ path: e.receipt_path, name: `${e.date}_${(e.supplier_name ?? "uitgave").replace(/\W+/g, "-")}_${e.id.slice(0, 6)}${e.receipt_path.match(/\.\w+$/)?.[0] ?? ""}` }))
      : d.inv.filter((i: any) => i[kind === "pdf" ? "pdf_path" : "ubl_path"]).map((i: any) => ({ path: i[kind === "pdf" ? "pdf_path" : "ubl_path"], name: `${DOC_TYPES[i.doc_type]}_${i.number}.${kind === "pdf" ? "pdf" : "xml"}`.replace(/[^\w.\-]+/g, "_") }));
    if (!items.length) throw new Error("Geen gearchiveerde bestanden in deze periode.");
    for (const it of items) { const { data, error } = await sb.storage.from("org-files").download(it.path); if (error) throw new Error(error.message); zip.file(it.name, data); }
    downloadBlob(await zip.generateAsync({ type: "blob" }), `${kind === "bon" ? "bonnetjes" : kind}-${tag}.zip`);
    toast.ok(`${items.length} bestanden geëxporteerd.`);
  });

  return (
    <>
      <PageHeader title="Export voor je boekhouder" subtitle={org?.name} />
      <Card title="Periode">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Van"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Tot en met"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          {(["month", "quarter", "year"] as const).map((k) => [0, -1].map((o) => { const p = periodFor(k, new Date(), o); return <Button key={k + o} size="sm" variant="ghost" onClick={() => { setFrom(p.from); setTo(p.to); }}>{p.label}</Button>; }))}
        </div>
        <p className="mt-2 text-xs text-muted">{inPeriod(new Date().toISOString(), { from, to, label: "" }) ? "Let op: deze periode is nog niet afgesloten." : ""}</p>
      </Card>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <ExportCard icon={<FileSpreadsheet className="size-5" />} title="Excel-werkmap" text="Verkopen, factuurlijnen, uitgaven, betalingen en btw-roosters in één bestand." onClick={excel} busy={busy === "xlsx"} />
        <ExportCard icon={<FileText className="size-5" />} title="CSV-bestanden" text="Zelfde gegevens als losse CSV's (puntkomma, UTF-8), voor elk boekhoudpakket." onClick={csv} busy={busy === "csv"} />
        <ExportCard icon={<FileArchive className="size-5" />} title="Facturen (PDF)" text="Alle definitieve facturen en creditnota's zoals ze verstuurd zijn." onClick={archive("pdf")} busy={busy === "pdf"} />
        <ExportCard icon={<FileArchive className="size-5" />} title="E-facturen (UBL)" text="Peppol BIS 3.0 XML van elke definitieve factuur. Inleesbaar in de meeste boekhoudpakketten." onClick={archive("ubl")} busy={busy === "ubl"} />
        <ExportCard icon={<FileArchive className="size-5" />} title="Bonnetjes" text="Alle geüploade bonnetjes en aankoopfacturen van deze periode." onClick={archive("bon")} busy={busy === "bon"} />
      </div>
      <div className="mt-6"><Notice tone="warn" title="Disclaimer">{DISCLAIMER}</Notice></div>
    </>
  );
}
const DISCLAIMER = "Deze export is een hulpmiddel en vervangt geen boekhouder. Controleer de cijfers en de btw-indeling altijd met je boekhouder voor je aangiftes indient. Facturen moeten 10 jaar bewaard worden.";
function ExportCard({ icon, title, text, onClick, busy }: { icon: React.ReactNode; title: string; text: string; onClick: () => void; busy: boolean }) {
  return (
    <Card>
      <div className="flex items-center gap-2 font-medium">{icon}{title}</div>
      <p className="mt-1 min-h-10 text-sm text-muted">{text}</p>
      <Button className="mt-3" icon={<Download className="size-4" />} loading={busy} onClick={onClick}>Downloaden</Button>
    </Card>
  );
}
