"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Printer, Plus, Wrench } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useList, insertRow } from "@/lib/data";
import { Badge, Button, PageHeader } from "@/components/ui";
import { formatEUR, formatNum, D } from "@/lib/core/money";
import { PRINTER_STATUS, machineCostPerHour } from "@/lib/printers";

export default function Printers() {
  const org = useOrg();
  const router = useRouter();
  const { rows } = useList("printers", { order: [["sort", true]] });
  const jobs = useList("print_jobs", { filters: [["status", "in", ["planned", "printing"]]] });
  const kwh = Number(org.calc_defaults?.kwh_price ?? 0.3);
  return (
    <>
      <PageHeader title="Printers" subtitle="Machinekost per uur, printuren, onderhoud en beschikbaarheid." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={async () => { const p = await insertRow("printers", org.id, { name: "Nieuwe printer", sort: rows.length + 1 }); if (p) router.push(`/printers/${p.id}`); }}>Printer toevoegen</Button>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((p) => {
          const since = D(p.total_print_hours).minus(D(p.last_maintenance_hours));
          const due = D(p.maintenance_interval_hours).gt(0) && since.gte(D(p.maintenance_interval_hours));
          const planned = jobs.rows.filter((j) => j.printer_id === p.id).length;
          return (
            <Link key={p.id} href={`/printers/${p.id}`} className="rounded-xl border border-line bg-panel p-4 transition hover:border-brand/50">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3"><div className="grid size-10 place-items-center rounded-lg" style={{ background: (p.color ?? "#0ea5e9") + "22", color: p.color ?? "#0ea5e9" }}><Printer className="size-5" /></div><div><div className="font-semibold">{p.name}</div><div className="text-xs text-muted">{[p.brand, p.model, p.serial_number].filter(Boolean).join(" · ")}</div></div></div>
                <Badge tone={PRINTER_STATUS[p.status]?.tone}>{PRINTER_STATUS[p.status]?.label}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-panel2 p-2"><div className="text-muted">Kost/uur</div><div className="num text-sm font-semibold">{formatEUR(machineCostPerHour(p, kwh))}</div></div>
                <div className="rounded-lg bg-panel2 p-2"><div className="text-muted">Printuren</div><div className="num text-sm font-semibold">{formatNum(p.total_print_hours, 0)}</div></div>
                <div className="rounded-lg bg-panel2 p-2"><div className="text-muted">Gepland</div><div className="num text-sm font-semibold">{planned}</div></div>
              </div>
              {due && <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-amber-600"><Wrench className="size-3.5" />Onderhoud nodig ({formatNum(since, 0)} u sinds laatste)</div>}
              {!Number(p.power_w) && <div className="mt-2 text-xs text-muted">Vul verbruik en aankoopprijs in voor een correcte machinekost.</div>}
            </Link>
          );
        })}
      </div>
    </>
  );
}
