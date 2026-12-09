"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Users, Plus } from "lucide-react";
import { useList } from "@/lib/data";
import { customerName, COUNTRIES } from "@/lib/types";
import { Badge, Button, Empty, Modal, PageHeader, Table, Td, Th } from "@/components/ui";
import { ListToolbar } from "@/components/list-tools";
import { CustomerForm } from "@/components/customer-form";
import { formatEUR, D } from "@/lib/core/money";

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const { rows, loading } = useList("customers", { order: [["created_at", false]] });
  const inv = useList("invoices", { select: "id,customer_id,payable,amount_paid,status,doc_type", filters: [["status", "in", ["final", "sent", "partially_paid"]]] });
  const [q, setQ] = useState("");
  const [type, setType] = useState("active");
  const [open, setOpen] = useState(false);
  useEffect(() => { if (params.get("nieuw")) setOpen(true); }, [params]);
  const openBy = new Map<string, ReturnType<typeof D>>();
  inv.rows.filter((i) => i.doc_type !== "credit_note").forEach((i) => openBy.set(i.customer_id, (openBy.get(i.customer_id) ?? D(0)).plus(D(i.payable).minus(D(i.amount_paid)))));
  const list = rows.filter((r) => (type === "active" ? !r.archived : type === "archived" ? r.archived : r.type === type && !r.archived) && (!q || [customerName(r), r.email, r.customer_number, r.billing_city, r.vat_number].join(" ").toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <PageHeader title="Klanten" subtitle={`${rows.filter((r) => !r.archived).length} klanten`} actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Nieuwe klant</Button>} />
      <ListToolbar q={q} setQ={setQ} filters={[{ value: type, onChange: setType, options: [{ value: "active", label: "Alle actieve" }, { value: "private", label: "Particulieren" }, { value: "business", label: "Zakelijk" }, { value: "archived", label: "Gearchiveerd" }] }]} />
      {!loading && !rows.length ? (
        <Empty icon={<Users className="size-8" />} title="Nog geen klanten" text="Voeg klanten toe. Voor bedrijven halen we naam en adres op via VIES." action={<Button variant="primary" onClick={() => setOpen(true)}>Nieuwe klant</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Klant</Th><Th className="hidden sm:table-cell">Nr.</Th><Th className="hidden md:table-cell">E-mail</Th><Th className="hidden md:table-cell">Plaats</Th><Th>Type</Th><Th className="text-right">Openstaand</Th></tr></thead>
          <tbody>{list.map((r) => {
            const o = openBy.get(r.id);
            return (
              <tr key={r.id} className="cursor-pointer hover:bg-panel2/60" onClick={() => router.push(`/klanten/${r.id}`)}>
                <Td className="font-medium"><Link href={`/klanten/${r.id}`}>{customerName(r)}</Link>{r.source === "etsy" && <Badge tone="amber" className="ml-2">Etsy</Badge>}</Td>
                <Td className="hidden text-xs text-muted sm:table-cell">{r.customer_number}</Td>
                <Td className="hidden md:table-cell">{r.email}</Td>
                <Td className="hidden md:table-cell">{[r.billing_city, r.billing_country !== "BE" ? COUNTRIES[r.billing_country] : null].filter(Boolean).join(", ")}</Td>
                <Td><Badge tone={r.type === "business" ? "violet" : "gray"}>{r.type === "business" ? "Zakelijk" : "Particulier"}</Badge></Td>
                <Td className={`num text-right ${o?.gt(0) ? "font-medium text-amber-600" : "text-muted"}`}>{o?.gt(0) ? formatEUR(o) : "—"}</Td>
              </tr>
            );
          })}</tbody>
        </Table>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nieuwe klant" wide>
        <CustomerForm onCreated={(c) => { setOpen(false); router.push(`/klanten/${c.id}`); }} />
      </Modal>
    </>
  );
}
export default function Customers() { return <Suspense><Inner /></Suspense>; }
