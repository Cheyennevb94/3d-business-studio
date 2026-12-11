"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Download, Printer, Share2, FileCode2, Lock, CreditCard, Undo2, BellRing, Send, Trash2, Loader2, MoreHorizontal, Truck, ShieldCheck, Link2 } from "lucide-react";
import { useOrg, useApp } from "@/lib/app-context";
import { useAutosave, useRecord, useList, insertRow, deleteRow, updateRow, uploadFile } from "@/lib/data";
import { DOC_TYPES, INVOICE_STATUS, PAYMENT_METHODS, type Row } from "@/lib/types";
import { Badge, Button, Card, Field, Input, Modal, Notice, SaveIndicator, Select, Table, Td, Th, Textarea, toast } from "@/components/ui";
import { DocEditor, useLines } from "@/components/docs/doc-editor";
import { renderDocPdf, downloadBlob, blobToBase64 } from "@/lib/pdf/render";
import { shareOrMail, printBlob } from "@/components/docs/share";
import { creditNoteFor, ublFromInvoice } from "@/lib/documents";
import { buildUbl, validateDoc } from "@/lib/core/ubl";
import { db, api } from "@/lib/db/client";
import { fdate, today } from "@/components/list-tools";
import { formatEUR, D } from "@/lib/core/money";

const LEGAL_TYPES = ["invoice", "deposit", "final", "credit_note"];

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const org = useOrg();
  const { canWrite } = useApp();
  const router = useRouter();
  const sb = db();
  const { row: doc, setRow, loading, reload } = useRecord("invoices", id);
  const L = useLines("invoice_lines", "invoice_id", id, org.id);
  const isDraft = doc?.status === "draft";
  const readOnly = !canWrite || (!!doc && !isDraft);
  const { update, state } = useAutosave("invoices", doc, setRow as (r: Row) => void, { disabled: readOnly });
  const payments = useList("payments", { filters: [["invoice_id", "eq", id]], order: [["date", true]] });
  const peppolMsgs = useList("peppol_messages", { filters: [["invoice_id", "eq", id]] });
  const [busy, setBusy] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [remOpen, setRemOpen] = useState(false);
  const [ublIssues, setUblIssues] = useState<ReturnType<typeof validateDoc> | null>(null);
  const [credited, setCredited] = useState<Row | null>(null);

  useEffect(() => {
    if (doc?.credited_invoice_id) sb.from("invoices").select("id,number,issue_date").eq("id", doc.credited_invoice_id).single().then(({ data }) => setCredited(data));
  }, [doc?.credited_invoice_id, sb]);

  if (loading || !doc) return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
  const kind = doc.doc_type as "invoice";
  const title = DOC_TYPES[doc.doc_type] ?? "Factuur";
  const outstanding = D(doc.payable).minus(D(doc.amount_paid));
  const overdue = doc.due_date && doc.due_date < today() && outstanding.gt(0) && !isDraft && LEGAL_TYPES.includes(doc.doc_type) && doc.doc_type !== "credit_note";
  const fullDoc = { ...doc, terms: doc.terms || org.terms_conditions, intro_text: doc.intro_text || org.invoice_text };

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  const pdf = (d = fullDoc, reminderText?: string) => renderDocPdf({ kind: reminderText ? "reminder" : (doc.doc_type as any), doc: d, lines: L.lines, org, creditedNumber: credited?.number, reminderText });
  const ublDoc = (pdfB64?: string | null) => ({ ...ublFromInvoice({ ...doc, credited_number: credited?.number, credited_date: credited?.issue_date }, L.lines, org, pdfB64) });

  /** Archiefkopie (PDF + UBL) in de opslag bewaren. Kan later opnieuw als het eerst mislukte. */
  async function archive(fin: Row) {
    try {
      const blob = await renderDocPdf({ kind: fin.doc_type, doc: { ...fin, terms: fin.terms || org.terms_conditions }, lines: L.lines, org, creditedNumber: credited?.number });
      const pdfPath = fin.pdf_path ?? await uploadFile(org.id, `documents/${fin.number}`, blob, `${fin.number}.pdf`);
      let ublPath: string | null = fin.ubl_path ?? null;
      if (!ublPath && LEGAL_TYPES.includes(fin.doc_type)) {
        const xml = buildUbl(ublFromInvoice({ ...fin, credited_number: credited?.number, credited_date: credited?.issue_date }, L.lines, org, await blobToBase64(blob)));
        ublPath = await uploadFile(org.id, `documents/${fin.number}`, new Blob([xml], { type: "application/xml" }), `${fin.number}.xml`);
      }
      const patch: Record<string, string> = {};
      if (!fin.pdf_path && pdfPath) patch.pdf_path = pdfPath;
      if (!fin.ubl_path && ublPath) patch.ubl_path = ublPath;
      if (Object.keys(patch).length) await updateRow("invoices", fin.id, patch);
      return true;
    } catch (e) {
      const msg = (e as Error).message ?? "";
      toast.error(/storage\/(unknown|bucket-not-found|project-not-found)|bucket/i.test(msg)
        ? "Archiefkopie kon niet bewaard worden: de bestandsopslag is nog niet actief. De factuur zelf is wel definitief; archiveer later opnieuw."
        : "Archiefkopie maken mislukt: " + msg);
      return false;
    }
  }

  async function finalize() {
    if (!doc!.customer_id) return toast.error("Kies eerst een klant.");
    if (!L.lines.length) return toast.error("Voeg minstens één lijn toe.");
    if (LEGAL_TYPES.includes(doc!.doc_type) && !confirm(`${title} definitief maken? Daarna krijgt ze een vast nummer en kan ze niet meer gewijzigd of verwijderd worden.`)) return;
    await new Promise((r) => setTimeout(r, 800)); // laatste autosave afwachten
    const { data, error } = await sb.rpc("finalize_invoice", { p_id: doc!.id });
    if (error) return toast.error(error.message);
    const fin = data as Row;
    await archive(fin);
    toast.ok(`${title} ${fin.number} is definitief.`);
    reload();
  }

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/facturen" className="rounded-md p-1.5 hover:bg-panel2"><ArrowLeft className="size-5" /></Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{title} {doc.number ?? "(concept)"}</h1>
              <Badge tone={INVOICE_STATUS[doc.status]?.tone}>{INVOICE_STATUS[doc.status]?.label}</Badge>
              {overdue && <Badge tone="red">Vervallen</Badge>}
              {doc.peppol_status && <Badge tone="violet">Peppol: {doc.peppol_status}</Badge>}
            </div>
            <div className="text-xs text-muted">{isDraft ? <SaveIndicator state={state} /> : <span className="inline-flex items-center gap-1"><Lock className="size-3" /> Definitief op {fdate(doc.finalized_at)}</span>}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download className="size-4" />} loading={busy === "pdf"} onClick={() => run("pdf", async () => downloadBlob(await pdf(), `${title}-${doc.number ?? "concept"}.pdf`))}>PDF</Button>
          <Button icon={<Printer className="size-4" />} onClick={() => run("print", async () => printBlob(await pdf()))}>Afdrukken</Button>
          {isDraft && canWrite && <Button variant="primary" icon={<Lock className="size-4" />} onClick={() => run("fin", finalize)} loading={busy === "fin"}>Definitief maken</Button>}
          {!isDraft && (
            <Button icon={<Share2 className="size-4" />} loading={busy === "share"} onClick={() => run("share", async () => {
              const r = await shareOrMail(await pdf(), `${title}-${doc.number}.pdf`, doc.customer_snapshot?.email, `${title} ${doc.number} – ${org.name}`,
                `Beste ${doc.customer_snapshot?.contact || doc.customer_snapshot?.name || ""},\n\nIn bijlage vind je ${title.toLowerCase()} ${doc.number} van ${fdate(doc.issue_date)} voor een bedrag van ${formatEUR(doc.payable)}.\n${doc.structured_reference ? `Gelieve te betalen vóór ${fdate(doc.due_date)} op ${org.iban} met mededeling ${doc.structured_reference}.\n` : ""}\nMet vriendelijke groeten,\n${org.owner_name || org.name}`);
              if (r !== "cancelled" && !doc.sent_at) { await updateRow("invoices", doc.id, { sent_at: new Date().toISOString(), status: doc.status === "final" ? "sent" : doc.status }); reload(); }
            })}>E-mail</Button>
          )}
          {!isDraft && LEGAL_TYPES.includes(doc.doc_type) && doc.doc_type !== "credit_note" && outstanding.gt(0) && canWrite && <Button variant="primary" icon={<CreditCard className="size-4" />} onClick={() => setPayOpen(true)}>Betaling registreren</Button>}
          <Button variant="ghost" icon={<MoreHorizontal className="size-4" />} onClick={() => setMore(true)}>Meer</Button>
        </div>
      </div>

      {!isDraft && LEGAL_TYPES.includes(doc.doc_type) && <div className="mb-4"><Notice>Dit document is definitief en kan wettelijk niet meer gewijzigd of verwijderd worden. Corrigeer via een creditnota (Meer → Creditnota maken). Alle acties worden in het auditlog bewaard.</Notice></div>}
      {!isDraft && LEGAL_TYPES.includes(doc.doc_type) && (!doc.pdf_path || !doc.ubl_path) && canWrite && <div className="mb-4"><Notice tone="warn"><div className="flex flex-wrap items-center justify-between gap-2"><span>De archiefkopie (PDF en UBL) van dit document is nog niet bewaard.</span><Button loading={busy === "archive"} onClick={() => run("archive", async () => { if (await archive(doc)) { toast.ok("Archiefkopie bewaard."); reload(); } })}>Nu archiveren</Button></div></Notice></div>}
      {doc.doc_type === "proforma" && <div className="mb-4"><Notice tone="warn">Een pro-formafactuur is geen fiscale factuur en telt niet mee in je omzet of btw.</Notice></div>}
      {doc.doc_type === "credit_note" && credited && <div className="mb-4"><Notice>Creditnota voor factuur <Link className="underline" href={`/facturen/${credited.id}`}>{credited.number}</Link>. Bedragen worden als positieve creditbedragen getoond.</Notice></div>}

      {!isDraft && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <Card><div className="text-xs text-muted">Te betalen</div><div className="num text-xl font-semibold">{formatEUR(doc.payable)}</div></Card>
          <Card><div className="text-xs text-muted">Betaald</div><div className="num text-xl font-semibold text-emerald-600">{formatEUR(doc.amount_paid)}</div></Card>
          <Card><div className="text-xs text-muted">Openstaand {doc.due_date ? `(vervalt ${fdate(doc.due_date)})` : ""}</div><div className={`num text-xl font-semibold ${overdue ? "text-red-500" : ""}`}>{formatEUR(outstanding.lt(0) ? 0 : outstanding)}</div></Card>
        </div>
      )}

      <DocEditor kind="invoice" doc={doc} update={update} lines={L} readOnly={readOnly} />

      {!isDraft && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Card title="Betalingen" padded={false}>
            <Table className="rounded-none border-0">
              <thead><tr><Th>Datum</Th><Th>Methode</Th><Th>Bevestiging</Th><Th className="text-right">Bedrag</Th><Th></Th></tr></thead>
              <tbody>
                {payments.rows.map((p) => (
                  <tr key={p.id}><Td>{fdate(p.date)}</Td><Td>{PAYMENT_METHODS[p.method]}</Td><Td>{p.confirmed_by === "provider" ? <Badge tone="green">{p.provider}</Badge> : <Badge>Handmatig</Badge>}</Td><Td className="num text-right">{formatEUR(p.amount)}</Td>
                    <Td>{canWrite && p.confirmed_by === "manual" && <button className="text-muted hover:text-red-500" onClick={async () => { if (confirm("Betaling verwijderen?")) { const { error } = await db().rpc("delete_payment", { p_id: p.id }); if (error) toast.error(error.message); payments.reload(); reload(); } }}><Trash2 className="size-4" /></button>}</Td></tr>
                ))}
                {!payments.rows.length && <tr><Td colSpan={5} className="text-center text-muted">Nog geen betalingen.</Td></tr>}
              </tbody>
            </Table>
          </Card>
          <Card title="Elektronische factuur (Peppol)">
            <div className="space-y-2 text-sm">
              <p>Klant: {doc.customer_snapshot?.peppol_id ? <code className="text-xs">{doc.customer_snapshot.peppol_id}</code> : <span className="text-muted">geen Peppol-ID gekend</span>}</p>
              {peppolMsgs.rows.map((m) => <div key={m.id} className="flex justify-between text-xs"><span>{new Date(m.created_at).toLocaleString("nl-BE")}</span><Badge tone={m.status === "delivered" || m.status === "OK" ? "green" : m.status === "error" ? "red" : "blue"}>{m.status}</Badge><span className="truncate">{m.detail}</span></div>)}
              {doc.customer_snapshot?.type !== "business" && <p className="text-xs text-muted">Facturen aan particulieren vallen niet onder de Peppol-verplichting; PDF volstaat.</p>}
            </div>
          </Card>
        </div>
      )}

      <PaymentModal open={payOpen} onClose={() => setPayOpen(false)} invoice={doc} outstanding={outstanding.toFixed(2)} onSaved={() => { payments.reload(); reload(); }} />
      <ReminderModal open={remOpen} onClose={() => setRemOpen(false)} invoice={doc} outstanding={outstanding.toFixed(2)} onPdf={(text) => pdf(fullDoc, text)} />

      <Modal open={more} onClose={() => setMore(false)} title="Meer acties">
        <div className="grid gap-2">
          {LEGAL_TYPES.includes(doc.doc_type) && (
            <>
              <Button icon={<FileCode2 className="size-4" />} onClick={() => run("ubl", async () => {
                const issues = validateDoc(ublDoc());
                setUblIssues(issues);
                const xml = buildUbl(ublDoc(await blobToBase64(await pdf())));
                downloadBlob(new Blob([xml], { type: "application/xml" }), `${doc.number ?? "concept"}.xml`);
              })}>UBL-bestand downloaden (Peppol BIS 3.0)</Button>
              <Button icon={<ShieldCheck className="size-4" />} onClick={() => setUblIssues(validateDoc(ublDoc()))}>E-factuur valideren</Button>
              {!isDraft && canWrite && (
                <Button icon={<Send className="size-4" />} loading={busy === "peppol"} onClick={() => run("peppol", async () => {
                  const issues = validateDoc(ublDoc());
                  if (issues.some((i) => i.level === "error")) { setUblIssues(issues); throw new Error("Los eerst de validatiefouten op."); }
                  const xml = buildUbl(ublDoc(await blobToBase64(await pdf())));
                  const res = await api("/api/peppol/send", { orgId: org.id, invoiceId: doc.id, xml, receiver: ublDoc().customer });
                  const j = await res.json();
                  if (!res.ok) throw new Error(j.error);
                  toast.ok("Verzonden naar je Peppol-provider.");
                  peppolMsgs.reload(); reload();
                })}>Verzenden via Peppol</Button>
              )}
            </>
          )}
          {!isDraft && doc.doc_type !== "credit_note" && LEGAL_TYPES.includes(doc.doc_type) && outstanding.gt(0) && (
            <>
              <Button icon={<BellRing className="size-4" />} onClick={() => { setMore(false); setRemOpen(true); }}>Betalingsherinnering voorbereiden</Button>
              {org.payment_methods?.mollie && (
                <Button icon={<Link2 className="size-4" />} onClick={() => run("mollie", async () => {
                  const res = await api("/api/payments/mollie", { orgId: org.id, invoiceId: doc.id });
                  const j = await res.json();
                  if (!res.ok) throw new Error(j.error);
                  await navigator.clipboard.writeText(j.checkoutUrl);
                  toast.ok("Betaallink gekopieerd. De betaling wordt automatisch geregistreerd zodra Mollie ze bevestigt.");
                })}>Betaallink maken (Mollie)</Button>
              )}
            </>
          )}
          {!isDraft && ["invoice", "final", "deposit"].includes(doc.doc_type) && canWrite && (
            <Button icon={<Undo2 className="size-4" />} onClick={() => run("cn", async () => { const cn = await creditNoteFor(doc, org); if (cn) router.push(`/facturen/${cn.id}`); })}>Creditnota maken (correctie)</Button>
          )}
          {!isDraft && ["invoice", "final"].includes(doc.doc_type) && canWrite && (
            <Button icon={<Truck className="size-4" />} onClick={() => run("lb", async () => {
              const lb = await insertRow("invoices", org.id, { doc_type: "delivery_note", customer_id: doc.customer_id, customer_snapshot: doc.customer_snapshot, price_mode: doc.price_mode, vat_category: doc.vat_category, order_id: doc.order_id, notes: `Bij factuur ${doc.number}`, payable: 0 });
              if (!lb) return;
              await sb.from("invoice_lines").insert(L.lines.map((l) => ({ org_id: org.id, invoice_id: lb.id, position: l.position, name: l.name, description: l.description, quantity: l.quantity, unit_price: 0, vat_rate: l.vat_rate })));
              router.push(`/facturen/${lb.id}`);
            })}>Leveringsbon maken</Button>
          )}
          {!isDraft && LEGAL_TYPES.includes(doc.doc_type) && (!doc.pdf_path || !doc.ubl_path) && canWrite && <div className="mb-4"><Notice tone="warn"><div className="flex flex-wrap items-center justify-between gap-2"><span>De archiefkopie (PDF en UBL) van dit document is nog niet bewaard.</span><Button loading={busy === "archive"} onClick={() => run("archive", async () => { if (await archive(doc)) { toast.ok("Archiefkopie bewaard."); reload(); } })}>Nu archiveren</Button></div></Notice></div>}
      {doc.doc_type === "proforma" && !isDraft && canWrite && (
            <Button icon={<FileCode2 className="size-4" />} onClick={() => run("conv", async () => {
              const inv = await insertRow("invoices", org.id, { doc_type: "invoice", customer_id: doc.customer_id, customer_snapshot: doc.customer_snapshot, price_mode: doc.price_mode, vat_category: doc.vat_category, vat_decision: doc.vat_decision, legal_mention: doc.legal_mention, doc_discount_type: doc.doc_discount_type, doc_discount_value: doc.doc_discount_value, shipping: doc.shipping, quote_id: doc.quote_id, due_date: doc.due_date, payable: 0 });
              if (!inv) return;
              await sb.from("invoice_lines").insert(L.lines.map((l) => ({ org_id: org.id, invoice_id: inv.id, position: l.position, product_id: l.product_id, name: l.name, description: l.description, quantity: l.quantity, unit_price: l.unit_price, discount_type: l.discount_type, discount_value: l.discount_value, vat_rate: l.vat_rate })));
              router.push(`/facturen/${inv.id}`);
            })}>Omzetten naar echte factuur</Button>
          )}
          {isDraft && canWrite && (
            <Field label="Documenttype">
              <Select value={doc.doc_type} onChange={(e) => update({ doc_type: e.target.value })}>
                {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
          )}
          {isDraft && canWrite && (
            <Field label="Sjabloon">
              <Select value={doc.template ?? org.invoice_template} onChange={(e) => update({ template: e.target.value })}>
                <option value="modern">Modern</option><option value="classic">Klassiek</option><option value="minimal">Minimalistisch</option>
              </Select>
            </Field>
          )}
          {isDraft && canWrite && <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (confirm("Dit concept verwijderen?") && (await deleteRow("invoices", doc.id))) router.push("/facturen"); }}>Concept verwijderen</Button>}
        </div>
      </Modal>

      <Modal open={!!ublIssues} onClose={() => setUblIssues(null)} title="Validatie e-factuur">
        {ublIssues && !ublIssues.length && <Notice tone="ok">Geen fouten gevonden in de basiscontrole (EN 16931 / Peppol BIS 3.0). De volledige Schematron-validatie gebeurt bij je Peppol-provider.</Notice>}
        <div className="space-y-2">{ublIssues?.map((i, k) => <Notice key={k} tone={i.level === "error" ? "error" : "warn"} title={i.rule}>{i.message}</Notice>)}</div>
      </Modal>
    </div>
  );
}

