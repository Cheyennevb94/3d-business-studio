"use client";
import Link from "next/link";
import { useState } from "react";
import { Wallet } from "lucide-react";
import { useList } from "@/lib/data";
import { PAYMENT_METHODS, customerName } from "@/lib/types";
import { Badge, Card, Empty, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { ListToolbar, fdate } from "@/components/list-tools";
import { D, formatEUR } from "@/lib/core/money";
import { periodFor, inPeriod, isOpen, isOverdue, outstanding } from "@/lib/reports";

export default function Payments() {
  const pays = useList("payments", { order: [["date", false]] });
  const inv = useList("invoices", { select: "id,number,doc_type,status,customer_snapshot,payable,amount_paid,due_date,issue_date" });
  const reqs = useList("payment_requests", { order: [["created_at", false]], limit: 50 });
  const [q, setQ] = useState("");
  const [range, setRange] = useState("month");
  const [method, setMethod] = useState("");
  const byId = new Map(inv.rows.map((i) => [i.id, i]));
  const p = range === "all" ? null : periodFor(range as "month" | "quarter" | "year");
  const list = pays.rows.filter((x) => (!p || inPeriod(x.date, p)) && (!method || x.method === method) && (!q || [byId.get(x.invoice_id)?.number, customerName(byId.get(x.invoice_id)?.customer_snapshot), x.reference].join(" ").toLowerCase().includes(q.toLowerCase())));
  const total = list.reduce((a, x) => a.plus(D(x.amount)), D(0));
  const open = inv.rows.filter((i) => isOpen(i));
  const overdue = open.filter((i) => isOverdue(i));
  return (
    <>
      <PageHeader title="Betalingen" subtitle="Ontvangsten worden geregistreerd vanuit de factuur" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ontvangen (selectie)" value={formatEUR(total)} sub={`${list.length} betalingen`} />
        <Stat label="Openstaand" value={formatEUR(open.reduce((a, i) => a.plus(outstanding(i)), D(0)))} sub={`${open.length} facturen`} />
        <Stat label="Vervallen" value={formatEUR(overdue.reduce((a, i) => a.plus(outstanding(i)), D(0)))} sub={`${overdue.length} facturen`} tone={overdue.length ? "warn" : undefined} />
        <Stat label="Open betaallinks" value={reqs.rows.filter((r) => r.status === "open").length} />
      </div>
      <ListToolbar q={q} setQ={setQ} filters={[
        { value: range, onChange: setRange, options: [{ value: "month", label: "Deze maand" }, { value: "quarter", label: "Dit kwartaal" }, { value: "year", label: "Dit jaar" }, { value: "all", label: "Alles" }] },
        { value: method, onChange: setMethod, options: [{ value: "", label: "Alle methodes" }, ...Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))] },
      ]} />
      {!pays.loading && !pays.rows.length ? <Empty icon={<Wallet className="size-8" />} title="Nog geen betalingen" text="Open een factuur en kies ‘Betaling registreren’, of laat klanten betalen via een Mollie-link." /> : (
        <Table>
          <thead><tr><Th>Datum</Th><Th>Factuur</Th><Th className="hidden md:table-cell">Klant</Th><Th className="hidden sm:table-cell">Methode</Th><Th className="hidden lg:table-cell">Bevestiging</Th><Th className="text-right">Bedrag</Th></tr></thead>
          <tbody>{list.map((x) => { const i = byId.get(x.invoice_id); return (
            <tr key={x.id}>
              <Td>{fdate(x.date)}</Td><Td>{i ? <Link className="font-medium text-brand" href={`/facturen/${i.id}`}>{i.number}</Link> : "—"}{x.is_deposit && <Badge className="ml-2">voorschot</Badge>}</Td>
              <Td className="hidden md:table-cell">{customerName(i?.customer_snapshot)}</Td><Td className="hidden sm:table-cell">{PAYMENT_METHODS[x.method]}</Td>
              <Td className="hidden lg:table-cell">{x.confirmed_by === "provider" ? <Badge tone="green">Bevestigd door {x.provider}</Badge> : <Badge>Handmatig</Badge>}</Td>
              <Td className={`num text-right font-medium ${D(x.amount).lt(0) ? "text-red-600" : ""}`}>{formatEUR(x.amount)}</Td>
            </tr>); })}</tbody>
        </Table>)}
      {reqs.rows.length > 0 && (
        <Card title="Betaallinks" className="mt-5" padded={false}>
          <Table><thead><tr><Th>Aangemaakt</Th><Th>Factuur</Th><Th>Status</Th><Th className="text-right">Bedrag</Th></tr></thead>
            <tbody>{reqs.rows.map((r) => <tr key={r.id}><Td>{fdate(r.created_at)}</Td><Td>{byId.get(r.invoice_id)?.number ?? "—"}</Td><Td><Badge tone={r.status === "paid" ? "green" : r.status === "open" ? "blue" : "gray"}>{r.status}</Badge></Td><Td className="num text-right">{formatEUR(r.amount)}</Td></tr>)}</tbody></Table>
        </Card>)}
    </>
  );
}
