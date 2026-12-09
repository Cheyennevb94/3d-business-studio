"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { Camera, ScanText, FileText } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { insertRow, updateRow, uploadFile, useSignedUrl, deleteRow } from "@/lib/data";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, type Row } from "@/lib/types";
import { Button, Field, Input, Modal, Notice, Select, Textarea, toast } from "@/components/ui";
import { D, r2, formatEUR } from "@/lib/core/money";
import { parseReceiptText, type ReceiptGuess } from "@/lib/core/receipt";
import { today } from "@/components/list-tools";

const empty = () => ({ date: today(), supplier_name: "", supplier_vat: "", invoice_number: "", category: "filament", description: "", amount_incl: "", vat_rate: "21", vat_amount: "", amount_excl: "", payment_method: "bank", receipt_path: null as string | null, supplier_id: null as string | null });

export function ExpenseModal({ open, onClose, expense, suppliers, onSaved }: { open: boolean; onClose: () => void; expense: Row | null; suppliers: Row[]; onSaved: () => void }) {
  const org = useOrg();
  const [v, setV] = useState<any>(empty());
  const [ocr, setOcr] = useState<{ busy: boolean; progress: number; guess: ReceiptGuess | null }>({ busy: false, progress: 0, guess: null });
  const [file, setFile] = useState<File | null>(null);
  const url = useSignedUrl(v.receipt_path);
  useEffect(() => {
    if (!open) return;
    setV(expense ? { ...empty(), ...Object.fromEntries(Object.entries(expense).map(([k, x]) => [k, x ?? (k === "receipt_path" || k === "supplier_id" ? null : "")])) } : empty());
    setOcr({ busy: false, progress: 0, guess: null }); setFile(null);
  }, [open, expense]);

  const recompute = (patch: any, from: "incl" | "excl" | "rate" | "vat") => {
    const n = { ...v, ...patch };
    const rate = D(n.vat_rate || 0).div(100);
    if (from === "incl" || from === "rate") {
      if (n.amount_incl !== "") { const excl = r2(D(n.amount_incl).div(D(1).plus(rate))); n.amount_excl = excl.toFixed(2); n.vat_amount = r2(D(n.amount_incl).minus(excl)).toFixed(2); }
    } else if (from === "excl") {
      if (n.amount_excl !== "") { const vat = r2(D(n.amount_excl).mul(rate)); n.vat_amount = vat.toFixed(2); n.amount_incl = r2(D(n.amount_excl).plus(vat)).toFixed(2); }
    } else if (from === "vat") {
      if (n.amount_incl !== "" && n.vat_amount !== "") n.amount_excl = r2(D(n.amount_incl).minus(D(n.vat_amount))).toFixed(2);
    }
    setV(n);
  };

  const runOcr = async (f: File) => {
    if (!f.type.startsWith("image/")) return toast.error("OCR werkt op foto's (JPG/PNG). Voor PDF: vul de gegevens zelf in.");
    setOcr({ busy: true, progress: 0, guess: null });
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker(["nld", "fra", "eng"], 1, { logger: (m: any) => m.status === "recognizing text" && setOcr((o) => ({ ...o, progress: Math.round(m.progress * 100) })) });
      const { data } = await worker.recognize(f);
      await worker.terminate();
      setOcr({ busy: false, progress: 100, guess: parseReceiptText(data.text) });
    } catch (e) {
      setOcr({ busy: false, progress: 0, guess: null });
      toast.error(`OCR mislukt: ${(e as Error).message}`);
    }
  };
  const applyGuess = () => {
    const g = ocr.guess!; const n = { ...v };
    if (g.date) n.date = g.date; if (g.supplier && !n.supplier_name) n.supplier_name = g.supplier; if (g.vatNumber) n.supplier_vat = g.vatNumber; if (g.invoiceNumber) n.invoice_number = g.invoiceNumber;
    if (g.vatRate) n.vat_rate = g.vatRate;
    if (g.total) n.amount_incl = g.total;
    setV(n);
    if (g.total) {
      const rate = D(n.vat_rate || 0).div(100);
      const vat = g.vat ? D(g.vat) : D(g.total).minus(r2(D(g.total).div(D(1).plus(rate))));
      setV({ ...n, vat_amount: r2(vat).toFixed(2), amount_excl: r2(D(g.total).minus(vat)).toFixed(2) });
    }
    setOcr({ ...ocr, guess: null });
    toast.ok("Suggesties ingevuld. Controleer alles voor je opslaat.");
  };

  const save = async () => {
    if (!v.amount_incl || D(v.amount_incl).lte(0)) return toast.error("Vul het totaalbedrag in.");
    let path = v.receipt_path;
    if (file) { path = await uploadFile(org.id, "bonnetjes", file); if (!path) return; }
    const sup = suppliers.find((s) => s.name?.toLowerCase() === String(v.supplier_name).toLowerCase());
    const row = {
      date: v.date, supplier_name: v.supplier_name || null, supplier_vat: v.supplier_vat || null, supplier_id: sup?.id ?? v.supplier_id ?? null, invoice_number: v.invoice_number || null,
      category: v.category, description: v.description || null, amount_incl: D(v.amount_incl).toFixed(2), amount_excl: D(v.amount_excl || v.amount_incl).toFixed(2),
      vat_amount: D(v.vat_amount || 0).toFixed(2), vat_rate: v.vat_rate === "" ? null : v.vat_rate, payment_method: v.payment_method, receipt_path: path, status: "confirmed",
      ocr_data: ocr.progress === 100 ? { used: true, at: new Date().toISOString() } : expense?.ocr_data ?? null,
    };
    const ok = expense ? await updateRow("expenses", expense.id, row) : !!(await insertRow("expenses", org.id, row));
    if (ok) { toast.ok("Uitgave opgeslagen."); onSaved(); onClose(); }
  };
  const mismatch = v.amount_incl !== "" && v.amount_excl !== "" && !D(v.amount_excl).plus(D(v.vat_amount || 0)).eq(D(v.amount_incl));

  return (
    <Modal wide open={open} onClose={onClose} title={expense ? "Uitgave bewerken" : "Nieuwe uitgave"} footer={<>
      {expense && <Button variant="ghost" className="mr-auto text-red-600" onClick={async () => { if (confirm("Uitgave verwijderen?") && (await deleteRow("expenses", expense.id))) { onSaved(); onClose(); } }}>Verwijderen</Button>}
      <Button onClick={onClose}>Annuleren</Button><Button variant="primary" onClick={save}>Opslaan</Button></>}>
      <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Datum"><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
          <Field label="Categorie"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{Object.entries(EXPENSE_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Leverancier"><Input list="sup-list" value={v.supplier_name} onChange={(e) => setV({ ...v, supplier_name: e.target.value })} /><datalist id="sup-list">{suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist></Field>
          <Field label="Btw-nummer leverancier"><Input value={v.supplier_vat} onChange={(e) => setV({ ...v, supplier_vat: e.target.value })} placeholder="BE0…" /></Field>
          <Field label="Factuur-/bonnummer"><Input value={v.invoice_number} onChange={(e) => setV({ ...v, invoice_number: e.target.value })} /></Field>
          <Field label="Betaald met"><Select value={v.payment_method} onChange={(e) => setV({ ...v, payment_method: e.target.value })}>{Object.entries(PAYMENT_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Omschrijving" className="sm:col-span-2"><Textarea rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
          <Field label="Totaal incl. btw (€)"><Input inputMode="decimal" value={v.amount_incl} onChange={(e) => recompute({ amount_incl: e.target.value.replace(",", ".") }, "incl")} /></Field>
          <Field label="Btw-tarief"><Select value={v.vat_rate ?? ""} onChange={(e) => recompute({ vat_rate: e.target.value }, "rate")}><option value="21">21%</option><option value="12">12%</option><option value="6">6%</option><option value="0">0% / geen btw</option></Select></Field>
          <Field label="Btw-bedrag (€)" hint="Pas aan als het bonnetje een ander bedrag vermeldt."><Input inputMode="decimal" value={v.vat_amount} onChange={(e) => recompute({ vat_amount: e.target.value.replace(",", ".") }, "vat")} /></Field>
          <Field label="Excl. btw (€)"><Input inputMode="decimal" value={v.amount_excl} onChange={(e) => recompute({ amount_excl: e.target.value.replace(",", ".") }, "excl")} /></Field>
          {mismatch && <div className="sm:col-span-2"><Notice tone="warn">Excl. + btw is niet gelijk aan het totaal. Controleer de bedragen.</Notice></div>}
          {org.vat_regime === "franchise" && <div className="sm:col-span-2"><Notice>Onder de vrijstellingsregeling kan je geen btw aftrekken. We bewaren het btw-bedrag enkel ter info.</Notice></div>}
        </div>
        <div className="space-y-3">
          <div className="text-sm font-medium">Bonnetje of factuur</div>
          {url && !file && (/\.pdf$/i.test(v.receipt_path ?? "") ? <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-brand underline"><FileText className="size-4" />PDF openen</a> : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Bonnetje" className="max-h-64 w-full rounded-lg border border-line object-contain" /></a>)}
          {file && file.type.startsWith("image/") && <img src={URL.createObjectURL(file)} alt="Voorbeeld" className="max-h-64 w-full rounded-lg border border-line object-contain" />}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line px-3 py-4 text-sm hover:bg-panel2">
            <Camera className="size-4" />{file ? file.name : "Foto nemen of bestand kiezen"}
            <input type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); }} />
          </label>
          {file && file.type.startsWith("image/") && <Button className="w-full" icon={<ScanText className="size-4" />} loading={ocr.busy} onClick={() => runOcr(file)}>{ocr.busy ? `Tekst lezen… ${ocr.progress}%` : "Tekst herkennen (OCR)"}</Button>}
          {ocr.guess && (
            <div className="rounded-lg border border-line bg-panel2/50 p-3 text-xs">
              <div className="mb-2 font-medium">Gevonden (controleer!):</div>
              <ul className="space-y-0.5">
                <li>Leverancier: {ocr.guess.supplier ?? "—"}</li><li>Datum: {ocr.guess.date ?? "—"}</li><li>Totaal: {ocr.guess.total ? formatEUR(ocr.guess.total) : "—"}</li>
                <li>Btw: {ocr.guess.vat ? formatEUR(ocr.guess.vat) : "—"} {ocr.guess.vatRate ? `(${ocr.guess.vatRate}%)` : ""}</li><li>Btw-nr.: {ocr.guess.vatNumber ?? "—"}</li><li>Nummer: {ocr.guess.invoiceNumber ?? "—"}</li>
              </ul>
              <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" onClick={applyGuess}>Overnemen</Button><Button size="sm" onClick={() => setOcr({ ...ocr, guess: null })}>Negeren</Button></div>
            </div>)}
          <p className="text-xs text-muted">OCR draait gratis in je browser. Herkende gegevens zijn suggesties en worden pas opgeslagen als jij op Opslaan klikt.</p>
        </div>
      </div>
    </Modal>
  );
}
