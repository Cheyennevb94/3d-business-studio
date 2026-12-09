"use client";
import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2, Loader2 } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useAutosave, useRecord, useList, insertRow, deleteRow, updateRow } from "@/lib/data";
import type { Row } from "@/lib/types";
import { Badge, Button, Card, Field, Input, Modal, PageHeader, SaveIndicator, Select, Table, Td, Textarea, Th, toast } from "@/components/ui";
import { PRINTER_STATUS, machineCostPerHour } from "@/lib/printers";
import { formatEUR, formatNum, D } from "@/lib/core/money";
import { fdate, today } from "@/components/list-tools";

export default function PrinterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const org = useOrg();
  const router = useRouter();
  const { row: p, setRow, loading, reload } = useRecord("printers", id);
  const { update, state } = useAutosave("printers", p, setRow as (r: Row) => void);
  const maint = useList("printer_maintenance", { filters: [["printer_id", "eq", id]], order: [["date", false]] });
  const jobs = useList("print_jobs", { filters: [["printer_id", "eq", id]], order: [["planned_start", false]], limit: 50 });
  const [open, setOpen] = useState(false);
  const [m, setM] = useState({ date: today(), kind: "maintenance", description: "", part_name: "", cost: "" });
  if (loading || !p) return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
  const kwh = Number(org.calc_defaults?.kwh_price ?? 0.3);
  const repairTotal = maint.rows.reduce((a, r) => a.plus(D(r.cost)), D(0));
  const N = (k: string, label: string, hint?: string) => <Field label={label} hint={hint}><Input type="number" step="any" value={p[k] ?? ""} onChange={(e) => update({ [k]: e.target.value === "" ? null : e.target.value })} /></Field>;
  return (
    <>
      <div className="mb-2"><Link href="/printers" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Printers</Link></div>
      <PageHeader title={p.name} subtitle={<SaveIndicator state={state} />} actions={<Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (confirm("Printer verwijderen?") && (await deleteRow("printers", p.id))) router.push("/printers"); }}>Verwijderen</Button>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="space-y-5">
          <Card title="Gegevens">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Naam" className="sm:col-span-3"><Input value={p.name ?? ""} onChange={(e) => update({ name: e.target.value })} /></Field>
              <Field label="Merk"><Input value={p.brand ?? ""} onChange={(e) => update({ brand: e.target.value })} /></Field>
              <Field label="Model"><Input value={p.model ?? ""} onChange={(e) => update({ model: e.target.value })} /></Field>
              <Field label="Serienummer"><Input value={p.serial_number ?? ""} onChange={(e) => update({ serial_number: e.target.value })} /></Field>
              {N("purchase_price", "Aankoopprijs (€)")}
              <Field label="Aankoopdatum"><Input type="date" value={p.purchase_date ?? ""} onChange={(e) => update({ purchase_date: e.target.value || null })} /></Field>
              {N("power_w", "Gem. stroomverbruik (W)", "Meet met een verbruiksmeter tijdens een print.")}
              {N("lifetime_hours", "Afschrijving over (uren)")}
              {N("maintenance_per_hour", "Onderhoudskost per uur (€)")}
              {N("wear_per_hour", "Slijtage onderdelen per uur (€)", "Nozzles, PTFE, platen, riemen…")}
              {N("total_print_hours", "Totale printuren", "Wordt automatisch verhoogd bij afgeronde printopdrachten.")}
              {N("maintenance_interval_hours", "Onderhoudsinterval (uren)")}
              {N("last_maintenance_hours", "Printuren bij laatste onderhoud")}
              <Field label="Status"><Select value={p.status} onChange={(e) => update({ status: e.target.value })}>{Object.entries(PRINTER_STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</Select></Field>
              <Field label="Kleur in planning"><input type="color" value={p.color ?? "#0ea5e9"} onChange={(e) => update({ color: e.target.value })} className="h-10 w-full rounded border border-line" /></Field>
              <Field label="Notities" className="sm:col-span-3"><Textarea value={p.notes ?? ""} onChange={(e) => update({ notes: e.target.value })} /></Field>
            </div>
          </Card>
          <Card title="Onderhoud, onderdelen & reparaties" actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Toevoegen</Button>} padded={false}>
            <Table className="rounded-none border-0"><thead><tr><Th>Datum</Th><Th>Type</Th><Th>Omschrijving</Th><Th className="text-right">Kost</Th><Th></Th></tr></thead>
              <tbody>{maint.rows.map((r) => <tr key={r.id}><Td>{fdate(r.date)}</Td><Td><Badge tone={r.kind === "repair" ? "red" : r.kind === "part" ? "blue" : "green"}>{({ maintenance: "Onderhoud", repair: "Reparatie", part: "Onderdeel" } as Record<string, string>)[r.kind]}</Badge></Td><Td>{[r.part_name, r.description].filter(Boolean).join(" – ")}</Td><Td className="num text-right">{formatEUR(r.cost)}</Td><Td><button onClick={async () => { await deleteRow("printer_maintenance", r.id); maint.reload(); }} className="text-muted hover:text-red-500"><Trash2 className="size-4" /></button></Td></tr>)}
                {!maint.rows.length && <tr><Td colSpan={5} className="text-center text-muted">Nog niets geregistreerd.</Td></tr>}</tbody></Table>
          </Card>
          <Card title="Opdrachten" padded={false}>
            <Table className="rounded-none border-0"><thead><tr><Th>Opdracht</Th><Th>Gepland</Th><Th>Duur</Th><Th>Status</Th></tr></thead>
              <tbody>{jobs.rows.map((j) => <tr key={j.id}><Td>{j.title}</Td><Td>{j.planned_start ? new Date(j.planned_start).toLocaleString("nl-BE", { dateStyle: "short", timeStyle: "short" }) : "—"}</Td><Td>{j.minutes ? `${Math.floor(j.minutes / 60)}u${j.minutes % 60}` : "—"}</Td><Td><Badge>{j.status}</Badge></Td></tr>)}</tbody></Table>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Kosten">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span>Machinekost per printuur</span><span className="num font-semibold">{formatEUR(machineCostPerHour(p, kwh))}</span></div>
              <div className="flex justify-between text-muted"><span>waarvan stroom ({kwh} €/kWh)</span><span className="num">{formatEUR(D(p.power_w).div(1000).mul(kwh))}</span></div>
              <div className="flex justify-between text-muted"><span>waarvan afschrijving</span><span className="num">{formatEUR(D(p.lifetime_hours).gt(0) ? D(p.purchase_price).div(D(p.lifetime_hours)) : 0)}</span></div>
              <div className="flex justify-between border-t border-line pt-2"><span>Onderhoud & reparaties totaal</span><span className="num">{formatEUR(repairTotal)}</span></div>
              <div className="flex justify-between"><span>Sinds laatste onderhoud</span><span className="num">{formatNum(D(p.total_print_hours).minus(D(p.last_maintenance_hours)), 0)} u</span></div>
            </div>
          </Card>
        </div>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Onderhoud registreren" footer={<><Button onClick={() => setOpen(false)}>Annuleren</Button><Button variant="primary" onClick={async () => {
        const r = await insertRow("printer_maintenance", org.id, { printer_id: p.id, date: m.date, kind: m.kind, description: m.description, part_name: m.part_name || null, cost: m.cost || 0, hours_at: p.total_print_hours });
        if (!r) return;
        if (m.kind === "maintenance") await updateRow("printers", p.id, { last_maintenance_hours: p.total_print_hours });
        toast.ok("Geregistreerd."); setOpen(false); maint.reload(); reload();
      }}>Opslaan</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Datum"><Input type="date" value={m.date} onChange={(e) => setM({ ...m, date: e.target.value })} /></Field>
          <Field label="Type"><Select value={m.kind} onChange={(e) => setM({ ...m, kind: e.target.value })}><option value="maintenance">Onderhoud</option><option value="part">Vervangen onderdeel</option><option value="repair">Reparatie</option></Select></Field>
          {m.kind === "part" && <Field label="Onderdeel" className="sm:col-span-2"><Input value={m.part_name} onChange={(e) => setM({ ...m, part_name: e.target.value })} /></Field>}
          <Field label="Omschrijving" className="sm:col-span-2"><Input value={m.description} onChange={(e) => setM({ ...m, description: e.target.value })} /></Field>
          <Field label="Kost (€)"><Input type="number" step="0.01" value={m.cost} onChange={(e) => setM({ ...m, cost: e.target.value })} /></Field>
        </div>
      </Modal>
    </>
  );
}
