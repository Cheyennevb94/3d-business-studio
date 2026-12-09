"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2, Receipt, Printer, CheckCircle2, Loader2, Package } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useAutosave, useRecord, useList, insertRow, deleteRow, updateRow } from "@/lib/data";
import { ORDER_STATUS, customerSnapshot, type Row } from "@/lib/types";
import { Badge, Button, Card, Field, Input, Modal, PageHeader, SaveIndicator, Select, Table, Td, Textarea, Th, toast } from "@/components/ui";
import { CustomerPicker, ProductPicker } from "@/components/docs/pickers";
import { formatEUR, formatNum } from "@/lib/core/money";
import { dueDateFor } from "@/lib/documents";
import { supabaseBrowser } from "@/lib/supabase/client";
import { JobModal } from "@/components/job-modal";

const JOB_STATUS: Record<string, { label: string; tone: string }> = { planned: { label: "Gepland", tone: "blue" }, printing: { label: "Aan het printen", tone: "violet" }, done: { label: "Klaar", tone: "green" }, failed: { label: "Mislukt", tone: "red" }, cancelled: { label: "Geannuleerd", tone: "gray" } };

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const org = useOrg();
  const router = useRouter();
  const { row: o, setRow, loading, reload } = useRecord("orders", id);
  const { update, state } = useAutosave("orders", o, setRow as (r: Row) => void);
  const items = useList("order_items", { filters: [["order_id", "eq", id]], order: [["created_at", true]] });
  const jobs = useList("print_jobs", { filters: [["order_id", "eq", id]], order: [["planned_start", true]] });
  const printers = useList("printers", { order: [["sort", true]] });
  const spools = useList("filament_spools", { filters: [["archived", "eq", false]] });
  const [pick, setPick] = useState(false);
  const [jobOpen, setJobOpen] = useState(false);
  if (loading || !o) return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;

  async function setJobStatus(j: Row, status: string) {
    if (status === "done" && !j.filament_usage?.length) toast.info("Geen filamentrol gekoppeld: voorraad wordt niet bijgewerkt.");
    await updateRow("print_jobs", j.id, { status });
    if (status === "printing") { await updateRow("printers", j.printer_id, { status: "printing" }); if (["ready_to_print", "awaiting_payment"].includes(o!.status)) update({ status: "printing" }); }
    if (status === "done" || status === "failed") await updateRow("printers", j.printer_id, { status: "available" });
    jobs.reload(); spools.reload();
    if (status === "done") toast.ok("Printopdracht afgerond. Filament en printuren bijgewerkt.");
  }

  return (
    <>
      <div className="mb-2"><Link href="/bestellingen" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Bestellingen</Link></div>
      <PageHeader title={<span className="flex items-center gap-2">{o.number}<Badge tone={ORDER_STATUS.find((s) => s.value === o.status)?.tone}>{ORDER_STATUS.find((s) => s.value === o.status)?.label}</Badge>{o.source === "etsy" && <Badge tone="amber">Etsy</Badge>}</span>} subtitle={<SaveIndicator state={state} />} actions={<>
        {o.invoice_id ? <Link href={`/facturen/${o.invoice_id}`}><Button icon={<Receipt className="size-4" />}>Factuur bekijken</Button></Link> : (
          <Button variant="primary" icon={<Receipt className="size-4" />} onClick={async () => {
            const sb = supabaseBrowser();
            let snap = null;
            if (o.customer_id) { const { data: c } = await sb.from("customers").select("*").eq("id", o.customer_id).single(); if (c) snap = customerSnapshot(c); }
            const inv = await insertRow("invoices", org.id, { customer_id: o.customer_id, customer_snapshot: snap, order_id: o.id, price_mode: "excl", due_date: dueDateFor(org), payable: 0, template: org.invoice_template, quote_id: o.quote_id });
            if (!inv) return;
            if (items.rows.length) await sb.from("invoice_lines").insert(items.rows.map((it, i) => ({ org_id: org.id, invoice_id: inv.id, position: i, product_id: it.product_id, name: it.name, description: it.personalization, quantity: it.quantity, unit_price: it.unit_price, vat_rate: it.vat_rate })));
            await updateRow("orders", o.id, { invoice_id: inv.id });
            router.push(`/facturen/${inv.id}`);
          }}>Factuur maken</Button>
        )}
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (confirm("Bestelling verwijderen?") && (await deleteRow("orders", o.id))) router.push("/bestellingen"); }}>Verwijderen</Button>
      </>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Card title="Bestelling">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Titel" className="sm:col-span-2"><Input value={o.title ?? ""} onChange={(e) => update({ title: e.target.value })} /></Field>
              <Field label="Klant" className="sm:col-span-2"><CustomerPicker value={o.customer_id} onSelect={(c) => update({ customer_id: c.id })} /></Field>
              <Field label="Status"><Select value={o.status} onChange={(e) => update({ status: e.target.value, ...(e.target.value === "shipped" && !o.shipped_at ? { shipped_at: new Date().toISOString() } : {}) })}>{ORDER_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></Field>
              <Field label="Leverdatum"><Input type="date" value={o.due_date ?? ""} onChange={(e) => update({ due_date: e.target.value || null })} /></Field>
              <Field label="Prioriteit"><Select value={String(o.priority)} onChange={(e) => update({ priority: Number(e.target.value) })}><option value="1">Hoog</option><option value="2">Normaal</option><option value="3">Laag</option></Select></Field>
              <Field label="Betaalstatus"><Select value={o.payment_status} onChange={(e) => update({ payment_status: e.target.value })}><option value="unpaid">Niet betaald</option><option value="partial">Deels betaald</option><option value="paid">Betaald</option><option value="refunded">Terugbetaald</option></Select></Field>
              <Field label="Toegewezen printer"><Select value={o.printer_id ?? ""} onChange={(e) => update({ printer_id: e.target.value || null })}><option value="">—</option>{printers.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
              <Field label="Totale printduur (min)"><Input type="number" value={o.print_minutes ?? ""} onChange={(e) => update({ print_minutes: e.target.value ? Number(e.target.value) : null })} /></Field>
              <Field label="Personalisatie" className="sm:col-span-2"><Textarea value={o.personalization ?? ""} onChange={(e) => update({ personalization: e.target.value })} placeholder="Naam, tekst, kleurkeuze, lettertype…" /></Field>
              <Field label="Notities" className="sm:col-span-2"><Textarea value={o.notes ?? ""} onChange={(e) => update({ notes: e.target.value })} /></Field>
            </div>
          </Card>
          <Card title="Producten" padded={false} actions={<><Button size="sm" icon={<Package className="size-4" />} onClick={() => setPick(true)}>Product</Button><Button size="sm" icon={<Plus className="size-4" />} onClick={async () => { await insertRow("order_items", org.id, { order_id: o.id, name: "Artikel", quantity: 1 }); items.reload(); }}>Lijn</Button></>}>
            <Table className="rounded-none border-0"><thead><tr><Th>Product</Th><Th>Aantal</Th><Th>Prijs excl.</Th><Th>Personalisatie / materiaal</Th><Th></Th></tr></thead>
              <tbody>{items.rows.map((it) => (
                <tr key={it.id}>
                  <Td><Input className="h-8" defaultValue={it.name} onBlur={(e) => updateRow("order_items", it.id, { name: e.target.value })} /></Td>
                  <Td className="w-20"><Input className="h-8" type="number" defaultValue={it.quantity} onBlur={(e) => updateRow("order_items", it.id, { quantity: e.target.value })} /></Td>
                  <Td className="w-28"><Input className="h-8" type="number" step="0.01" defaultValue={it.unit_price} onBlur={(e) => updateRow("order_items", it.id, { unit_price: e.target.value })} /></Td>
                  <Td><Input className="h-8" defaultValue={it.personalization ?? ""} onBlur={(e) => updateRow("order_items", it.id, { personalization: e.target.value })} /></Td>
                  <Td><button className="text-muted hover:text-red-500" onClick={async () => { await deleteRow("order_items", it.id); items.reload(); }}><Trash2 className="size-4" /></button></Td>
                </tr>))}
                {!items.rows.length && <tr><Td colSpan={5} className="text-center text-muted">Nog geen producten.</Td></tr>}</tbody></Table>
          </Card>
          <Card title="Printopdrachten" padded={false} actions={<Button size="sm" icon={<Printer className="size-4" />} onClick={() => setJobOpen(true)}>Opdracht plannen</Button>}>
            <Table className="rounded-none border-0"><thead><tr><Th>Opdracht</Th><Th>Printer</Th><Th>Start</Th><Th>Duur</Th><Th>Filament</Th><Th>Status</Th></tr></thead>
              <tbody>{jobs.rows.map((j) => (
                <tr key={j.id}>
                  <Td>{j.title}</Td><Td>{printers.rows.find((p) => p.id === j.printer_id)?.name ?? "—"}</Td>
                  <Td className="text-xs">{j.planned_start ? new Date(j.planned_start).toLocaleString("nl-BE", { dateStyle: "short", timeStyle: "short" }) : "—"}</Td>
                  <Td>{j.minutes ? `${Math.floor(j.minutes / 60)}u${String(j.minutes % 60).padStart(2, "0")}` : "—"}</Td>
                  <Td className="text-xs">{(j.filament_usage ?? []).map((u: any) => { const s = spools.rows.find((x) => x.id === u.spool_id); return `${formatNum(u.grams, 1)} g ${s ? `${s.material} ${s.color_name}` : ""}`; }).join(", ") || "—"}</Td>
                  <Td><Select className="h-8 w-36" value={j.status} disabled={j.status === "done"} onChange={(e) => setJobStatus(j, e.target.value)}>{Object.entries(JOB_STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</Select></Td>
                </tr>))}
                {!jobs.rows.length && <tr><Td colSpan={6} className="text-center text-muted">Nog geen printopdrachten. Plan er een om printer en filamentvoorraad automatisch bij te werken.</Td></tr>}</tbody></Table>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Verzending">
            <div className="grid gap-3">
              <Field label="Vervoerder"><Select value={o.carrier ?? ""} onChange={(e) => update({ carrier: e.target.value || null })}><option value="">—</option>{["bpost", "PostNL", "DPD", "GLS", "DHL", "UPS", "Mondial Relay", "Afhaling"].map((c) => <option key={c}>{c}</option>)}</Select></Field>
              <Field label="Track-and-trace"><Input value={o.tracking_number ?? ""} onChange={(e) => update({ tracking_number: e.target.value })} /></Field>
              {o.tracking_number && o.carrier === "bpost" && <a className="text-sm text-brand underline" target="_blank" rel="noreferrer" href={`https://track.bpost.cloud/btr/web/#/search?itemCode=${encodeURIComponent(o.tracking_number)}&lang=nl`}>Volg zending</a>}
              {o.status !== "shipped" && o.tracking_number && <Button icon={<CheckCircle2 className="size-4" />} onClick={() => update({ status: "shipped", shipped_at: new Date().toISOString() })}>Markeer als verzonden</Button>}
              {o.source === "etsy" && o.etsy_receipt_id && o.tracking_number && o.carrier && <Button onClick={async () => {
                if (!confirm("Trackingcode naar Etsy sturen? De koper krijgt dan een verzendmelding van Etsy.")) return;
                const res = await fetch("/api/etsy/tracking", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: org.id, orderId: o.id }) });
                const j = await res.json(); if (!res.ok) return toast.error(j.error);
                toast.ok("Tracking doorgegeven aan Etsy."); reload();
              }}>Tracking naar Etsy sturen</Button>}
              {o.shipped_at && <p className="text-xs text-muted">Verzonden op {new Date(o.shipped_at).toLocaleDateString("nl-BE")}</p>}
            </div>
          </Card>
          <Card title="Bedragen">
            <div className="grid gap-3">
              <Field label="Totaal incl. btw (€)"><Input type="number" step="0.01" value={o.total_incl ?? ""} onChange={(e) => update({ total_incl: e.target.value || 0 })} /></Field>
              {o.source === "etsy" && <div className="text-sm">Etsy-kosten: <span className="num">{formatEUR(o.etsy_fees)}</span></div>}
            </div>
          </Card>
        </div>
      </div>
      <ProductPicker open={pick} onClose={() => setPick(false)} onPick={async (p) => { await insertRow("order_items", org.id, { order_id: o.id, product_id: p.id, name: p.name, quantity: 1, unit_price: p.sale_price, vat_rate: p.vat_rate }); items.reload(); if (p.print_minutes && !o.print_minutes) update({ print_minutes: p.print_minutes }); }} />
      <JobModal open={jobOpen} onClose={() => setJobOpen(false)} order={o} printers={printers.rows} spools={spools.rows} onSaved={() => jobs.reload()} />
    </>
  );
}

