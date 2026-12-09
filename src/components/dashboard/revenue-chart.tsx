"use client";
import { Bar, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { D } from "@/lib/core/money";
import { isBooked, sign } from "@/lib/reports";
import type { Row } from "@/lib/types";

/** Laatste 12 maanden: omzet excl. btw, uitgaven excl. btw en ontvangen betalingen. */
export function RevenueChart({ invoices, expenses, payments }: { invoices: Row[]; expenses: Row[]; payments: Row[] }) {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  const data = months.map((m) => ({
    month: new Date(m + "-01T00:00:00").toLocaleDateString("nl-BE", { month: "short" }),
    omzet: invoices.filter((i) => isBooked(i) && i.issue_date?.startsWith(m)).reduce((a, i) => a.plus(D(i.total_excl).mul(sign(i))), D(0)).toNumber(),
    uitgaven: expenses.filter((e) => e.status !== "draft" && e.date?.startsWith(m)).reduce((a, e) => a.plus(D(e.amount_excl)), D(0)).toNumber(),
    ontvangen: payments.filter((p) => p.date?.startsWith(m)).reduce((a, p) => a.plus(D(p.amount)), D(0)).toNumber(),
  }));
  const eur = (v: number) => new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 12, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={eur} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} width={70} />
          <Tooltip formatter={(v) => eur(Number(v))} contentStyle={{ background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="omzet" name="Omzet" fill="var(--brand)" radius={[4, 4, 0, 0]} />
          <Bar dataKey="uitgaven" name="Uitgaven" fill="#94a3b8" radius={[4, 4, 0, 0]} />
          <Line dataKey="ontvangen" name="Ontvangen" stroke="#f59e0b" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
