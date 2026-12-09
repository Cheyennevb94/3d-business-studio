"use client";
import { useEffect, useMemo, useState } from "react";
import { Search, UserPlus, Package } from "lucide-react";
import { useList } from "@/lib/data";
import { customerName, type Row } from "@/lib/types";
import { Button, Input, Modal, cn } from "@/components/ui";
import { CustomerForm } from "@/components/customer-form";
import { useOrg } from "@/lib/app-context";
import { formatEUR } from "@/lib/core/money";

export function CustomerPicker({ value, onSelect, disabled }: { value: string | null; onSelect: (c: Row) => void; disabled?: boolean }) {
  const { rows } = useList("customers", { filters: [["archived", "eq", false]], order: [["last_name", true]] });
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const current = rows.find((r) => r.id === value);
  const list = useMemo(() => {
    const s = q.toLowerCase();
    return rows.filter((r) => !s || [customerName(r), r.email, r.customer_number, r.billing_city].join(" ").toLowerCase().includes(s)).slice(0, 30);
  }, [rows, q]);
  return (
    <div className="relative">
      <button type="button" disabled={disabled} onClick={() => setOpen(true)} className={cn("flex h-10 w-full items-center justify-between rounded-lg border border-line bg-panel px-3 text-left text-sm", disabled && "opacity-60")}>
        <span className={current ? "" : "text-muted"}>{current ? `${customerName(current)}${current.billing_city ? ` · ${current.billing_city}` : ""}` : "Kies een klant…"}</span>
        <Search className="size-4 text-muted" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Klant kiezen">
        <div className="flex gap-2">
          <Input autoFocus placeholder="Zoek op naam, e-mail, klantnummer…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>Nieuw</Button>
        </div>
        <div className="mt-3 max-h-80 divide-y divide-line overflow-y-auto">
          {list.map((c) => (
            <button key={c.id} onClick={() => { onSelect(c); setOpen(false); }} className="flex w-full items-center justify-between px-2 py-2.5 text-left text-sm hover:bg-panel2">
              <span><span className="font-medium">{customerName(c)}</span><span className="block text-xs text-muted">{[c.email, c.billing_city, c.billing_country].filter(Boolean).join(" · ")}</span></span>
              <span className="text-xs text-muted">{c.customer_number}</span>
            </button>
          ))}
          {!list.length && <div className="p-6 text-center text-sm text-muted">Geen klanten gevonden.</div>}
        </div>
      </Modal>
      <Modal open={creating} onClose={() => setCreating(false)} title="Nieuwe klant" wide>
        <CustomerForm onCreated={(c) => { setCreating(false); setOpen(false); onSelect(c); }} />
      </Modal>
    </div>
  );
}

export function ProductPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (p: Row) => void }) {
  const { rows } = useList("products", { filters: [["active", "eq", true]], order: [["name", true]], enabled: open });
  const [q, setQ] = useState("");
  useEffect(() => { if (!open) setQ(""); }, [open]);
  const list = rows.filter((r) => !q || [r.name, r.sku, r.category].join(" ").toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title="Product toevoegen">
      <Input autoFocus placeholder="Zoek product of SKU…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 max-h-96 divide-y divide-line overflow-y-auto">
        {list.map((p) => (
          <button key={p.id} onClick={() => { onPick(p); onClose(); }} className="flex w-full items-center gap-3 px-2 py-2.5 text-left text-sm hover:bg-panel2">
            <Package className="size-4 text-muted" />
            <span className="flex-1"><span className="font-medium">{p.name}</span><span className="block text-xs text-muted">{[p.sku, p.material, p.category].filter(Boolean).join(" · ")}</span></span>
            <span className="num text-sm">{formatEUR(p.sale_price)}</span>
          </button>
        ))}
        {!list.length && <div className="p-6 text-center text-sm text-muted">Nog geen producten. Voeg ze toe in de productcatalogus of via de calculator.</div>}
      </div>
    </Modal>
  );
}

export function useOrgReady() {
  return useOrg();
}
