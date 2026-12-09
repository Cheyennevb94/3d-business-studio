"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Package } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useList } from "@/lib/data";
import { Badge, Button, Card, Notice, PageHeader, Select, Stat, Table, Td, Th } from "@/components/ui";
import { D, formatEUR, formatNum, r2 } from "@/lib/core/money";
import { periodFor, inPeriod, salesTotals, expenseTotals, costOfSales, isOpen, isOverdue, outstanding, isBooked, sign, type PeriodKind } from "@/lib/reports";
import { ORDER_STATUS, customerName } from "@/lib/types";
import { RevenueChart } from "@/components/dashboard/revenue-chart";

const KINDS: { value: PeriodKind; label: string }[] = [
  { value: "day", label: "Dag" }, { value: "week", label: "Week" }, { value: "month", label: "Maand" }, { value: "quarter", label: "Kwartaal" }, { value: "year", label: "Jaar" },
];

export default function Dashboard() {
  const { org } = useApp();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [offset, setOffset] = useState(0);
  const p = periodFor(kind, new Date(), offset);
  const year = periodFor("year");
  const inv = useList("invoices", { select: "id,doc_type,status,number,issue_date,due_date,customer_snapshot,total_excl,total_vat,total_incl,payable,amount_paid,vat_breakdown,source,marketplace_vat", order: [["issue_date", false]] });
  const lines = useList("invoice_lines", { select: "invoice_id,product_id,name,quantity,net,cost_price", realtime: false, limit: 5000 });
  const exp = useList("expenses", { select: "id,date,category,amount_excl,vat_amount,amount_incl,status" });
  const pays = useList("payments", { select: "id,date,amount,method" });
  const orders = useList("orders", { select: "id,number,title,status,due_date,source,total_incl,etsy_fees" });
  const jobs = useList("print_jobs", { select: "id,printer_id,planned_start,planned_end,minutes,status,filament_usage,completed_at" });
  const printers = useList("printers", { select: "id,name,status,color,total_print_hours,last_maintenance_hours,maintenance_interval_hours", order: [["sort", true]] });
  const spools = useList("filament_spools", { select: "id,material,color_name,brand,remaining_g,low_stock_g,archived,weight_g,purchase_price" });
  const items = useList("inventory_items", { select: "id,name,quantity,min_quantity,kind,unit_cost" });

  const s = useMemo(() => {
    const invP = inv.rows.filter((i) => inPeriod(i.issue_date, p));
    const sales = salesTotals(invP);
    const expT = expenseTotals(exp.rows.filter((e) => inPeriod(e.date, p)));
    const byId = new Map(invP.map((i) => [i.id, i]));
    const cos = costOfSales(lines.rows.filter((l) => byId.has(l.invoice_id)), byId);
    const cash = r2(pays.rows.filter((x) => inPeriod(x.date, p)).reduce((a, x) => a.plus(D(x.amount)), D(0)));
    const open = inv.rows.filter((i) => isOpen(i));
    const overdue = inv.rows.filter((i) => isOverdue(i));
    const etsy = salesTotals(invP.filter((i) => i.source === "etsy"));
    // top producten op omzet excl. btw
    const top = new Map<string, { name: string; qty: ReturnType<typeof D>; net: ReturnType<typeof D> }>();
    for (const l of lines.rows) {
      const i = byId.get(l.invoice_id); if (!i || !isBooked(i)) continue;
      const k = l.product_id ?? l.name; const cur = top.get(k) ?? { name: l.name, qty: D(0), net: D(0) };
      cur.qty = cur.qty.plus(D(l.quantity).mul(sign(i))); cur.net = cur.net.plus(D(l.net).mul(sign(i))); top.set(k, cur);
    }
    const jobsP = jobs.rows.filter((j) => j.status === "done" && inPeriod(j.completed_at ?? j.planned_end, p));
    const grams = jobsP.reduce((a, j) => a.plus((j.filament_usage ?? []).reduce((b: ReturnType<typeof D>, u: { grams: number }) => b.plus(D(u.grams)), D(0))), D(0));
    const hours = jobsP.reduce((a, j) => a.plus(D(j.minutes ?? 0).div(60)), D(0));
    const daysInP = (new Date(p.to).getTime() - new Date(p.from).getTime()) / 86400000 + 1;
    const capacity = D(daysInP * 24 * Math.max(printers.rows.length, 1));
    return {
      sales, expT, cos, cash, open, overdue, etsy, grams, hours, occupancy: capacity.gt(0) ? hours.div(capacity).mul(100) : D(0),
      openSum: open.reduce((a, i) => a.plus(outstanding(i)), D(0)), overdueSum: overdue.reduce((a, i) => a.plus(outstanding(i)), D(0)),
      gross: sales.excl.minus(cos.cost), net: sales.excl.minus(expT.excl),
      top: [...top.values()].sort((a, b) => b.net.cmp(a.net)).slice(0, 6),
      ytd: salesTotals(inv.rows.filter((i) => inPeriod(i.issue_date, year))),
    };
  }, [inv.rows, lines.rows, exp.rows, pays.rows, jobs.rows, printers.rows.length, p, year]);

  const auto = org?.automations ?? {};
  const maint = auto.maintenance_warnings === false ? [] : printers.rows.filter((x) => D(x.maintenance_interval_hours).gt(0) && D(x.total_print_hours).minus(D(x.last_maintenance_hours)).gte(D(x.maintenance_interval_hours)));
  const lowSpools = auto.low_stock_warnings === false ? [] : spools.rows.filter((x) => !x.archived && D(x.remaining_g).lte(D(x.low_stock_g)));
  const lowItems = auto.low_stock_warnings === false ? [] : items.rows.filter((x) => D(x.min_quantity).gt(0) && D(x.quantity).lte(D(x.min_quantity)));
  const activeOrders = orders.rows.filter((o) => !["delivered", "cancelled", "shipped"].includes(o.status));
  const franchise = org?.vat_regime === "franchise";
  const nearThreshold = franchise && s.ytd.excl.gte(20000);

  return (
    <>
      <PageHeader title={`Welkom${org?.owner_name ? `, ${org.owner_name.split(" ")[0]}` : ""}`} subtitle={org?.name}
        actions={<div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Vorige" onClick={() => setOffset(offset - 1)} icon={<ChevronLeft className="size-4" />} />
          <Select value={kind} onChange={(e) => { setKind(e.target.value as PeriodKind); setOffset(0); }} className="w-32">{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select>
          <Button size="sm" variant="ghost" aria-label="Volgende" onClick={() => setOffset(offset + 1)} icon={<ChevronRight className="size-4" />} />
        </div>} />
      <p className="-mt-3 mb-4 text-sm font-medium capitalize text-muted">{p.label}</p>
      {nearThreshold && <div className="mb-4"><Notice tone="warn" title="Drempel vrijstellingsregeling">Je omzet dit jaar is {formatEUR(s.ytd.excl)}. De drempel van de vrijstellingsregeling voor kleine ondernemingen is € 25.000. Bespreek tijdig met je boekhouder wanneer je moet overschakelen.</Notice></div>}

      {maint.length > 0 && <div className="mb-4"><Notice tone="warn" title="Onderhoud nodig">{maint.map((x) => x.name).join(", ")}: het onderhoudsinterval is bereikt. Registreer het onderhoud bij de printer.</Notice></div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Omzet (excl. btw)" value={formatEUR(s.sales.excl)} sub="Gefactureerd in deze periode" />
        <Stat label="Brutowinst" value={formatEUR(s.gross)} sub={s.cos.unknown ? `${s.cos.unknown} lijnen zonder kostprijs` : "Omzet − kostprijs verkochte goederen"} tone={s.gross.lt(0) ? "down" : undefined} />
        <Stat label="Uitgaven (excl. btw)" value={formatEUR(s.expT.excl)} />
        <Stat label="Resultaat" value={formatEUR(s.net)} sub="Omzet − uitgaven (geen afschrijvingen)" tone={s.net.lt(0) ? "down" : "up"} />
        <Stat label="Ontvangen (cashflow in)" value={formatEUR(s.cash)} sub="Geregistreerde betalingen" />
        <Stat label="Openstaand" value={formatEUR(s.openSum)} sub={`${s.open.length} facturen`} />
        <Stat label="Vervallen" value={formatEUR(s.overdueSum)} sub={`${s.overdue.length} facturen`} tone={s.overdue.length ? "warn" : undefined} />
        <Stat label={franchise ? "Btw (vrijgesteld)" : "Te betalen btw (verkoop)"} value={formatEUR(s.sales.vat)} sub={franchise ? "Vrijstellingsregeling" : `Aftrekbaar op uitgaven: ${formatEUR(s.expT.vat)}`} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Omzet en uitgaven per maand" className="lg:col-span-2">
          <RevenueChart invoices={inv.rows} expenses={exp.rows} payments={pays.rows} />
        </Card>
        <Card title="Etsy vs. direct">
          <div className="space-y-3 text-sm">
            <Row2 a="Etsy (excl. btw)" b={formatEUR(s.etsy.excl)} />
            <Row2 a="Direct (excl. btw)" b={formatEUR(s.sales.excl.minus(s.etsy.excl))} />
            <Row2 a="Door Etsy geïnde btw" b={formatEUR(s.sales.marketplaceVat)} />
            <hr className="border-line" />
            <Row2 a="Filamentverbruik" b={`${formatNum(s.grams.div(1000), 2)} kg`} />
            <Row2 a="Printuren" b={`${formatNum(s.hours, 1)} u`} />
            <Row2 a="Bezetting printers" b={`${formatNum(s.occupancy, 1)} %`} />
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Lopende bestellingen" actions={<Link href="/bestellingen"><Button size="sm" variant="ghost">Alles</Button></Link>} padded={false}>
          <ul className="divide-y divide-line text-sm">
            {activeOrders.slice(0, 7).map((o) => { const st = ORDER_STATUS.find((x) => x.value === o.status); return (
              <li key={o.id}><Link href={`/bestellingen/${o.id}`} className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-panel2/60"><span className="truncate">{o.number} {o.title}</span><Badge tone={st?.tone}>{st?.label}</Badge></Link></li>); })}
            {!activeOrders.length && <li className="px-4 py-6 text-center text-muted">Geen lopende bestellingen</li>}
          </ul>
        </Card>
        {auto.prepare_reminders !== false && <Card title="Vervallen facturen" actions={<Link href="/facturen"><Button size="sm" variant="ghost">Alles</Button></Link>} padded={false}>
          <ul className="divide-y divide-line text-sm">
            {s.overdue.slice(0, 7).map((i) => (
              <li key={i.id}><Link href={`/facturen/${i.id}`} className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-panel2/60"><span className="truncate">{i.number} · {customerName(i.customer_snapshot)}</span><span className="num font-medium text-amber-600">{formatEUR(outstanding(i))}</span></Link></li>))}
            {!s.overdue.length && <li className="px-4 py-6 text-center text-muted">Niets vervallen</li>}
          </ul>
        </Card>}
        {auto.low_stock_warnings !== false && <Card title="Voorraadwaarschuwingen" actions={<Link href="/voorraad"><Button size="sm" variant="ghost">Voorraad</Button></Link>} padded={false}>
          <ul className="divide-y divide-line text-sm">
            {lowSpools.map((x) => <li key={x.id} className="flex items-center justify-between px-4 py-2.5"><span className="flex items-center gap-2"><AlertTriangle className="size-4 text-amber-500" />{x.material} {x.color_name} {x.brand && <span className="text-muted">({x.brand})</span>}</span><span className="num">{formatNum(x.remaining_g, 0)} g</span></li>)}
            {lowItems.map((x) => <li key={x.id} className="flex items-center justify-between px-4 py-2.5"><span className="flex items-center gap-2"><Package className="size-4 text-amber-500" />{x.name}</span><span className="num">{formatNum(x.quantity, 0)}</span></li>)}
            {!lowSpools.length && !lowItems.length && <li className="px-4 py-6 text-center text-muted">Alles op voorraad</li>}
          </ul>
        </Card>}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Best verkochte producten" padded={false}>
          <Table><thead><tr><Th>Product</Th><Th className="text-right">Aantal</Th><Th className="text-right">Omzet</Th></tr></thead>
            <tbody>{s.top.map((t) => <tr key={t.name}><Td>{t.name}</Td><Td className="num text-right">{formatNum(t.qty, 0)}</Td><Td className="num text-right">{formatEUR(t.net)}</Td></tr>)}
              {!s.top.length && <tr><Td colSpan={3} className="py-6 text-center text-muted">Nog geen verkopen in deze periode</Td></tr>}</tbody></Table>
        </Card>
        <Card title="Printers">
          <div className="grid grid-cols-2 gap-3">
            {printers.rows.map((pr) => { const running = jobs.rows.find((j) => j.printer_id === pr.id && j.status === "printing"); return (
              <Link key={pr.id} href={`/printers/${pr.id}`} className="rounded-lg border border-line p-3 hover:bg-panel2/60">
                <div className="flex items-center gap-2 text-sm font-medium"><span className="size-2.5 rounded-full" style={{ background: pr.color }} />{pr.name}</div>
                <div className="mt-1 text-xs text-muted">{running ? `Print tot ${running.planned_end ? new Date(running.planned_end).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" }) : "?"}` : ({ available: "Beschikbaar", printing: "Aan het printen", maintenance: "Onderhoud", offline: "Offline" } as Record<string, string>)[pr.status]}</div>
              </Link>); })}
          </div>
        </Card>
      </div>
      <p className="mt-6 text-xs text-muted">Omzet = gefactureerd bedrag excl. btw (creditnota&apos;s afgetrokken, pro-forma niet meegeteld). Cashflow = werkelijk ontvangen betalingen. Brutowinst gebruikt de kostprijs die op factuurlijnen is vastgelegd. Dit is een beheersoverzicht, geen boekhouding.</p>
    </>
  );
}
function Row2({ a, b }: { a: string; b: string }) { return <div className="flex justify-between"><span className="text-muted">{a}</span><span className="num font-medium">{b}</span></div>; }
