"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Plus } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { insertRow, updateRow } from "@/lib/data";
import type { Row } from "@/lib/types";
import { Button, Field, Input, Modal, Select, toast } from "@/components/ui";
import { formatNum } from "@/lib/core/money";

export function JobModal({ open, onClose, order, printers, spools, onSaved }: { open: boolean; onClose: () => void; order: Row | null; printers: Row[]; spools: Row[]; onSaved: () => void }) {
  const org = useOrg();
  const now = new Date(); now.setMinutes(0, 0, 0); now.setHours(now.getHours() + 1);
  const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [v, setV] = useState<any>({ title: order?.title ?? "", printer_id: order?.printer_id ?? "", start: local(now), minutes: order?.print_minutes ?? 60, usage: [{ spool_id: "", grams: "" }] });
  return (
    <Modal wide open={open} onClose={onClose} title="Printopdracht plannen" footer={<><Button onClick={onClose}>Annuleren</Button><Button variant="primary" onClick={async () => {
      if (!v.printer_id) return toast.error("Kies een printer.");
      const start = new Date(v.start);
      const end = new Date(start.getTime() + Number(v.minutes) * 60000);
      const j = await insertRow("print_jobs", org.id, { order_id: order?.id ?? null, printer_id: v.printer_id, title: v.title || order?.title, planned_start: start.toISOString(), planned_end: end.toISOString(), minutes: Number(v.minutes), filament_usage: v.usage.filter((u: any) => u.spool_id && Number(u.grams) > 0).map((u: any) => ({ spool_id: u.spool_id, grams: Number(u.grams) })) });
      if (j) { if (order && !order.printer_id) await updateRow("orders", order.id, { printer_id: v.printer_id, planned_start: start.toISOString(), planned_end: end.toISOString() }); toast.ok("Ingepland."); onSaved(); onClose(); }
    }}>Inplannen</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Omschrijving" className="sm:col-span-2"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Printer"><Select value={v.printer_id} onChange={(e) => setV({ ...v, printer_id: e.target.value })}><option value="">Kies…</option>{printers.map((p) => <option key={p.id} value={p.id}>{p.name} {p.status !== "available" ? `(${p.status})` : ""}</option>)}</Select></Field>
        <Field label="Start"><Input type="datetime-local" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field>
        <Field label="Duur (minuten)"><Input type="number" value={v.minutes} onChange={(e) => setV({ ...v, minutes: e.target.value })} /></Field>
        <div className="sm:col-span-2">
          <div className="mb-2 text-sm font-medium">Filamentverbruik (wordt afgetrokken bij ‘Klaar’)</div>
          {v.usage.map((u: any, i: number) => (
            <div key={i} className="mb-2 flex gap-2">
              <Select value={u.spool_id} onChange={(e) => setV({ ...v, usage: v.usage.map((x: any, k: number) => (k === i ? { ...x, spool_id: e.target.value } : x)) })}><option value="">Rol kiezen…</option>{spools.map((s) => <option key={s.id} value={s.id}>{s.material} {s.brand} {s.color_name} ({formatNum(s.remaining_g, 0)} g)</option>)}</Select>
              <Input type="number" step="0.1" placeholder="gram" className="w-28" value={u.grams} onChange={(e) => setV({ ...v, usage: v.usage.map((x: any, k: number) => (k === i ? { ...x, grams: e.target.value } : x)) })} />
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setV({ ...v, usage: [...v.usage, { spool_id: "", grams: "" }] })}>Rol toevoegen</Button>
        </div>
      </div>
    </Modal>
  );
}
