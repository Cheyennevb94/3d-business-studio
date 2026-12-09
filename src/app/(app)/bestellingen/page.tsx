"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, ChevronLeft, ChevronRight, Truck, CalendarDays, Printer } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useList, insertRow, nextNumber, updateRow } from "@/lib/data";
import { ORDER_STATUS, customerName } from "@/lib/types";
import { Badge, Button, PageHeader, Tabs, cn } from "@/components/ui";
import { ListToolbar, fdate, today } from "@/components/list-tools";
import { formatEUR } from "@/lib/core/money";

function Inner() {
  const org = useOrg();
  const router = useRouter();
  const params = useSearchParams();
  const { rows, setRows } = useList("orders", { order: [["priority", true], ["due_date", true]] });
  const customers = useList("customers", {});
  const printers = useList("printers", { order: [["sort", true]] });
  const [view, setView] = useState<"kanban" | "kalender">("kanban");
  const [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [drag, setDrag] = useState<string | null>(null);

  async function create() {
    const number = await nextNumber(org.id, "O");
    const o = await insertRow("orders", org.id, { number, title: "Nieuwe bestelling", status: "new" });
    if (o) router.push(`/bestellingen/${o.id}`);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.get("nieuw")) create(); }, []);

  const cname = (id: string) => customerName(customers.rows.find((c) => c.id === id));
  const list = rows.filter((r) => !q || `${r.number} ${r.title} ${cname(r.customer_id)} ${r.tracking_number ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const cols = ORDER_STATUS.filter((s) => showDone || !["delivered", "cancelled"].includes(s.value));

  async function move(id: string, status: string) {
    setRows(rows.map((r) => (r.id === id ? { ...r, status } : r)));
    await updateRow("orders", id, { status, ...(status === "shipped" ? { shipped_at: new Date().toISOString() } : {}) });
  }

  const days = useMemo(() => {
    const first = new Date(month); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  }, [month]);

  return (
    <>
      <PageHeader title="Bestellingen" subtitle="Van aanvraag tot levering." actions={<>
        <Tabs value={view} onChange={setView} tabs={[{ value: "kanban", label: "Kanban" }, { value: "kalender", label: "Kalender" }]} />
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>Nieuwe bestelling</Button>
      </>} />
      <ListToolbar q={q} setQ={setQ} />
      {view === "kanban" ? (
        <>
          <label className="mb-3 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />Afgeleverd en geannuleerd tonen</label>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
            {cols.map((col) => {
              const items = list.filter((r) => r.status === col.value);
              return (
                <div key={col.value} className="flex w-72 shrink-0 flex-col rounded-xl bg-panel2/70 p-2" onDragOver={(e) => e.preventDefault()} onDrop={() => drag && move(drag, col.value)}>
                  <div className="flex items-center justify-between px-2 py-1.5"><span className="text-sm font-semibold">{col.label}</span><Badge tone={col.tone}>{items.length}</Badge></div>
                  <div className="flex min-h-24 flex-col gap-2">
                    {items.map((o) => {
                      const late = o.due_date && o.due_date < today() && !["shipped", "delivered", "cancelled"].includes(o.status);
                      const pr = printers.rows.find((p) => p.id === o.printer_id);
                      return (
                        <div key={o.id} draggable onDragStart={() => setDrag(o.id)} onDragEnd={() => setDrag(null)} className="cursor-grab rounded-lg border border-line bg-panel p-3 shadow-sm active:cursor-grabbing">
                          <Link href={`/bestellingen/${o.id}`} className="block">
                            <div className="flex items-start justify-between gap-2"><span className="text-sm font-medium leading-tight">{o.title}</span>{o.source === "etsy" && <Badge tone="amber">Etsy</Badge>}</div>
                            <div className="mt-1 text-xs text-muted">{o.number} · {cname(o.customer_id)}</div>
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                              {o.due_date && <span className={cn("inline-flex items-center gap-1", late && "font-semibold text-red-500")}><CalendarDays className="size-3" />{fdate(o.due_date)}</span>}
                              {pr && <span className="inline-flex items-center gap-1"><Printer className="size-3" style={{ color: pr.color }} />{pr.name.replace("Bambu Lab ", "")}</span>}
                              {o.print_minutes ? <span>{Math.floor(o.print_minutes / 60)}u{String(o.print_minutes % 60).padStart(2, "0")}</span> : null}
                              {o.tracking_number && <span className="inline-flex items-center gap-1"><Truck className="size-3" />{o.tracking_number}</span>}
                            </div>
                            {o.personalization && <div className="mt-1.5 truncate rounded bg-violet-500/10 px-1.5 py-0.5 text-[11px] text-violet-700 dark:text-violet-300">✎ {o.personalization}</div>}
                            <div className="mt-2 flex items-center justify-between text-xs"><Badge tone={o.payment_status === "paid" ? "green" : o.payment_status === "partial" ? "amber" : "gray"}>{({ unpaid: "Niet betaald", partial: "Deels betaald", paid: "Betaald", refunded: "Terugbetaald" } as Record<string, string>)[o.payment_status]}</Badge>{Number(o.total_incl) > 0 && <span className="num">{formatEUR(o.total_incl)}</span>}</div>
                          </Link>
                          <select value={o.status} onChange={(e) => move(o.id, e.target.value)} className="mt-2 w-full rounded border border-line bg-panel px-1 py-1 text-xs lg:hidden">{ORDER_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-line bg-panel">
          <div className="flex items-center justify-between border-b border-line p-3">
            <Button size="sm" variant="ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft className="size-4" /></Button>
            <div className="font-semibold capitalize">{month.toLocaleDateString("nl-BE", { month: "long", year: "numeric" })}</div>
            <Button size="sm" variant="ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight className="size-4" /></Button>
          </div>
          <div className="grid grid-cols-7 border-b border-line text-center text-xs font-medium text-muted">{["ma", "di", "wo", "do", "vr", "za", "zo"].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const key = d.toISOString().slice(0, 10);
              const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
              const items = list.filter((o) => o.due_date === local && o.status !== "cancelled");
              return (
                <div key={key} className={cn("min-h-24 border-b border-r border-line p-1.5 text-xs", d.getMonth() !== month.getMonth() && "bg-panel2/50 text-muted")}>
                  <div className={cn("mb-1 font-medium", local === today() && "inline-grid size-6 place-items-center rounded-full bg-brand text-white")}>{d.getDate()}</div>
                  {items.map((o) => <Link key={o.id} href={`/bestellingen/${o.id}`} className="mb-1 block truncate rounded px-1.5 py-0.5" style={{ background: (printers.rows.find((p) => p.id === o.printer_id)?.color ?? "#64748b") + "22" }}>{o.title}</Link>)}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
export default function Orders() { return <Suspense><Inner /></Suspense>; }
