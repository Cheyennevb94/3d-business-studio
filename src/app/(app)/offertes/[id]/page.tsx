"use client";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Download, Printer, Share2, Link2, Send, Receipt, KanbanSquare, Copy, Trash2, Undo2, Loader2, MoreHorizontal } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useAutosave, useRecord, insertRow, nextNumber, deleteRow, updateRow } from "@/lib/data";
import { QUOTE_STATUS, type Row } from "@/lib/types";
import { Badge, Button, Modal, Notice, SaveIndicator, toast } from "@/components/ui";
import { DocEditor, useLines } from "@/components/docs/doc-editor";
import { renderDocPdf, downloadBlob } from "@/lib/pdf/render";
import { shareOrMail, printBlob } from "@/components/docs/share";
import { quoteToInvoice, finalInvoiceFromQuote } from "@/lib/documents";
import { supabaseBrowser } from "@/lib/supabase/client";
import { fdate } from "@/components/list-tools";

export default function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const org = useOrg();
  const router = useRouter();
  const { row: doc, setRow, loading, reload } = useRecord("quotes", id);
  const L = useLines("quote_lines", "quote_id", id, org.id);
  const readOnly = !!doc && doc.status !== "draft";
  const { update, state } = useAutosave("quotes", doc, setRow as (r: Row) => void, { disabled: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  if (loading || !doc) return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
  const publicUrl = typeof window !== "undefined" ? `${window.location.origin}/offerte/${doc.public_token}` : "";

  async function pdf() {
    return renderDocPdf({ kind: "quote", doc: { ...doc, terms: doc!.terms || org.terms_conditions, intro_text: doc!.intro_text || org.quote_text }, lines: L.lines, org });
  }
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  function validate() {
    if (!doc!.customer_id) { toast.error("Kies eerst een klant."); return false; }
    if (!L.lines.length) { toast.error("Voeg minstens één lijn toe."); return false; }
    return true;
  }
  async function markSent() {
    if (!validate()) return;
    await updateRow("quotes", doc!.id, { status: "sent", sent_at: new Date().toISOString() });
    await reload();
  }

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/offertes" className="rounded-md p-1.5 hover:bg-panel2"><ArrowLeft className="size-5" /></Link>
          <div>
            <div className="flex items-center gap-2"><h1 className="text-xl font-semibold">Offerte {doc.number}</h1><Badge tone={QUOTE_STATUS[doc.status]?.tone}>{QUOTE_STATUS[doc.status]?.label}</Badge></div>
            <div className="text-xs text-muted"><SaveIndicator state={state} /></div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download className="size-4" />} loading={busy === "pdf"} onClick={() => run("pdf", async () => downloadBlob(await pdf(), `Offerte-${doc.number}.pdf`))}>PDF</Button>
          <Button icon={<Printer className="size-4" />} onClick={() => run("print", async () => printBlob(await pdf()))}>Afdrukken</Button>
          <Button icon={<Share2 className="size-4" />} loading={busy === "share"} onClick={() => validate() && run("share", async () => {
            const r = await shareOrMail(await pdf(), `Offerte-${doc.number}.pdf`, doc.customer_snapshot?.email, `Offerte ${doc.number} – ${org.name}`,
              `Beste ${doc.customer_snapshot?.contact || doc.customer_snapshot?.name || ""},\n\nIn bijlage vind je onze offerte ${doc.number}. Je kan ze ook online bekijken en goedkeuren:\n${publicUrl}\n\nMet vriendelijke groeten,\n${org.owner_name || org.name}`);
            if (r !== "cancelled" && doc.status === "draft") await markSent();
          })}>E-mail</Button>
          {doc.status === "draft" && <Button variant="primary" icon={<Send className="size-4" />} onClick={markSent}>Markeer als verzonden</Button>}
          {["accepted", "sent", "viewed"].includes(doc.status) && (
            <>
              <Button variant="primary" icon={<Receipt className="size-4" />} loading={busy === "inv"} onClick={() => run("inv", async () => { const inv = await quoteToInvoice(doc, org); if (inv) router.push(`/facturen/${inv.id}`); })}>Omzetten naar factuur</Button>
            </>
          )}
          <Button variant="ghost" icon={<MoreHorizontal className="size-4" />} onClick={() => setMore(true)}>Meer</Button>
        </div>
      </div>

      {doc.status === "accepted" && <div className="mb-4"><Notice tone="ok" title="Geaccepteerd">Goedgekeurd door {doc.accepted_name} op {fdate(doc.accepted_at)}. Zet ze met één klik om naar een factuur of bestelling.</Notice></div>}
      {doc.status === "rejected" && <div className="mb-4"><Notice tone="error" title="Geweigerd">{doc.rejected_reason || "Geen reden opgegeven."}</Notice></div>}
      {readOnly && doc.status !== "accepted" && doc.status !== "rejected" && <div className="mb-4"><Notice>Deze offerte is verzonden en daardoor vergrendeld. Zet ze terug naar concept om te wijzigen.</Notice></div>}
      {doc.status !== "draft" && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-sm sm:flex-row sm:items-center">
          <Link2 className="size-4 text-brand" /><span className="flex-1 truncate">Link voor digitale goedkeuring: <span className="text-muted">{publicUrl}</span></span>
          <Button size="sm" onClick={() => { navigator.clipboard.writeText(publicUrl); toast.ok("Link gekopieerd."); }}>Kopieer link</Button>
        </div>
      )}

      <DocEditor kind="quote" doc={doc} update={update} lines={L} readOnly={readOnly} />

      <Modal open={more} onClose={() => setMore(false)} title="Meer acties">
        <div className="grid gap-2">
          {doc.status !== "draft" && !doc.status.startsWith("converted") && (
            <Button icon={<Undo2 className="size-4" />} onClick={async () => { await updateRow("quotes", doc.id, { status: "draft", accepted_at: null, accepted_name: null, rejected_at: null }); setMore(false); reload(); }}>Terug naar concept (om te wijzigen)</Button>
          )}
          <Button icon={<KanbanSquare className="size-4" />} onClick={() => run("order", async () => {
            const number = await nextNumber(org.id, "O");
            const o = await insertRow("orders", org.id, { number, title: L.lines[0]?.name ?? `Offerte ${doc.number}`, customer_id: doc.customer_id, quote_id: doc.id, status: doc.deposit_pct > 0 ? "awaiting_payment" : "ready_to_print", total_incl: doc.total_incl });
            if (!o) return;
            await supabaseBrowser().from("order_items").insert(L.lines.map((l) => ({ org_id: org.id, order_id: o.id, product_id: l.product_id, name: l.name, quantity: l.quantity, unit_price: l.unit_price, vat_rate: l.vat_rate, personalization: l.description })));
            await updateRow("quotes", doc.id, { status: "converted_order", order_id: o.id });
            router.push(`/bestellingen/${o.id}`);
          })}>Omzetten naar bestelling</Button>
          {Number(doc.deposit_pct) > 0 && (
            <>
              <Button icon={<Receipt className="size-4" />} onClick={() => run("dep", async () => { const inv = await quoteToInvoice(doc, org, "deposit"); if (inv) router.push(`/facturen/${inv.id}`); })}>Voorschotfactuur maken ({doc.deposit_pct}%)</Button>
              <Button icon={<Receipt className="size-4" />} onClick={() => run("fin", async () => { const inv = await finalInvoiceFromQuote(doc, org); if (inv) router.push(`/facturen/${inv.id}`); })}>Eindfactuur maken (voorschotten afgetrokken)</Button>
            </>
          )}
          <Button icon={<Receipt className="size-4" />} onClick={() => run("pf", async () => {
            const inv = await quoteToInvoice(doc, org);
            if (inv) { await updateRow("invoices", inv.id, { doc_type: "proforma" }); await updateRow("quotes", doc.id, { status: doc.status }); router.push(`/facturen/${inv.id}`); }
          })}>Pro-formafactuur maken</Button>
          <Button icon={<Copy className="size-4" />} onClick={() => run("dup", async () => {
            const number = await nextNumber(org.id, "Q");
            const { id: _i, number: _n, public_token: _t, status: _s, created_at: _c, updated_at: _u, accepted_at: _a, accepted_name: _an, rejected_at: _r, viewed_at: _v, sent_at: _st, order_id: _o, invoice_id: _iv, ...rest } = doc;
            const copy = await insertRow("quotes", org.id, { ...rest, number, issue_date: new Date().toISOString().slice(0, 10) });
            if (!copy) return;
            await supabaseBrowser().from("quote_lines").insert(L.lines.map(({ id: _x, created_at: _y, updated_at: _z, quote_id: _q, ...l }) => ({ ...l, quote_id: copy.id })));
            router.push(`/offertes/${copy.id}`);
          })}>Dupliceren</Button>
          {doc.status === "draft" && <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (confirm("Deze conceptofferte verwijderen?") && (await deleteRow("quotes", doc.id))) router.push("/offertes"); }}>Verwijderen</Button>}
        </div>
      </Modal>
    </div>
  );
}
