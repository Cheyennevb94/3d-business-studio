"use client";
import { Search } from "lucide-react";
import { Input, Select } from "@/components/ui";
export function ListToolbar({ q, setQ, filters }: { q: string; setQ: (v: string) => void; filters?: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }[] }) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoeken…" className="pl-9" />
      </div>
      {filters?.map((f, i) => (
        <Select key={i} value={f.value} onChange={(e) => f.onChange(e.target.value)} className="sm:w-56">
          {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      ))}
    </div>
  );
}
export const fdate = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("nl-BE") : "—");
export const today = () => new Date().toISOString().slice(0, 10);
