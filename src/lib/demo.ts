"use client";
import { db } from "./db/client";

/** Maakt een aparte demo-organisatie met fictieve gegevens. Echte gegevens blijven volledig gescheiden. */
export async function createDemoOrg(): Promise<string> {
  const sb = db();
  const { data: orgId, error } = await sb.rpc("create_organization", { p_name: "Demo 3D Atelier", p_demo: true });
  if (error) throw error;
  const id = orgId as string;
  const sb2 = db(id);
  await sb2.from("organizations").update({
    owner_name: "Demo Gebruiker", street: "Voorbeeldstraat 1", postal_code: "9000", city: "Gent", country: "BE", enterprise_number: "0000.000.097",
    vat_number: "BE0000000097", email: "demo@example.com", iban: "BE68539007547034", bic: "GKCCBEBB", onboarding_completed: true,
    terms_conditions: "Dit zijn fictieve demovoorwaarden.", payment_methods: { bank: true, cash: true, mollie: false, etsy: true },
  }).eq("id", id);
  const { data: printers } = await sb2.from("printers").select("id,name").eq("org_id", id).order("sort");
  await Promise.all((printers ?? []).map((p, i) => sb2.from("printers").update({ purchase_price: [1899, 1899, 399, 1299, 999][i] ?? 500, power_w: [180, 180, 95, 160, 140][i] ?? 120, maintenance_per_hour: 0.08, wear_per_hour: 0.05, total_print_hours: [412, 388, 960, 120, 45][i] ?? 0 }).eq("id", p.id)));
  const ins = async (t: string, rows: Record<string, unknown>[]) => { const { data } = await sb2.from(t).insert(rows.map((r) => ({ org_id: id, ...r }))).select(); return data ?? []; };
  const [sup] = await ins("suppliers", [{ name: "Filament Demo BV", email: "info@example.com", country: "BE" }]);
  await ins("filament_spools", [
    { brand: "Bambu Lab", material: "PLA", color_name: "Zwart", color_hex: "#111111", weight_g: 1000, remaining_g: 640, purchase_price: 19.99, supplier_id: sup?.id, location: "Rek A1", code: "DEMO-PLA-BLK" },
    { brand: "Bambu Lab", material: "PLA", color_name: "Wit", color_hex: "#f5f5f5", weight_g: 1000, remaining_g: 120, purchase_price: 19.99, supplier_id: sup?.id, location: "Rek A2", code: "DEMO-PLA-WHT" },
    { brand: "Polymaker", material: "PETG", color_name: "Blauw", color_hex: "#1d4ed8", weight_g: 1000, remaining_g: 870, purchase_price: 24.5, location: "Rek B1" },
    { brand: "Sunlu", material: "TPU", color_name: "Rood", color_hex: "#dc2626", weight_g: 1000, remaining_g: 400, purchase_price: 27, location: "Droogbox" },
  ]);
  await ins("inventory_items", [
    { kind: "packaging", name: "Verzenddoos S", quantity: 40, min_quantity: 20, unit_cost: 0.45 },
    { kind: "packaging", name: "Bubbeltjesenvelop", quantity: 8, min_quantity: 25, unit_cost: 0.22 },
    { kind: "part", name: "Neodymium magneet 6×3 mm", quantity: 300, min_quantity: 100, unit_cost: 0.06 },
    { kind: "part", name: "Sleutelring 25 mm", quantity: 150, min_quantity: 50, unit_cost: 0.05 },
  ]);
  const products = await ins("products", [
    { name: "Gepersonaliseerde sleutelhanger", sku: "SH-NAAM", category: "Accessoires", material: "PLA", print_minutes: 35, cost_price: 1.85, sale_price: 7.43, vat_rate: 21, stock: 0, personalizable: true, personalization_hint: "Naam (max. 12 tekens)", commercial_rights: true, license: "Eigen ontwerp" },
    { name: "Naambordje deur", sku: "NB-DEUR", category: "Interieur", material: "PLA", print_minutes: 190, cost_price: 6.2, sale_price: 20.66, vat_rate: 21, personalizable: true },
    { name: "Plantenpot geometrisch", sku: "PP-GEO-M", category: "Interieur", material: "PETG", print_minutes: 260, cost_price: 5.1, sale_price: 16.5, vat_rate: 21, stock: 6 },
  ]);
  const customers = await ins("customers", [
    { customer_number: "DEMO-K00001", type: "private", first_name: "Sofie", last_name: "Peeters", email: "sofie@example.com", billing_street: "Kerkstraat 12", billing_postal_code: "2000", billing_city: "Antwerpen", billing_country: "BE" },
    { customer_number: "DEMO-K00002", type: "business", company_name: "Voorbeeld BV", first_name: "Tom", last_name: "Maes", email: "tom@example.com", billing_street: "Industrieweg 5", billing_postal_code: "3000", billing_city: "Leuven", billing_country: "BE", vat_number: "BE0000000097", enterprise_number: "0000000097", vat_validated: true, peppol_id: "0208:0000000097" },
    { customer_number: "DEMO-K00003", type: "private", first_name: "Lena", last_name: "Schmidt", email: "lena@example.com", billing_street: "Hauptstraße 3", billing_postal_code: "10115", billing_city: "Berlin", billing_country: "DE", language: "en" },
  ]);
  const today = new Date();
  const d = (n: number) => { const x = new Date(today); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  await ins("orders", [
    { number: "DEMO-B0001", title: "20 sleutelhangers teambuilding", customer_id: customers[1]?.id, status: "printing", due_date: d(3), printer_id: printers?.[0]?.id, print_minutes: 700, priority: 1, total_incl: 179.85 },
    { number: "DEMO-B0002", title: "Naambordje 'Familie Peeters'", customer_id: customers[0]?.id, status: "ready_to_print", due_date: d(6), print_minutes: 190, personalization: "Familie Peeters – lettertype Poppins", total_incl: 25 },
    { number: "DEMO-B0003", title: "Plantenpot ×2", customer_id: customers[2]?.id, source: "etsy", status: "ready_to_ship", due_date: d(1), tracking_number: "3SDEMO123456", carrier: "bpost", total_incl: 39.9 },
    { number: "DEMO-B0004", title: "Prototype behuizing", customer_id: customers[1]?.id, status: "new", due_date: d(14) },
  ]);
  await ins("expenses", [
    { date: d(-20), category: "filament", supplier_name: "Filament Demo BV", description: "10 rollen PLA", amount_excl: 165.21, vat_amount: 34.69, amount_incl: 199.9, vat_rate: 21 },
    { date: d(-12), category: "electricity", supplier_name: "Energieleverancier", description: "Voorschot elektriciteit", amount_excl: 74.38, vat_amount: 4.46, amount_incl: 78.84, vat_rate: 6 },
    { date: d(-5), category: "packaging", supplier_name: "Verpakking Demo", description: "Dozen en enveloppen", amount_excl: 41.32, vat_amount: 8.68, amount_incl: 50, vat_rate: 21 },
  ]);
  const [q] = await ins("quotes", [{ number: "DEMO-OF0001", status: "sent", customer_id: customers[1]?.id, customer_snapshot: { name: "Voorbeeld BV", type: "business", country: "BE", city: "Leuven", vat_number: "BE0000000097", vat_validated: true }, price_mode: "excl", vat_category: "S", total_excl: 148.6, total_vat: 31.21, total_incl: 179.81, deposit_pct: 30 }]);
  if (q && products[0]) await ins("quote_lines", [{ quote_id: q.id, product_id: products[0].id, name: products[0].name, quantity: 20, unit_price: 7.43, vat_rate: 21 }]);
  // twee demofacturen (één betaald, één openstaand)
  for (const [i, c] of [customers[0], customers[1]].entries()) {
    if (!c) continue;
    const snap = { name: i ? "Voorbeeld BV" : "Sofie Peeters", type: c.type, country: "BE", street: c.billing_street, postal_code: c.billing_postal_code, city: c.billing_city, vat_number: c.vat_number, enterprise_number: c.enterprise_number, peppol_id: c.peppol_id, vat_validated: c.vat_validated };
    const net = i ? 148.6 : 20.66;
    const vat = Math.round(net * 21) / 100;
    const [inv] = await ins("invoices", [{ customer_id: c.id, customer_snapshot: snap, issue_date: d(-10 + i), due_date: d(20 + i), vat_category: "S", total_excl: net, total_vat: vat, total_incl: net + vat, payable: net + vat, vat_breakdown: [{ rate: "21.00", category: "S", taxable: net.toFixed(2), vat: vat.toFixed(2) }] }]);
    if (!inv) continue;
    await ins("invoice_lines", [{ invoice_id: inv.id, name: i ? "Gepersonaliseerde sleutelhanger" : "Naambordje deur", quantity: i ? 20 : 1, unit_price: i ? 7.43 : 20.66, vat_rate: 21, net }]);
    await sb.rpc("finalize_invoice", { p_id: inv.id });
    if (!i) await sb.rpc("record_payment", { p_org: id, payment: { invoice_id: inv.id, amount: net + vat, date: d(-8), method: "bank" } });
  }
  return id;
}
