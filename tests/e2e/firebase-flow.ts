/* eslint-disable @typescript-eslint/no-explicit-any */
// End-to-end test tegen de Firebase-emulators + Next dev-server (npm run test:e2e)
import { createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { auth, db, setActiveOrg } from "@/lib/db/client";
import { doc, updateDoc, getDoc } from "firebase/firestore";
import { firestore } from "@/lib/db/client";

const BASE = "http://localhost:3000";
(globalThis as any).fetch = ((orig) => (u: any, o: any) => orig(typeof u === "string" && u.startsWith("/") ? BASE + u : u, o))(globalThis.fetch);
let fails = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) fails++; };
const rnd = Math.random().toString(36).slice(2, 8);

async function main() {
  const sb = db();
  await createUserWithEmailAndPassword(auth(), `a-${rnd}@test.be`, "wachtwoord123");
  const { data: org, error: e0 } = await sb.rpc("create_organization", { p_name: "Atelier A" });
  ok(!e0 && !!org, `organisatie aangemaakt ${e0?.message ?? ""}`);
  setActiveOrg(org);
  const { data: printers } = await sb.from("printers").select("*").order("sort");
  ok(printers.length === 5 && printers[0].name.includes("X2D"), "5 printers gezaaid");
  const up = await sb.from("organizations").update({ street: "Straat 1", city: "Gent", postal_code: "9000", vat_number: "BE0403170701" }).eq("id", org);
  ok(!up.error, `org bijwerken ${up.error?.message ?? ""}`);
  const { data: k } = await sb.rpc("next_number", { p_org: org, p_series: "K" });
  ok(k === "K00001", `klantnummer ${k}`);
  const { data: cust } = await sb.from("customers").insert({ last_name: "Janssens", customer_number: k }).select().single();
  ok(!!cust?.id && cust.org_id === org && cust.type === "private", "klant met standaardwaarden");
  const { data: inv } = await sb.from("invoices").insert({ customer_id: cust.id, customer_snapshot: { name: "Janssens" }, payable: 121, total_incl: 121 }).select().single();
  ok(inv.status === "draft" && inv.doc_type === "invoice" && inv.amount_paid === 0, "conceptfactuur");
  const { error: le } = await sb.from("invoice_lines").insert({ invoice_id: inv.id, name: "Vaas", quantity: "1", unit_price: "100" });
  ok(!le, `lijn toevoegen ${le?.message ?? ""}`);
  const { data: fin, error: fe } = await sb.rpc("finalize_invoice", { p_id: inv.id });
  ok(!fe && fin?.number === `${new Date().getFullYear()}-0001` && fin.structured_reference?.startsWith("+++"), `definitief ${fin?.number} ${fe?.message ?? ""}`);
  const bad1 = await sb.from("invoices").update({ total_incl: 1 }).eq("id", inv.id);
  ok(!!bad1.error, "definitieve factuur wijzigen geweigerd");
  const bad2 = await sb.from("invoice_lines").insert({ invoice_id: inv.id, name: "x" });
  ok(!!bad2.error, "lijn toevoegen aan definitieve factuur geweigerd");
  const bad3 = await sb.from("invoices").delete().eq("id", inv.id);
  ok(!!bad3.error, "definitieve factuur verwijderen geweigerd");
  const sent = await sb.from("invoices").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", inv.id);
  ok(!sent.error, `markeren als verzonden toegestaan ${sent.error?.message ?? ""}`);
  const bad4 = await sb.from("payments").insert({ invoice_id: inv.id, amount: 5 });
  ok(!!bad4.error, "betaling rechtstreeks schrijven geweigerd");
  await sb.rpc("record_payment", { p_org: org, payment: { invoice_id: inv.id, amount: 21, method: "bank" } });
  let { data: i2 } = await sb.from("invoices").select("*").eq("id", inv.id).single();
  ok(i2.status === "partially_paid" && i2.amount_paid === 21, `deelbetaling ${i2.status} ${i2.amount_paid}`);
  await sb.rpc("record_payment", { p_org: org, payment: { invoice_id: inv.id, amount: 100, method: "bank" } });
  ({ data: i2 } = await sb.from("invoices").select("*").eq("id", inv.id).single());
  ok(i2.status === "paid", `betaald ${i2.status}`);
  const { data: cn } = await sb.from("invoices").insert({ doc_type: "credit_note", customer_snapshot: { name: "Janssens" }, credited_invoice_id: inv.id, total_incl: 121, payable: 121 }).select().single();
  await sb.from("invoice_lines").insert({ invoice_id: cn.id, name: "Vaas", quantity: 1, unit_price: 100 });
  const { data: cnf } = await sb.rpc("finalize_invoice", { p_id: cn.id });
  ok(cnf?.number?.startsWith("CN"), `creditnota ${cnf?.number}`);
  ({ data: i2 } = await sb.from("invoices").select("*").eq("id", inv.id).single());
  ok(i2.status === "credited", `origineel gecrediteerd (${i2.status})`);
  const { data: inv3 } = await sb.from("invoices").insert({ customer_snapshot: { name: "x" }, issue_date: "2020-01-01" }).select().single();
  await sb.from("invoice_lines").insert({ invoice_id: inv3.id, name: "x" });
  const { error: ce } = await sb.rpc("finalize_invoice", { p_id: inv3.id });
  ok(!!ce && /chronologisch/.test(ce.message), "chronologiecontrole");
  // printopdracht
  const { data: sp } = await sb.from("filament_spools").insert({ remaining_g: 1000 }).select().single();
  const { data: job } = await sb.from("print_jobs").insert({ printer_id: printers[0].id, minutes: 90, filament_usage: [{ spool_id: sp.id, grams: 123.5 }] }).select().single();
  const bad5 = await sb.from("print_jobs").update({ status: "done" }).eq("id", job.id);
  ok(!!bad5.error, "printopdracht rechtstreeks op 'klaar' zetten geweigerd");
  await sb.rpc("set_print_job_status", { p_id: job.id, p_status: "done" });
  const { data: sp2 } = await sb.from("filament_spools").select("*").eq("id", sp.id).single();
  const { data: pr2 } = await sb.from("printers").select("*").eq("id", printers[0].id).single();
  ok(sp2.remaining_g === 876.5 && pr2.total_print_hours === 1.5, `voorraad ${sp2.remaining_g} g, printer ${pr2.total_print_hours} u`);
  // offerte publiek
  const { data: q } = await sb.from("quotes").insert({ number: "OF-1", status: "sent", customer_snapshot: { name: "Janssens" }, total_incl: 50 }).select().single();
  // terugkerend
  await sb.from("recurring_invoices").insert({ name: "Abo", interval: "monthly", next_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10), template: { customer_snapshot: { name: "x" }, lines: [{ name: "Onderhoud", quantity: 1, unit_price: 10, vat_rate: 21 }] } });
  const { data: made } = await sb.rpc("generate_recurring_invoices", { p_org: org });
  const { data: made2 } = await sb.rpc("generate_recurring_invoices", { p_org: org });
  ok(made === 1 && made2 === 0, `terugkerende factuur (${made}, daarna ${made2})`);
  // opslag
  const upl = await sb.storage.from("org-files").upload(`${org}/test/a.txt`, new Blob(["hallo"]), { contentType: "text/plain" });
  ok(!upl.error, `bestand uploaden ${upl.error?.message ?? ""}`);
  const { data: audit } = await sb.from("audit_log").select("*");
  ok(audit.length > 3, `auditlog (${audit.length} regels)`);
  await signOut(auth());
  // publiek zonder aanmelding
  const { data: pq } = await sb.rpc("get_public_quote", { p_token: q.public_token });
  ok(pq?.number === "OF-1" && pq.status === "viewed", `publieke offerte (${pq?.status})`);
  const { data: resp } = await sb.rpc("respond_public_quote", { p_token: q.public_token, p_accept: true, p_name: "Jan" });
  ok(resp === "accepted", "offerte digitaal aanvaard");
  // tweede gebruiker: isolatie
  await createUserWithEmailAndPassword(auth(), `b-${rnd}@test.be`, "wachtwoord123");
  const { data: orgB } = await sb.rpc("create_organization", { p_name: "Atelier B" });
  setActiveOrg(orgB);
  const stolen = await db(org).from("customers").select("*");
  ok(!!stolen.error, "andere organisatie lezen geweigerd");
  const stolen2 = await getDoc(doc(firestore(), "invoices", inv.id)).then(() => false, () => true);
  ok(stolen2, "factuur van ander bedrijf rechtstreeks lezen geweigerd");
  const hack = await updateDoc(doc(firestore(), "organizations", org), { name: "gehackt" }).then(() => false, () => true);
  ok(hack, "andere organisatie wijzigen geweigerd");
  const fin2 = await db().rpc("finalize_invoice", { p_id: inv3.id });
  ok(!!fin2.error, "factuur van ander bedrijf definitief maken geweigerd");
  const upl2 = await db().storage.from("org-files").download(`${org}/test/a.txt`);
  ok(!!upl2.error, "bestand van ander bedrijf lezen geweigerd");
  console.log(fails ? `\n${fails} MISLUKT` : "\nAlles geslaagd");
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
