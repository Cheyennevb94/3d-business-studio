"use client";
import Link from "next/link";
import { useState } from "react";
import { Receipt, Plus } from "lucide-react";
import { useList } from "@/lib/data";
import { DOC_TYPES, INVOICE_STATUS } from "@/lib/types";
import { Badge, Button, Empty, PageHeader, Table, Td, Th, Modal } from "@/components/ui";
import { ListToolbar, fdate, today } from "@/components/list-tools";
import { formatEUR, D } from "@/lib/core/money";

export default function Invoices() {
  const { rows, loading } = useList("invoices", { order: [["issue_date", false], ["created_at", false]], select: "id,number,doc_type,status,issue_date,due_date,customer_snapshot,total_incl,payable,amount_paid,source,peppol_status" });
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [st, setSt] = useState("all");
  const [newOpen, setNewOpen] = useState(false);
  const list = rows.filter((r) => {
    const overdue = r.due_date && r.due_date < today() && D(r.payable).gt(D(r.amount_paid)) && !["draft", "paid", "credited", "cancelled"].includes(r.status) && r.doc_type !== "credit_note";
    if (type !== "all" && r.doc_type !== type) return false;
    if (st === "overdue" ? !overdue : st === "open" ? !["final", "sent", "partially_paid"].includes(r.status) : st !== "all" && r.status !== st) return false;
    return !q || `${r.number} ${r.customer_snapshot?.name ?? ""}`.toLowerCase().includes(q.toLowerCase());
  });
  const openTotal = list.filter((r) => ["final", "sent", "partially_paid"].includes(r.status) && r.doc_type !== "credit_note").reduce((a, r) => a.plus(D(r.payable).minus(D(r.amount_paid))), D(0));
  return (
    <>
      <PageHeader title="Facturen" subtitle={`Openstaand in deze selectie: ${formatEUR(openTotal)}`} actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewOpen(true)}>Nieuw document</Button>} />
      <ListToolbar q={q} setQ={setQ} filters={[
        { value: type, onChange: setType, options: [{ value: "all", label: "Alle documenten" }, ...Object.entries(DOC_TYPES).map(([value, label]) => ({ value, label }))] },
        { value: st, onChange: setSt, options: [{ value: "all", label: "Alle statussen" }, { value: "open", label: "Openstaand" }, { value: "overdue", label: "Achterstallig" }, ...Object.entries(INVOICE_STATUS).map(([value, s]) => ({ value, label: s.label }))] },
      ]} />
      {!loading && !rows.length ? (
        <Empty icon={<Receipt className="size-8" />} title="Nog geen facturen" text="Maak een factuur of zet een geaccepteerde offerte met één klik om." action={<Link href="/facturen/nieuw"><Button variant="primary">Nieuwe factuur</Button></Link>} />
      ) : (
        <Table>
          <thead><tr><Th>Nummer</Th><Th>Type</Th><Th>Klant</Th><Th className="hidden md:table-cell">Datum</Th><Th className="hidden md:table-cell">Vervalt</Th><Th>Status</Th><Th className="text-right">Totaal</Th></tr></thead>
          <tbody>
            {list.map((r) => {
              const overdue = r.due_date && r.due_date < today() && D(r.payable).gt(D(r.amount_paid)) && ["final", "sent", "partially_paid"].includes(r.status) && r.doc_type !== "credit_note";
              return (
                <tr key={r.id} className="cursor-pointer hover:bg-panel2/60" onClick={() => (window.location.href = `/facturen/${r.id}`)}>
                  <Td className="font-medium"><Link href={`/facturen/${r.id}`}>{r.number ?? <span className="text-muted">concept</span>}</Link></Td>
                  <Td className="text-xs">{DOC_TYPES[r.doc_type]}{r.source === "etsy" && <Badge tone="amber" className="ml-1">Etsy</Badge>}</Td>
                  <Td>{r.customer_snapshot?.name ?? "—"}</Td>
                  <Td className="hidden md:table-cell">{fdate(r.issue_date)}</Td>
                  <Td className={`hidden md:table-cell ${overdue ? "font-medium text-red-500" : ""}`}>{fdate(r.due_date)}</Td>
                  <Td><Badge tone={overdue ? "red" : INVOICE_STATUS[r.status]?.tone}>{overdue ? "Achterstallig" : INVOICE_STATUS[r.status]?.label}</Badge></Td>
                  <Td className="num text-right">{r.doc_type === "credit_note" ? "−" : ""}{formatEUR(r.total_incl)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Nieuw document">
        <div className="grid gap-2">
          {Object.entries(DOC_TYPES).filter(([k]) => k !== "credit_note").map(([k, l]) => (
            <Link key={k} href={`/facturen/nieuw?type=${k}`} className="rounded-lg border border-line px-4 py-3 text-sm font-medium hover:bg-panel2">{l}</Link>
          ))}
          <p className="text-xs text-muted">Een creditnota maak je vanuit de factuur die je wil corrigeren. Terugkerende facturen beheer je onder Instellingen → Automatiseringen.</p>
        </div>
      </Modal>
    </>
  );
}
