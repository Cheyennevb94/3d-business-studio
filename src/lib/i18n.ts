export type Locale = "nl" | "en" | "fr";

const nl = {
  dashboard: "Dashboard", customers: "Klanten", quotes: "Offertes", invoices: "Facturen", orders: "Bestellingen", planning: "Planning",
  calculator: "Prijscalculator", products: "Producten", printers: "Printers", inventory: "Voorraad", expenses: "Uitgaven", vat: "Btw-overzicht",
  exports: "Export & boekhouder", peppol: "Peppol & e-facturen", etsy: "Etsy", settings: "Instellingen", payments: "Betalingen",
  new: "Nieuw", save: "Opslaan", cancel: "Annuleren", delete: "Verwijderen", search: "Zoeken…", saved: "Opgeslagen", saving: "Opslaan…",
  newCustomer: "Nieuwe klant", newQuote: "Nieuwe offerte", newOrder: "Nieuwe bestelling", newInvoice: "Nieuwe factuur", newCalc: "3D-prijsberekening",
  logout: "Afmelden", demoMode: "Demomodus", production: "Productie", more: "Meer", sales: "Verkoop", production_group: "Productie", finance: "Financiën",
};
type Dict = typeof nl;
const en: Dict = {
  dashboard: "Dashboard", customers: "Customers", quotes: "Quotes", invoices: "Invoices", orders: "Orders", planning: "Planning",
  calculator: "Price calculator", products: "Products", printers: "Printers", inventory: "Inventory", expenses: "Expenses", vat: "VAT overview",
  exports: "Export & accountant", peppol: "Peppol & e-invoices", etsy: "Etsy", settings: "Settings", payments: "Payments",
  new: "New", save: "Save", cancel: "Cancel", delete: "Delete", search: "Search…", saved: "Saved", saving: "Saving…",
  newCustomer: "New customer", newQuote: "New quote", newOrder: "New order", newInvoice: "New invoice", newCalc: "3D price calculation",
  logout: "Sign out", demoMode: "Demo mode", production: "Production", more: "More", sales: "Sales", production_group: "Production", finance: "Finance",
};
const fr: Dict = {
  dashboard: "Tableau de bord", customers: "Clients", quotes: "Devis", invoices: "Factures", orders: "Commandes", planning: "Planning",
  calculator: "Calculateur de prix", products: "Produits", printers: "Imprimantes", inventory: "Stock", expenses: "Dépenses", vat: "Aperçu TVA",
  exports: "Export & comptable", peppol: "Peppol & e-factures", etsy: "Etsy", settings: "Paramètres", payments: "Paiements",
  new: "Nouveau", save: "Enregistrer", cancel: "Annuler", delete: "Supprimer", search: "Rechercher…", saved: "Enregistré", saving: "Enregistrement…",
  newCustomer: "Nouveau client", newQuote: "Nouveau devis", newOrder: "Nouvelle commande", newInvoice: "Nouvelle facture", newCalc: "Calcul prix 3D",
  logout: "Se déconnecter", demoMode: "Mode démo", production: "Production", more: "Plus", sales: "Ventes", production_group: "Production", finance: "Finances",
};
export const dictionaries: Record<Locale, Dict> = { nl, en, fr };
export type TKey = keyof Dict;

/** Documentlabels per taal (offerte/factuur-PDF in de taal van de klant). */
export const docLabels = {
  nl: { invoice: "Factuur", deposit: "Voorschotfactuur", final: "Eindfactuur", proforma: "Pro-formafactuur", credit_note: "Creditnota", delivery_note: "Leveringsbon", quote: "Offerte",
    number: "Nummer", date: "Datum", due: "Vervaldatum", delivery: "Leveringsdatum", validUntil: "Geldig tot", customer: "Klant", description: "Omschrijving",
    qty: "Aantal", unitPrice: "Eenheidsprijs", discount: "Korting", vat: "Btw", total: "Totaal", subtotal: "Subtotaal excl. btw", vatAmount: "Btw-bedrag",
    totalIncl: "Totaal incl. btw", prepaid: "Reeds betaald (voorschot)", payable: "Te betalen", shipping: "Verzendkosten", docDiscount: "Korting op totaal",
    payTo: "Gelieve te betalen op", reference: "Mededeling", vatNumber: "Btw-nr.", enterprise: "Ondernemingsnr.", base: "Grondslag", rate: "Tarief",
    creditFor: "Creditnota voor factuur", rounding: "Afronding", page: "Pagina", deposit_req: "Voorschot", notInvoice: "Dit is geen factuur.", scan: "Scan om te betalen" },
  en: { invoice: "Invoice", deposit: "Deposit invoice", final: "Final invoice", proforma: "Pro forma invoice", credit_note: "Credit note", delivery_note: "Delivery note", quote: "Quote",
    number: "Number", date: "Date", due: "Due date", delivery: "Delivery date", validUntil: "Valid until", customer: "Customer", description: "Description",
    qty: "Qty", unitPrice: "Unit price", discount: "Discount", vat: "VAT", total: "Total", subtotal: "Subtotal excl. VAT", vatAmount: "VAT amount",
    totalIncl: "Total incl. VAT", prepaid: "Already paid (deposit)", payable: "Amount due", shipping: "Shipping", docDiscount: "Discount on total",
    payTo: "Please pay to", reference: "Reference", vatNumber: "VAT no.", enterprise: "Company no.", base: "Taxable", rate: "Rate",
    creditFor: "Credit note for invoice", rounding: "Rounding", page: "Page", deposit_req: "Deposit", notInvoice: "This is not an invoice.", scan: "Scan to pay" },
  fr: { invoice: "Facture", deposit: "Facture d'acompte", final: "Facture finale", proforma: "Facture pro forma", credit_note: "Note de crédit", delivery_note: "Bon de livraison", quote: "Devis",
    number: "Numéro", date: "Date", due: "Échéance", delivery: "Date de livraison", validUntil: "Valable jusqu'au", customer: "Client", description: "Description",
    qty: "Qté", unitPrice: "Prix unitaire", discount: "Remise", vat: "TVA", total: "Total", subtotal: "Sous-total HTVA", vatAmount: "Montant TVA",
    totalIncl: "Total TVAC", prepaid: "Déjà payé (acompte)", payable: "À payer", shipping: "Frais d'envoi", docDiscount: "Remise sur le total",
    payTo: "Merci de payer sur", reference: "Communication", vatNumber: "N° TVA", enterprise: "N° d'entreprise", base: "Base", rate: "Taux",
    creditFor: "Note de crédit pour la facture", rounding: "Arrondi", page: "Page", deposit_req: "Acompte", notInvoice: "Ceci n'est pas une facture.", scan: "Scanner pour payer" },
};
export type DocLang = keyof typeof docLabels;
