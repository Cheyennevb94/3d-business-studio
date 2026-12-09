"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Plus, AlertTriangle } from "lucide-react";
import { useList, updateRow } from "@/lib/data";
import { useApp } from "@/lib/app-context";
import type { Row } from "@/lib/types";
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, toast } from "@/components/ui";
import { JobModal } from "@/components/job-modal";
import { formatNum } from "@/lib/core/money";

const JOB_STATUS: Record<string, { label: string; tone: string }> = {
  planned: { label: "Gepland", tone: "blue" }, printing: { label: "Bezig", tone: "violet" }, done: { label: "Klaar", tone: "green" }, failed: { label: "Mislukt", tone: "red" }, cancelled: { label: "Geannuleerd", tone: "gray" },
};
const DAY = 86400000;

export default function Planning() {
  const { canWrite } = useApp();
  const [week, setWeek] = useState(0);
  const start = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + week * 7); return d; }, [week]);
  const end = new Date(start.getTime() + 7 * DAY);
  const printers = useList("printers", { order: [["sort", true], ["name", true]] });
  const spools = useList("filament_spools", { filters: [["archived", "eq", false]], realtime: false });
  const jobs = useList("print_jobs", { order: [["planned_start", true]] });
  const orders = useList("orders", { select: "id,number,title,status,due_date,printer_id,print_minutes,priority", filters: [["status", "in", ["ready_to_print", "awaiting_payment", "awaiting_approval", "new", "quoted"]]] });
  const [plan, setPlan] = useState<{ order: Row | null } | null>(null);
  const [sel, setSel] = useState<Row | null>(null);

  const weekJobs = jobs.rows.filter((j) => j.planned_start && new Date(j.planned_start) < end && new Date(j.planned_end ?? j.planned_start) > start && j.status !== "cancelled");
  const conflicts = new Set<string>();
  for (const p of printers.rows) {
    const js = jobs.rows.filter((j) => j.printer_id === p.id && j.planned_start && ["planned", "printing"].includes(j.status)).sort((a, b) => a.planned_start.localeCompare(b.planned_start));
    for (let i = 1; i < js.length; i++) if (new Date(js[i].planned_start) < new Date(js[i - 1].planned_end)) { conflicts.add(js[i].id); conflicts.add(js[i - 1].id); }
  }
  const planned = new Set(jobs.rows.filter((j) => j.order_id && j.status !== "cancelled").map((j) => j.order_id));
  const queue = orders.rows.filter((o) => !planned.has(o.id)).sort((a, b) => (a.status === "ready_to_print" ? -1 : 1) - (b.status === "ready_to_print" ? -1 : 1) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.priority - b.priority);

  const pct = (t: number) => Math.max(0, Math.min(100, ((t - start.getTime()) / (7 * DAY)) * 100));
  const setStatus = async (j: Row, status: string) => {
    const patch: Record<string, string> = { status };
    if (status === "done") patch.completed_at = new Date().toISOString();
    const ok = await updateRow("print_jobs", j.id, patch);
    if (ok) { toast.ok(status === "done" ? "Klaar gemeld. Filament en printuren zijn bijgewerkt." : "Status bijgewerkt."); jobs.reload(); setSel(null); }
  };

  return (
    <>
      <PageHeader title="Productieplanning" subtitle="Printopdrachten per printer"
        actions={<>{canWrite && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setPlan({ order: null })}>Printopdracht</Button>}</>} />
      {conflicts.size > 0 && <div className="mb-4"><Notice tone="warn" title="Overlappende planning">{conflicts.size} printopdrachten overlappen op dezelfde printer. Klik een opdracht aan om ze te herplannen.</Notice></div>}
      <Card padded={false} title={<div className="flex items-center gap-2"><Button size="sm" variant="ghost" aria-label="Vorige week" icon={<ChevronLeft className="size-4" />} onClick={() => setWeek(week - 1)} /><span className="text-sm">{start.toLocaleDateString("nl-BE")} – {new Date(end.getTime() - DAY).toLocaleDateString("nl-BE")}</span><Button size="sm" variant="ghost" aria-label="Volgende week" icon={<ChevronRight className="size-4" />} onClick={() => setWeek(week + 1)} />{week !== 0 && <Button size="sm" onClick={() => setWeek(0)}>Vandaag</Button>}</div>}>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-[140px_1fr] border-b border-line text-xs text-muted">
              <div className="px-3 py-2">Printer</div>
              <div className="grid grid-cols-7">{Array.from({ length: 7 }, (_, i) => { const d = new Date(start.getTime() + i * DAY); const isToday = d.toDateString() === new Date().toDateString(); return <div key={i} className={`border-l border-line px-2 py-2 ${isToday ? "font-semibold text-brand" : ""}`}>{d.toLocaleDateString("nl-BE", { weekday: "short", day: "numeric", month: "numeric" })}</div>; })}</div>
            </div>
            {printers.rows.map((p) => (
              <div key={p.id} className="grid grid-cols-[140px_1fr] border-b border-line/70">
                <Link href={`/printers/${p.id}`} className="flex items-center gap-2 px-3 py-3 text-sm font-medium hover:text-brand"><span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} /><span className="truncate">{p.name}</span></Link>
                <div className="relative h-14">
                  <div className="absolute inset-0 grid grid-cols-7">{Array.from({ length: 7 }, (_, i) => <div key={i} className="border-l border-line/60" />)}</div>
                  {week === 0 && <div className="absolute inset-y-0 w-px bg-red-500" style={{ left: `${pct(Date.now())}%` }} />}
                  {weekJobs.filter((j) => j.printer_id === p.id).map((j) => {
                    const a = pct(new Date(j.planned_start).getTime()), b = pct(new Date(j.planned_end ?? j.planned_start).getTime());
                    return (
                      <button key={j.id} onClick={() => setSel(j)} title={j.title}
                        className={`absolute top-2 h-10 overflow-hidden rounded-md px-1.5 text-left text-[11px] leading-tight text-white shadow-sm ${conflicts.has(j.id) ? "ring-2 ring-amber-400" : ""} ${j.status === "done" ? "opacity-50" : ""} ${j.status === "failed" ? "bg-red-500" : ""}`}
                        style={{ left: `${a}%`, width: `${Math.max(b - a, 1.2)}%`, background: j.status === "failed" ? undefined : p.color }}>
                        <div className="truncate font-medium">{j.title}</div><div className="truncate opacity-90">{new Date(j.planned_start).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })} · {formatNum((j.minutes ?? 0) / 60, 1)} u</div>
                      </button>);
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Wachtrij (nog niet ingepland)" padded={false}>
          {!queue.length ? <div className="p-4"><Empty icon={<CalendarClock className="size-7" />} title="Niets in de wachtrij" text="Bestellingen die klaar zijn om te printen verschijnen hier." /></div> : (
            <ul className="divide-y divide-line text-sm">{queue.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <Link href={`/bestellingen/${o.id}`} className="min-w-0"><div className="truncate font-medium">{o.number} {o.title}</div><div className="text-xs text-muted">{o.due_date ? `Deadline ${new Date(o.due_date).toLocaleDateString("nl-BE")}` : "Geen deadline"}{o.print_minutes ? ` · ${formatNum(o.print_minutes / 60, 1)} u` : ""}</div></Link>
                <div className="flex items-center gap-2">{o.status === "ready_to_print" ? <Badge tone="blue">Klaar om te printen</Badge> : <Badge>Nog niet klaar</Badge>}{canWrite && <Button size="sm" onClick={() => setPlan({ order: o })}>Plannen</Button>}</div>
              </li>))}</ul>)}
        </Card>
        <Card title="Komende printopdrachten" padded={false}>
          <ul className="divide-y divide-line text-sm">{jobs.rows.filter((j) => ["planned", "printing"].includes(j.status)).slice(0, 10).map((j) => (
            <li key={j.id}><button onClick={() => setSel(j)} className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-panel2/60">
              <span className="min-w-0"><span className="block truncate font-medium">{j.title}</span><span className="text-xs text-muted">{printers.rows.find((p) => p.id === j.printer_id)?.name} · {j.planned_start ? new Date(j.planned_start).toLocaleString("nl-BE", { dateStyle: "short", timeStyle: "short" }) : "—"}</span></span>
              <span className="flex items-center gap-1">{conflicts.has(j.id) && <AlertTriangle className="size-4 text-amber-500" />}<Badge tone={JOB_STATUS[j.status].tone}>{JOB_STATUS[j.status].label}</Badge></span>
            </button></li>))}
            {!jobs.rows.some((j) => ["planned", "printing"].includes(j.status)) && <li className="px-4 py-6 text-center text-muted">Geen geplande opdrachten</li>}</ul>
        </Card>
      </div>

      {plan && <JobModal open onClose={() => setPlan(null)} order={plan.order} printers={printers.rows} spools={spools.rows} onSaved={() => { jobs.reload(); orders.reload(); }} />}
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel?.title ?? "Printopdracht"} footer={sel && canWrite && ["planned", "printing"].includes(sel.status) ? <>
        <Button onClick={() => setStatus(sel, "cancelled")}>Annuleren</Button>
        <Button onClick={() => setStatus(sel, "failed")}>Mislukt</Button>
        {sel.status === "planned" && <Button onClick={() => setStatus(sel, "printing")}>Start</Button>}
        <Button variant="primary" onClick={() => setStatus(sel, "done")}>Klaar</Button></> : undefined}>
        {sel && <div className="space-y-2 text-sm">
          <p><Badge tone={JOB_STATUS[sel.status].tone}>{JOB_STATUS[sel.status].label}</Badge> {conflicts.has(sel.id) && <Badge tone="amber">Overlapt</Badge>}</p>
          <p>Printer: {printers.rows.find((p) => p.id === sel.printer_id)?.name ?? "—"}</p>
          <p>Gepland: {sel.planned_start ? new Date(sel.planned_start).toLocaleString("nl-BE") : "—"} – {sel.planned_end ? new Date(sel.planned_end).toLocaleString("nl-BE") : "—"} ({formatNum((sel.minutes ?? 0) / 60, 1)} u)</p>
          <p>Filament: {(sel.filament_usage ?? []).map((u: Row) => { const sp = spools.rows.find((x) => x.id === u.spool_id); return `${u.grams} g ${sp ? `${sp.material} ${sp.color_name ?? ""}` : ""}`; }).join(", ") || "niet opgegeven"}</p>
          {sel.order_id && <p><Link className="text-brand underline" href={`/bestellingen/${sel.order_id}`}>Bestelling openen</Link></p>}
          <p className="text-xs text-muted">Bij ‘Klaar’ wordt het filament van de spoelen afgetrokken en tellen de printuren mee voor onderhoud.</p>
        </div>}
      </Modal>
    </>
  );
}
