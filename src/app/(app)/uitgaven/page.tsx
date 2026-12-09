"use client";
import { useRef, useState } from "react";
import { Landmark, Plus, FileUp } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useList, insertRow, uploadFile } from "@/lib/data";
import { EXPENSE_CATEGORIES, type Row } from "@/lib/types";
import { Badge, Button, Empty, PageHeader, Stat, Table, Td, Th, toast } from "@/components/ui";
import { ListToolbar, fdate } from "@/components/list-tools";
import { ExpenseModal } from "@/components/expense-modal";
import { formatEUR } from "@/lib/core/money";
import { expenseTotals, periodFor, inPeriod } from "@/lib/reports";
import { parseUbl } from "@/lib/core/ubl";

export default function Expenses() {
  const { org, canWrite } = useApp();
  const { rows, loading, reload } = useList("expenses", { order: [["date", false]] });
  const suppliers = useList("suppliers", { realtime: false, order: [["name", true]] });
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [range, setRange] = useState("year");
  const [edit, setEdit] = useState<{ row: Row | null } | null>(null);
  const ublRef = useRef<HTMLInputElement>(null);
  const p = range === "all" ? null : periodFor(range as "month" | "quarter" | "year");
  const list = rows.filter((r) => (!cat || r.category === cat) && (!p || inPeriod(r.date, p)) && (!q || [r.supplier_name, r.description, r.invoice_number].join(" ").toLowerCase().includes(q.toLowerCase())));
  const t = expenseTotals(list);

  const importUbl = async (f: File) => {
    try {
      const xml = await f.text();
      const u = parseUbl(xml);
      const path = await uploadFile(org!.id, "inkomend", f);
      const doc = await insertRow("inbound_documents", org!.id, { source: "upload", sender_name: u.supplierName, sender_id: u.supplierEndpoint, number: u.number, issue_date: u.issueDate, due_date: u.dueDate, total_incl: u.payable, xml_path: path, parsed: u, status: "booked" });
      const mainRate = u.vat.slice().sort((a, b) => Number(b.taxable) - Number(a.taxable))[0]?.rate ?? null;
      const sgn = u.kind === "credit_note" ? -1 : 1;
      const exp = await insertRow("expenses", org!.id, { date: u.issueDate ?? new Date().toISOString().slice(0, 10), supplier_name: u.supplierName, supplier_vat: u.supplierVat, invoice_number: u.number, category: "other",
        description: `E-factuur ${u.number}${u.kind === "credit_note" ? " (creditnota)" : ""}`, amount_excl: (sgn * Number(u.totalExcl)).toFixed(2), vat_amount: (sgn * Number(u.totalVat)).toFixed(2), amount_incl: (sgn * Number(u.totalIncl)).toFixed(2), vat_rate: mainRate, receipt_path: path, inbound_document_id: doc?.id, status: "confirmed" });
      if (exp) { toast.ok(`E-factuur ${u.number} van ${u.supplierName} geïmporteerd. Controleer de categorie.`); reload(); setEdit({ row: exp }); }
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <>
      <PageHeader title="Uitgaven" subtitle="Bonnetjes en aankoopfacturen" actions={canWrite && <>
        <Button icon={<FileUp className="size-4" />} onClick={() => ublRef.current?.click()}>E-factuur (UBL) importeren</Button>
        <input ref={ublRef} type="file" accept=".xml,application/xml,text/xml" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importUbl(f); e.target.value = ""; }} />
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ row: null })}>Nieuwe uitgave</Button></>} />
      <div className="mb-4 grid grid-cols-3 gap-3"><Stat label="Excl. btw" value={formatEUR(t.excl)} /><Stat label="Btw" value={formatEUR(t.vat)} /><Stat label="Incl. btw" value={formatEUR(t.incl)} /></div>
      <ListToolbar q={q} setQ={setQ} filters={[
        { value: range, onChange: setRange, options: [{ value: "month", label: "Deze maand" }, { value: "quarter", label: "Dit kwartaal" }, { value: "year", label: "Dit jaar" }, { value: "all", label: "Alles" }] },
        { value: cat, onChange: setCat, options: [{ value: "", label: "Alle categorieën" }, ...Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => ({ value, label }))] },
      ]} />
      {!loading && !rows.length ? <Empty icon={<Landmark className="size-8" />} title="Nog geen uitgaven" text="Neem een foto van een bonnetje. De tekst wordt gratis in je browser herkend; jij bevestigt." action={canWrite && <Button variant="primary" onClick={() => setEdit({ row: null })}>Nieuwe uitgave</Button>} /> : (
        <Table>
          <thead><tr><Th>Datum</Th><Th>Leverancier</Th><Th className="hidden md:table-cell">Categorie</Th><Th className="hidden lg:table-cell">Omschrijving</Th><Th className="hidden sm:table-cell text-right">Btw</Th><Th className="text-right">Totaal</Th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-panel2/60" onClick={() => setEdit({ row: r })}>
              <Td>{fdate(r.date)}</Td><Td className="font-medium">{r.supplier_name ?? "—"}{r.receipt_path && <Badge className="ml-2">bon</Badge>}</Td>
              <Td className="hidden md:table-cell">{EXPENSE_CATEGORIES[r.category]}</Td><Td className="hidden max-w-xs truncate lg:table-cell">{r.description}</Td>
              <Td className="num hidden text-right sm:table-cell">{formatEUR(r.vat_amount)}</Td><Td className="num text-right font-medium">{formatEUR(r.amount_incl)}</Td>
            </tr>))}</tbody>
        </Table>)}
      <ExpenseModal open={!!edit} onClose={() => setEdit(null)} expense={edit?.row ?? null} suppliers={suppliers.rows} onSaved={reload} />
    </>
  );
}