function PaymentModal({ open, onClose, invoice, outstanding, onSaved }: { open: boolean; onClose: () => void; invoice: Row; outstanding: string; onSaved: () => void }) {
  const org = useOrg();
  const [v, setV] = useState({ amount: outstanding, date: today(), method: "bank", reference: "" });
  useEffect(() => { if (open) setV({ amount: outstanding, date: today(), method: "bank", reference: invoice.structured_reference ?? "" }); }, [open, outstanding, invoice.structured_reference]);
  const methods = Object.entries(PAYMENT_METHODS).filter(([k]) => k === "bank" || k === "cash" || k === "other" || org.payment_methods?.[k]);
  return (
    <Modal open={open} onClose={onClose} title="Betaling registreren" footer={<><Button onClick={onClose}>Annuleren</Button><Button variant="primary" onClick={async () => {
      if (D(v.amount).lte(0)) return toast.error("Bedrag moet groter zijn dan 0.");
      const { error } = await db().rpc("record_payment", { p_org: org.id, payment: { invoice_id: invoice.id, amount: v.amount, date: v.date, method: v.method, reference: v.reference } });
      if (error) toast.error(error.message);
      else { toast.ok("Betaling geregistreerd."); onClose(); onSaved(); }
    }}>Opslaan</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bedrag" hint={`Openstaand: ${formatEUR(outstanding)}. Een lager bedrag wordt een deelbetaling.`}><Input type="number" step="0.01" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
        <Field label="Datum"><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        <Field label="Methode"><Select value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>{methods.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Referentie"><Input value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
      </div>
      <p className="mt-3 text-xs text-muted">Handmatige registratie. Betalingen via Mollie worden automatisch geregistreerd zodra Mollie ze bevestigt.</p>
    </Modal>
  );
}

function ReminderModal({ open, onClose, invoice, outstanding, onPdf }: { open: boolean; onClose: () => void; invoice: Row; outstanding: string; onPdf: (text: string) => Promise<Blob> }) {
  const org = useOrg();
  const level = (invoice.reminder_level ?? 0) + 1;
  const def = level === 1
    ? `Beste klant,\n\nVolgens onze gegevens is factuur ${invoice.number} van ${fdate(invoice.issue_date)} (vervaldag ${fdate(invoice.due_date)}) nog niet (volledig) betaald. Het openstaande bedrag is ${formatEUR(outstanding)}.\nWil je dit bedrag overschrijven op ${org.iban ?? ""} met mededeling ${invoice.structured_reference ?? invoice.number}? Heb je intussen al betaald, dan mag je dit bericht negeren.`
    : `Beste klant,\n\nOndanks onze eerdere herinnering staat factuur ${invoice.number} nog open voor ${formatEUR(outstanding)}. Gelieve dit bedrag binnen 8 dagen te betalen op ${org.iban ?? ""} met mededeling ${invoice.structured_reference ?? invoice.number}.`;
  const [text, setText] = useState(def);
  useEffect(() => { if (open) setText(def); }, [open, def]);
  return (
    <Modal wide open={open} onClose={onClose} title={`Herinnering ${level} voorbereiden`} footer={<>
      <Button onClick={onClose}>Annuleren</Button>
      <Button variant="primary" icon={<Share2 className="size-4" />} onClick={async () => {
        const blob = await onPdf(text);
        const r = await shareOrMail(blob, `Herinnering-${invoice.number}.pdf`, invoice.customer_snapshot?.email, `Betalingsherinnering factuur ${invoice.number}`, text);
        if (r === "cancelled") return;
        await insertRow("invoice_reminders", org.id, { invoice_id: invoice.id, level, status: "sent", text, sent_at: new Date().toISOString() });
        await updateRow("invoices", invoice.id, { reminder_level: level, last_reminder_at: new Date().toISOString() });
        toast.ok("Herinnering verstuurd en geregistreerd.");
        onClose();
      }}>Bekijken & versturen</Button></>}>
      <p className="mb-3 text-sm text-muted">De herinnering wordt pas verstuurd wanneer jij op versturen drukt. Ze wordt als PDF met betaal-QR-code gemaakt.</p>
      <Textarea className="min-h-48" value={text} onChange={(e) => setText(e.target.value)} />
    </Modal>
  );
}
