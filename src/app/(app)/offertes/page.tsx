"use client";
import Link from "next/link";
import { useState } from "react";
import { FileText, Plus } from "lucide-react";
import { useList } from "@/lib/data";
import { QUOTE_STATUS } from "@/lib/types";
import { Badge, Button, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { ListToolbar, fdate } from "@/components/list-tools";
import { formatEUR } from "@/lib/core/money";

export default function Quotes() {
  const { rows, loading } = useList("quotes", { order: [["created_at", false]] });
  const [q, setQ] = useState("");
  const [st, setSt] = useState("all");
  const list = rows.filter((r) => (st === "all" || r.status === st) && (!q || `${r.number} ${r.customer_snapshot?.name ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <PageHeader title="Offertes" subtitle="Maak, verstuur en laat offertes digitaal goedkeuren." actions={<Link href="/offertes/nieuw"><Button variant="primary" icon={<Plus className="size-4" />}>Nieuwe offerte</Button></Link>} />
      <ListToolbar q={q} setQ={setQ} filters={[{ value: st, onChange: setSt, options: [{ value: "all", label: "Alle statussen" }, ...Object.entries(QUOTE_STATUS).map(([value, s]) => ({ value, label: s.label }))] }]} />
      {!loading && !rows.length ? (
        <Empty icon={<FileText className="size-8" />} title="Nog geen offertes" text="Maak je eerste offerte. Klantgegevens, btw en totalen worden automatisch ingevuld." action={<Link href="/offertes/nieuw"><Button variant="primary">Nieuwe offerte</Button></Link>} />
      ) : (
        <Table>
          <thead><tr><Th>Nummer</Th><Th>Klant</Th><Th className="hidden md:table-cell">Datum</Th><Th className="hidden md:table-cell">Geldig tot</Th><Th>Status</Th><Th className="text-right">Totaal</Th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-panel2/60" onClick={() => (window.location.href = `/offertes/${r.id}`)}>
                <Td className="font-medium"><Link href={`/offertes/${r.id}`}>{r.number ?? "—"}</Link></Td>
                <Td>{r.customer_snapshot?.name ?? <span className="text-muted">Geen klant</span>}</Td>
                <Td className="hidden md:table-cell">{fdate(r.issue_date)}</Td>
                <Td className="hidden md:table-cell">{fdate(r.valid_until)}</Td>
                <Td><Badge tone={QUOTE_STATUS[r.status]?.tone}>{QUOTE_STATUS[r.status]?.label}</Badge></Td>
                <Td className="num text-right">{formatEUR(r.total_incl)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
