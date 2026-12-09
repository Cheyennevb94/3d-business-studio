/* eslint-disable @typescript-eslint/no-explicit-any */
export type Row = Record<string, any> & { id: string };
export interface Org extends Row {
  name: string; is_demo: boolean; owner_name: string | null; logo_path: string | null; street: string | null; postal_code: string | null; city: string | null;
  country: string; enterprise_number: string | null; vat_number: string | null; vat_regime: "normal" | "franchise" | "exempt_art44"; phone: string | null;
  email: string | null; website: string | null; iban: string | null; bic: string | null; payment_terms_days: number; terms_conditions: string | null;
  quote_text: string | null; invoice_text: string | null; brand_primary: string; brand_accent: string; invoice_template: string; default_price_mode: "excl" | "incl";
  default_vat_rate: number; oss_registered: boolean; vat_rate_overrides: Record<string, number>; locale: string; calc_defaults: Record<string, any>;
  automations: Record<string, boolean>; payment_methods: Record<string, boolean>; peppol_settings: Record<string, any>; etsy_settings: Record<string, any>;
  onboarding_completed: boolean;
}
export type Role = "owner" | "admin" | "staff" | "accountant";

export const QUOTE_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: "Concept", tone: "gray" }, sent: { label: "Verzonden", tone: "blue" }, viewed: { label: "Bekeken", tone: "violet" },
  accepted: { label: "Geaccepteerd", tone: "green" }, rejected: { label: "Geweigerd", tone: "red" }, expired: { label: "Verlopen", tone: "amber" },
  converted_order: { label: "Omgezet naar bestelling", tone: "green" }, converted_invoice: { label: "Omgezet naar factuur", tone: "green" },
};
export const INVOICE_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: "Concept", tone: "gray" }, final: { label: "Definitief", tone: "blue" }, sent: { label: "Verzonden", tone: "violet" },
  partially_paid: { label: "Deels betaald", tone: "amber" }, paid: { label: "Betaald", tone: "green" }, cancelled: { label: "Geannuleerd", tone: "red" },
  credited: { label: "Gecrediteerd", tone: "red" },
};
export const DOC_TYPES: Record<string, string> = {
  invoice: "Factuur", deposit: "Voorschotfactuur", final: "Eindfactuur", proforma: "Pro-formafactuur", credit_note: "Creditnota", delivery_note: "Leveringsbon",
};
export const ORDER_STATUS: { value: string; label: string; tone: string }[] = [
  { value: "new", label: "Nieuwe aanvraag", tone: "gray" },
  { value: "quoted", label: "Offerte gemaakt", tone: "blue" },
  { value: "awaiting_approval", label: "Wachten op goedkeuring", tone: "violet" },
  { value: "awaiting_payment", label: "Wachten op betaling", tone: "amber" },
  { value: "ready_to_print", label: "Klaar om te printen", tone: "blue" },
  { value: "printing", label: "Aan het printen", tone: "violet" },
  { value: "post_processing", label: "Nabewerking", tone: "amber" },
  { value: "ready_to_ship", label: "Klaar voor verzending", tone: "blue" },
  { value: "shipped", label: "Verzonden", tone: "green" },
  { value: "delivered", label: "Afgeleverd", tone: "green" },
  { value: "cancelled", label: "Geannuleerd", tone: "red" },
];
export const EXPENSE_CATEGORIES: Record<string, string> = {
  printers: "Printers", filament: "Filament", electricity: "Elektriciteit", shipping: "Verzendkosten", packaging: "Verpakkingen", repairs: "Reparaties",
  software: "Softwareabonnementen", stl: "STL-bestanden", etsy: "Etsy-kosten", other: "Andere bedrijfskosten",
};
export const PAYMENT_METHODS: Record<string, string> = {
  bank: "Bankoverschrijving", cash: "Contant", bancontact: "Bancontact", paypal: "PayPal", stripe: "Stripe", mollie: "Mollie", etsy: "Etsy Payments", other: "Andere",
};
export const MATERIALS = ["PLA", "PLA+", "PLA Silk", "PLA Matte", "PETG", "ABS", "ASA", "TPU", "PA (Nylon)", "PC", "PVA", "HIPS", "CF-composiet", "Andere"];
export const COUNTRIES: Record<string, string> = {
  BE: "België", NL: "Nederland", FR: "Frankrijk", DE: "Duitsland", LU: "Luxemburg", AT: "Oostenrijk", BG: "Bulgarije", HR: "Kroatië", CY: "Cyprus", CZ: "Tsjechië",
  DK: "Denemarken", EE: "Estland", FI: "Finland", GR: "Griekenland", HU: "Hongarije", IE: "Ierland", IT: "Italië", LV: "Letland", LT: "Litouwen", MT: "Malta",
  PL: "Polen", PT: "Portugal", RO: "Roemenië", SK: "Slowakije", SI: "Slovenië", ES: "Spanje", SE: "Zweden", GB: "Verenigd Koninkrijk", CH: "Zwitserland",
  NO: "Noorwegen", US: "Verenigde Staten", CA: "Canada", AU: "Australië", JP: "Japan", OTHER: "Ander land",
};
export function customerName(c: Row | null | undefined): string {
  if (!c) return "—";
  if (c.type === "business" && c.company_name) return c.company_name;
  const n = [c.first_name, c.last_name].filter(Boolean).join(" ");
  return n || c.company_name || c.name || "—";
}
export function customerSnapshot(c: Row) {
  const ship = c.shipping_same ? null : { street: c.shipping_street, postal_code: c.shipping_postal_code, city: c.shipping_city, country: c.shipping_country };
  return {
    id: c.id, name: customerName(c), contact: c.type === "business" ? [c.first_name, c.last_name].filter(Boolean).join(" ") || null : null,
    type: c.type, street: c.billing_street, postal_code: c.billing_postal_code, city: c.billing_city, country: c.billing_country || "BE",
    vat_number: c.vat_number, enterprise_number: c.enterprise_number, email: c.email, phone: c.phone, customer_number: c.customer_number,
    peppol_id: c.peppol_id, language: c.language || "nl", shipping: ship, vat_validated: c.vat_validated,
  };
}
