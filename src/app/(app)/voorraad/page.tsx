"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Plus, Trash2, QrCode, AlertTriangle, PackagePlus } from "lucide-react";
import QRCode from "qrcode";
import { useOrg } from "@/lib/app-context";
import { useList, insertRow, updateRow, deleteRow } from "@/lib/data";
import { MATERIALS, type Row } from "@/lib/types";
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Stat, Table, Tabs, Td, Th, toast } from "@/components/ui";
import { formatEUR, formatNum, D } from "@/lib/core/money";
import { fdate, today } from "@/components/list-tools";

type Tab = "filament" | "packaging" | "part" | "finished" | "suppliers" | "purchases";

function Cell({ row, k, table, type = "text", className, onSaved }: { row: Row; k: string; table: string; type?: string; className?: string; onSaved?: () => void }) {
  const [v, setV] = useState(row[k] ?? "");
  return <Input type={type} step="any" value={v} className={"h-8 " + (className ?? "")} onChange={(e) => setV(e.target.value)} onBlur={async () => { if (String(v) !== String(row[k] ?? "")) { await updateRow(table, row.id, { [k]: v === "" ? null : v }); onSaved?.(); } }} />;
}

export default function Inventory() {
  const org = useOrg();
  const [tab, setTab] = useState<Tab>("filament");
  const spools = useList("filament_spools", { order: [["material", true], ["color_name", true]] });
  const items = useList("inventory_items", { order: [["name", true]] });
  const products = useList("products", { order: [["name", true]] });
  const suppliers = useList("suppliers", { order: [["name", true]] });
  const purchases = useList("purchases", { order: [["date", false]] });
  const [label, setLabel] = useState<{ url: string; spool: Row } | null>(null);
  const [buy, setBuy] = useState(false);

  const activeSpools = spools.rows.filter((s) => !s.archived);
  const filamentValue = activeSpools.reduce((a, s) => a.plus(D(s.purchase_price).mul(D(s.remaining_g)).div(D(s.weight_g || 1000))), D(0));
  const itemsValue = items.rows.reduce((a, i) => a.plus(D(i.quantity).mul(D(i.unit_cost))), D(0));
  const productValue = products.rows.reduce((a, p) => a.plus(D(p.stock).mul(D(p.cost_price))), D(0));
  const low = activeSpools.filter((s) => D(s.remaining_g).lte(D(s.low_stock_g))).length + items.rows.filter((i) => D(i.quantity).lte(D(i.min_quantity)) && D(i.min_quantity).gt(0)).length + products.rows.filter((p) => D(p.min_stock).gt(0) && D(p.stock).lte(D(p.min_stock))).length;

  return (
    <>
      <PageHeader title="Voorraad" subtitle="Filament, verpakking, onderdelen, afgewerkte producten, leveranciers en inkoop." actions={<Button variant="primary" icon={<PackagePlus className="size-4" />} onClick={() => setBuy(true)}>Inkoop registreren</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Waarde filament" value={formatEUR(filamentValue)} sub={`${activeSpools.length} rollen · ${formatNum(activeSpools.reduce((a, s) => a + Number(s.remaining_g), 0) / 1000, 1)} kg`} />
        <Stat label="Waarde materialen" value={formatEUR(itemsValue)} />
        <Stat label="Waarde afgewerkte producten" value={formatEUR(productValue)} sub="aan kostprijs" />
        <Stat label="Lage voorraad" value={low} tone={low ? "warn" : undefined} />
      </div>
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: "filament", label: "Filament" }, { value: "packaging", label: "Verpakking" }, { value: "part", label: "Onderdelen & accessoires" }, { value: "finished", label: "Afgewerkte producten" }, { value: "suppliers", label: "Leveranciers" }, { value: "purchases", label: "Inkoopgeschiedenis" }]} /></div>

      {tab === "filament" && (
        <Card padded={false} title={`${activeSpools.length} rollen`} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={async () => { await insertRow("filament_spools", org.id, { material: "PLA", color_name: "Nieuw", weight_g: 1000, remaining_g: 1000, purchase_date: today() }); spools.reload(); }}>Rol</Button>}>
          <Table className="rounded-none border-0">
            <thead><tr><Th>Kleur</Th><Th>Merk</Th><Th>Materiaal</Th><Th>Kleurnaam</Th><Th className="text-right">Rest (g)</Th><Th className="text-right">Gewicht</Th><Th className="text-right">Prijs</Th><Th>Leverancier</Th><Th>Locatie</Th><Th>Code</Th><Th></Th></tr></thead>
            <tbody>{activeSpools.map((s) => {
              const pct = D(s.remaining_g).div(D(s.weight_g || 1000)).mul(100).toNumber();
              const isLow = D(s.remaining_g).lte(D(s.low_stock_g));
              return (
                <tr key={s.id}>
                  <Td><input type="color" value={s.color_hex ?? "#cccccc"} onChange={(e) => updateRow("filament_spools", s.id, { color_hex: e.target.value }).then(spools.reload)} className="size-8 rounded border border-line" /></Td>
                  <Td className="min-w-28"><Cell row={s} k="brand" table="filament_spools" /></Td>
                  <Td><Select className="h-8 w-28" value={s.material} onChange={(e) => updateRow("filament_spools", s.id, { material: e.target.value }).then(spools.reload)}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</Select></Td>
                  <Td className="min-w-28"><Cell row={s} k="color_name" table="filament_spools" /></Td>
                  <Td className="min-w-28"><div className="flex items-center gap-2"><Cell row={s} k="remaining_g" table="filament_spools" type="number" onSaved={spools.reload} />{isLow && <AlertTriangle className="size-4 shrink-0 text-amber-500" />}</div><div className="mt-1 h-1 rounded bg-panel2"><div className={`h-1 rounded ${isLow ? "bg-amber-500" : "bg-brand"}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div></Td>
                  <Td className="w-24"><Cell row={s} k="weight_g" table="filament_spools" type="number" /></Td>
                  <Td className="w-24"><Cell row={s} k="purchase_price" table="filament_spools" type="number" onSaved={spools.reload} /></Td>
                  <Td><Select className="h-8 w-36" value={s.supplier_id ?? ""} onChange={(e) => updateRow("filament_spools", s.id, { supplier_id: e.target.value || null })}><option value="">—</option>{suppliers.rows.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Td>
                  <Td className="w-28"><Cell row={s} k="location" table="filament_spools" /></Td>
                  <Td className="w-32"><Cell row={s} k="code" table="filament_spools" /></Td>
                  <Td className="whitespace-nowrap">
                    <button title="QR-label" className="mr-2 text-muted hover:text-fg" onClick={async () => { const code = s.code || `SPOOL-${s.id.slice(0, 8)}`; if (!s.code) await updateRow("filament_spools", s.id, { code }); setLabel({ url: await QRCode.toDataURL(code, { margin: 1, width: 240 }), spool: { ...s, code } }); }}><QrCode className="size-4" /></button>
                    <button title="Archiveren" className="text-muted hover:text-red-500" onClick={async () => { await updateRow("filament_spools", s.id, { archived: true }); spools.reload(); }}><Trash2 className="size-4" /></button>
                  </Td>
                </tr>
              );
            })}</tbody>
          </Table>
          <p className="p-3 text-xs text-muted">Het verbruik wordt automatisch afgetrokken wanneer een printopdracht met deze rol op ‘Klaar’ wordt gezet. Lage voorraad: standaard onder 150 g.</p>
        </Card>
      )}

      {(tab === "packaging" || tab === "part") && (
        <Card padded={false} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={async () => { await insertRow("inventory_items", org.id, { kind: tab, name: "Nieuw artikel" }); items.reload(); }}>Artikel</Button>}>
          <Table className="rounded-none border-0">
            <thead><tr><Th>Naam</Th>{tab === "part" && <Th>Soort</Th>}<Th>SKU</Th><Th className="text-right">Aantal</Th><Th className="text-right">Minimum</Th><Th className="text-right">Kost/stuk</Th><Th>Locatie</Th><Th className="text-right">Waarde</Th><Th></Th></tr></thead>
            <tbody>{items.rows.filter((i) => (tab === "part" ? ["part", "accessory", "other"].includes(i.kind) : i.kind === tab)).map((i) => (
              <tr key={i.id}>
                <Td className="min-w-40"><Cell row={i} k="name" table="inventory_items" /></Td>
                {tab === "part" && <Td><Select className="h-8 w-32" value={i.kind} onChange={(e) => updateRow("inventory_items", i.id, { kind: e.target.value }).then(items.reload)}><option value="part">Onderdeel</option><option value="accessory">Accessoire</option><option value="other">Andere</option></Select></Td>}
                <Td className="w-28"><Cell row={i} k="sku" table="inventory_items" /></Td>
                <Td className="w-24"><div className="flex items-center gap-1"><Cell row={i} k="quantity" table="inventory_items" type="number" onSaved={items.reload} />{D(i.min_quantity).gt(0) && D(i.quantity).lte(D(i.min_quantity)) && <AlertTriangle className="size-4 text-amber-500" />}</div></Td>
                <Td className="w-24"><Cell row={i} k="min_quantity" table="inventory_items" type="number" onSaved={items.reload} /></Td>
                <Td className="w-24"><Cell row={i} k="unit_cost" table="inventory_items" type="number" onSaved={items.reload} /></Td>
                <Td className="w-28"><Cell row={i} k="location" table="inventory_items" /></Td>
                <Td className="num text-right">{formatEUR(D(i.quantity).mul(D(i.unit_cost)))}</Td>
                <Td><button className="text-muted hover:text-red-500" onClick={async () => { if (confirm("Verwijderen?")) { await deleteRow("inventory_items", i.id); items.reload(); } }}><Trash2 className="size-4" /></button></Td>
              </tr>
            ))}</tbody>
          </Table>
        </Card>
      )}

      {tab === "finished" && (
        <Card padded={false}>
          <Table className="rounded-none border-0">
            <thead><tr><Th>Product</Th><Th>SKU</Th><Th className="text-right">Voorraad</Th><Th className="text-right">Minimum</Th><Th className="text-right">Kostprijs</Th><Th className="text-right">Waarde</Th></tr></thead>
            <tbody>{products.rows.map((p) => (
              <tr key={p.id}><Td className="font-medium">{p.name}</Td><Td className="text-xs text-muted">{p.sku}</Td>
                <Td className="w-28"><div className="flex items-center gap-1"><Cell row={p} k="stock" table="products" type="number" onSaved={products.reload} />{D(p.min_stock).gt(0) && D(p.stock).lte(D(p.min_stock)) && <AlertTriangle className="size-4 text-amber-500" />}</div></Td>
                <Td className="w-24"><Cell row={p} k="min_stock" table="products" type="number" onSaved={products.reload} /></Td>
                <Td className="num text-right">{formatEUR(p.cost_price)}</Td><Td className="num text-right">{formatEUR(D(p.stock).mul(D(p.cost_price)))}</Td></tr>
            ))}</tbody>
          </Table>
        </Card>
      )}

      {tab === "suppliers" && (
        <Card padded={false} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={async () => { await insertRow("suppliers", org.id, { name: "Nieuwe leverancier" }); suppliers.reload(); }}>Leverancier</Button>}>
          <Table className="rounded-none border-0">
            <thead><tr><Th>Naam</Th><Th>Contact</Th><Th>E-mail</Th><Th>Telefoon</Th><Th>Website</Th><Th>Btw-nummer</Th><Th></Th></tr></thead>
            <tbody>{suppliers.rows.map((s) => (
              <tr key={s.id}>{["name", "contact_name", "email", "phone", "website", "vat_number"].map((k) => <Td key={k} className="min-w-32"><Cell row={s} k={k} table="suppliers" /></Td>)}
                <Td><button className="text-muted hover:text-red-500" onClick={async () => { if (confirm("Verwijderen?")) { await deleteRow("suppliers", s.id); suppliers.reload(); } }}><Trash2 className="size-4" /></button></Td></tr>
            ))}</tbody>
          </Table>
        </Card>
      )}

      {tab === "purchases" && (
        <Table>
          <thead><tr><Th>Datum</Th><Th>Leverancier</Th><Th>Omschrijving</Th><Th className="text-right">Aantal</Th><Th className="text-right">Excl. btw</Th><Th className="text-right">Incl. btw</Th></tr></thead>
          <tbody>{purchases.rows.map((p) => <tr key={p.id}><Td>{fdate(p.date)}</Td><Td>{suppliers.rows.find((s) => s.id === p.supplier_id)?.name ?? "—"}</Td><Td>{p.description}</Td><Td className="num text-right">{p.quantity ?? ""}</Td><Td className="num text-right">{formatEUR(p.total_excl)}</Td><Td className="num text-right">{formatEUR(p.total_incl)}</Td></tr>)}
            {!purchases.rows.length && <tr><Td colSpan={6} className="text-center text-muted">Nog geen inkopen. Gebruik ‘Inkoop registreren’.</Td></tr>}</tbody>
        </Table>
      )}

      <Modal open={!!label} onClose={() => setLabel(null)} title="QR-label" footer={<Button variant="primary" onClick={() => window.print()}>Afdrukken</Button>}>
        {label && <div className="flex items-center gap-4 rounded-lg border border-line bg-white p-4 text-black"><img src={label.url} alt="QR" className="size-28" /><div><div className="font-bold">{label.spool.material} · {label.spool.color_name}</div><div className="text-sm">{label.spool.brand}</div><div className="font-mono text-xs">{label.spool.code}</div></div></div>}
      </Modal>
      <PurchaseModal open={buy} onClose={() => setBuy(false)} suppliers={suppliers.rows} onDone={() => { spools.reload(); items.reload(); purchases.reload(); }} />
    </>
  );
}

function PurchaseModal({ open, onClose, suppliers, onDone }: { open: boolean; onClose: () => void; suppliers: Row[]; onDone: () => void }) {
  const org = useOrg();
  const [v, setV] = useState<any>({ type: "filament", date: today(), supplier_id: "", qty: "1", material: "PLA", brand: "", color_name: "", color_hex: "#888888", weight_g: "1000", total_incl: "", vat_rate: "21", name: "", kind: "packaging", expense: true });
  const s = (p: any) => setV({ ...v, ...p });
  return (
    <Modal wide open={open} onClose={onClose} title="Inkoop registreren" footer={<><Button onClick={onClose}>Annuleren</Button><Button variant="primary" onClick={async () => {
      const qty = Math.max(1, parseInt(v.qty) || 1);
      const incl = D(v.total_incl);
      const excl = incl.div(D(1).plus(D(v.vat_rate).div(100))).toDecimalPlaces(2);
      const unit = excl.div(qty).toDecimalPlaces(4);
      const desc = v.type === "filament" ? `${qty}× ${v.brand} ${v.material} ${v.color_name} (${v.weight_g} g)` : `${qty}× ${v.name}`;
      if (v.type === "filament") {
        for (let i = 0; i < qty; i++) await insertRow("filament_spools", org.id, { material: v.material, brand: v.brand, color_name: v.color_name, color_hex: v.color_hex, weight_g: v.weight_g, remaining_g: v.weight_g, purchase_price: unit.toFixed(2), supplier_id: v.supplier_id || null, purchase_date: v.date });
      } else {
        await insertRow("inventory_items", org.id, { kind: v.kind, name: v.name, quantity: qty, unit_cost: unit.toFixed(4), supplier_id: v.supplier_id || null });
      }
      await insertRow("purchases", org.id, { supplier_id: v.supplier_id || null, date: v.date, description: desc, item_type: v.type, quantity: qty, total_excl: excl.toFixed(2), vat: incl.minus(excl).toFixed(2), total_incl: incl.toFixed(2) });
      if (v.expense) await insertRow("expenses", org.id, { date: v.date, supplier_id: v.supplier_id || null, supplier_name: suppliers.find((x) => x.id === v.supplier_id)?.name ?? null, category: v.type === "filament" ? "filament" : v.kind === "packaging" ? "packaging" : "other", description: desc, amount_excl: excl.toFixed(2), vat_amount: incl.minus(excl).toFixed(2), amount_incl: incl.toFixed(2), vat_rate: v.vat_rate });
      toast.ok("Inkoop geregistreerd en voorraad bijgewerkt."); onDone(); onClose();
    }}>Opslaan</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Soort"><Select value={v.type} onChange={(e) => s({ type: e.target.value })}><option value="filament">Filament (rollen)</option><option value="item">Verpakking / onderdelen</option></Select></Field>
        <Field label="Datum"><Input type="date" value={v.date} onChange={(e) => s({ date: e.target.value })} /></Field>
        <Field label="Leverancier"><Select value={v.supplier_id} onChange={(e) => s({ supplier_id: e.target.value })}><option value="">—</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        {v.type === "filament" ? <>
          <Field label="Merk"><Input value={v.brand} onChange={(e) => s({ brand: e.target.value })} /></Field>
          <Field label="Materiaal"><Select value={v.material} onChange={(e) => s({ material: e.target.value })}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Kleur"><div className="flex gap-2"><input type="color" value={v.color_hex} onChange={(e) => s({ color_hex: e.target.value })} className="h-10 w-12 rounded border border-line" /><Input value={v.color_name} onChange={(e) => s({ color_name: e.target.value })} /></div></Field>
          <Field label="Gewicht per rol (g)"><Input type="number" value={v.weight_g} onChange={(e) => s({ weight_g: e.target.value })} /></Field>
        </> : <>
          <Field label="Artikel"><Input value={v.name} onChange={(e) => s({ name: e.target.value })} /></Field>
          <Field label="Categorie"><Select value={v.kind} onChange={(e) => s({ kind: e.target.value })}><option value="packaging">Verpakking</option><option value="part">Onderdeel</option><option value="accessory">Accessoire</option></Select></Field>
        </>}
        <Field label="Aantal"><Input type="number" min="1" value={v.qty} onChange={(e) => s({ qty: e.target.value })} /></Field>
        <Field label="Totaal betaald incl. btw (€)"><Input type="number" step="0.01" value={v.total_incl} onChange={(e) => s({ total_incl: e.target.value })} /></Field>
        <Field label="Btw-tarief"><Select value={v.vat_rate} onChange={(e) => s({ vat_rate: e.target.value })}>{["21", "12", "6", "0"].map((x) => <option key={x} value={x}>{x}%</option>)}</Select></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={v.expense} onChange={(e) => s({ expense: e.target.checked })} />Ook als uitgave boeken</label>
      </div>
    </Modal>
  );
}
