"use client";
import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileText, Receipt, Archive, UserX, Download, Loader2 } from "lucide-react";
import { useApp, useOrg } from "@/lib/app-context";
import { useAutosave, useList, useRecord, insertRow, nextNumber } from "@/lib/data";
import { customerName, customerSnapshot, INVOICE_STATUS, QUOTE_STATUS, ORDER_STATUS, DOC_TYPES, type Row } from "@/lib/types";
import { Badge, Button, Card, PageHeader, SaveIndicator, Stat, Table, Tabs, Td, Th, toast } from "@/components/ui";
import { CustomerForm } from "@/components/customer-form";
import { supabaseBrowser } from "@/lib/supabase/client";
import { downloadBlob } from "@/lib/pdf/render";
import { fdate } from "@/components/list-tools";
import { formatEUR, D } from "@/lib/core/money";
import { dueDateFor } from "@/lib/documents";

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const org = useOrg();
  const { role } = useApp();
  const router = useRouter();
  const { row, setRow, loading } = useRecord("customers", id);
  const { update, state } = useAutosave("customers", row, setRow as (r: Row) => void);
  const quotes = useList("quotes", { filters: [["customer_id", "eq", id]], order: [["issue_date", false]] });
  const invoices = useList("invoices", { filters: [["customer_id", "eq", id]], order: [["issue_date", false]] });
  const orders = useList("orders", { filters: [["customer_id", "eq", id]], order: [["created_at", false]] });
  const [tab, setTab] = useState<"gegevens" | "offertes" | "facturen" | "bestellingen">("gegevens");
  if (loading || !row) return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;

  const legal = invoices.rows.filter((i) => i.status !== "draft" && ["invoice", "final", "deposit", "credit_note"].includes(i.doc_type));
  const revenue = legal.reduce((a, i) => (i.doc_type === "credit_note" ? a.minus(D(i.total_excl)) : a.plus(D(i.total_excl))), D(0));
  const open = legal.filter((i) => ["final", "sent", "partially_paid"].includes(i.status) && i.doc_type !== "credit_note").reduce((a, i) => a.plus(D(i.payable).minus(D(i.amount_paid))), D(0));

  return (
    <>
      <div className="mb-2"><Link href="/klanten" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Klanten</Link></div>
      <PageHeader title={customerName(row)} subtitle={<span className="flex items-center gap-3">{row.customer_number}<SaveIndicator state={state} /></span>} actions={<>
        <Button icon={<FileText className="size-4" />} onClick={async () => {
          const number = await nextNumber(org.id, "Q");
          const q = await insertRow("quotes", org.id, { number, customer_id: row.id, customer_snapshot: customerSnapshot(row), price_mode: row.type === "business" ? "excl" : org.default_price_mode });
          if (q) router.push(`/offertes/${q.id}`);
        }}>Nieuwe offerte</Button>
        <Button variant="primary" icon={<Receipt className="size-4" />} onClick={async () => {
          const inv = await insertRow("invoices", org.id, { customer_id: row.id, customer_snapshot: customerSnapshot(row), price_mode: row.type === "business" ? "excl" : org.default_price_mode, due_date: dueDateFor(org), payable: 0, template: org.invoice_template });
          if (inv) router.push(`/facturen/${inv.id}`);
        }}>Nieuwe factuur</Button>
      </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Omzet (excl. btw)" value={formatEUR(revenue)} />
        <Stat label="Openstaand" value={formatEUR(open)} tone={open.gt(0) ? "warn" : undefined} />
        <Stat label="Offertes" value={quotes.rows.length} />
        <Stat label="Bestellingen" value={orders.rows.length} />
      </div>
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: "gegevens", label: "Gegevens" }, { value: "offertes", label: `Offertes (${quotes.rows.length})` }, { value: "facturen", label: `Facturen (${invoices.rows.length})` }, { value: "bestellingen", label: `Bestellingen (${orders.rows.length})` }]} /></div>
      {tab === "gegevens" && (
        <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
          <Card><CustomerForm row={row} update={update} /></Card>
          <div className="space-y-3">
            <Card title="Privacy (AVG)">
              <div className="grid gap-2">
                <Button size="sm" icon={<Download className="size-4" />} onClick={() => downloadBlob(new Blob([JSON.stringify({ klant: row, offertes: quotes.rows, facturen: invoices.rows, bestellingen: orders.rows }, null, 2)], { type: "application/json" }), `klantgegevens-${row.customer_number}.json`)}>Gegevens exporteren</Button>
                <Button size="sm" icon={<Archive className="size-4" />} onClick={() => update({ archived: !row.archived })}>{row.archived ? "Uit archief halen" : "Archiveren"}</Button>
                {(role === "owner" || role === "admin") && <Button size="sm" variant="danger" icon={<UserX className="size-4" />} onClick={async () => {
                  if (!confirm("Persoonsgegevens van deze klant definitief wissen? Facturen blijven wettelijk bewaard.")) return;
                  const { error } = await supabaseBrowser().rpc("anonymize_customer", { p_id: row.id });
                  if (error) toast.error(error.message); else { toast.ok("Klant geanonimiseerd."); router.push("/klanten"); }
                }}>Anonimiseren</Button>}
              </div>
            </Card>
          </div>
        </div>
      )}
      {tab === "offertes" && <Table><thead><tr><Th>Nummer</Th><Th>Datum</Th><Th>Status</Th><Th className="text-right">Totaal</Th></tr></thead><tbody>{quotes.rows.map((q) => <tr key={q.id} className="hover:bg-panel2/60"><Td><Link className="font-medium" href={`/offertes/${q.id}`}>{q.number}</Link></Td><Td>{fdate(q.issue_date)}</Td><Td><Badge tone={QUOTE_STATUS[q.status]?.tone}>{QUOTE_STATUS[q.status]?.label}</Badge></Td><Td className="num text-right">{formatEUR(q.total_incl)}</Td></tr>)}</tbody></Table>}
      {tab === "facturen" && <Table><thead><tr><Th>Nummer</Th><Th>Type</Th><Th>Datum</Th><Th>Status</Th><Th className="text-right">Totaal</Th><Th className="text-right">Open</Th></tr></thead><tbody>{invoices.rows.map((i) => <tr key={i.id} className="hover:bg-panel2/60"><Td><Link className="font-medium" href={`/facturen/${i.id}`}>{i.number ?? "concept"}</Link></Td><Td className="text-xs">{DOC_TYPES[i.doc_type]}</Td><Td>{fdate(i.issue_date)}</Td><Td><Badge tone={INVOICE_STATUS[i.status]?.tone}>{INVOICE_STATUS[i.status]?.label}</Badge></Td><Td className="num text-right">{formatEUR(i.total_incl)}</Td><Td className="num text-right">{i.doc_type === "credit_note" || i.status === "draft" ? "—" : formatEUR(D(i.payable).minus(D(i.amount_paid)))}</Td></tr>)}</tbody></Table>}
      {tab === "bestellingen" && <Table><thead><tr><Th>Nummer</Th><Th>Titel</Th><Th>Status</Th><Th>Leverdatum</Th></tr></thead><tbody>{orders.rows.map((o) => <tr key={o.id} className="hover:bg-panel2/60"><Td><Link className="font-medium" href={`/bestellingen/${o.id}`}>{o.number}</Link></Td><Td>{o.title}</Td><Td><Badge tone={ORDER_STATUS.find((s) => s.value === o.status)?.tone}>{ORDER_STATUS.find((s) => s.value === o.status)?.label}</Badge></Td><Td>{fdate(o.due_date)}</Td></tr>)}</tbody></Table>}
    </>
  );
}
