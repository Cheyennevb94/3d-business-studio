import { D, r2, sum, Decimal, type Num } from "./money";

/**
 * Btw-engine voor een Belgische onderneming.
 *
 * Bronnen (gecontroleerd december 2026):
 * - Btw-Wetboek art. 39 (uitvoer), art. 39bis (intracommunautaire levering), art. 21 §2 (B2B-diensten EU),
 *   art. 56bis (bijzondere vrijstellingsregeling kleine ondernemingen, drempel € 25.000 sinds 1/1/2025).
 * - KB nr. 1 art. 5 (verplichte factuurvermeldingen).
 * - Richtlijn 2006/112/EG + OSS-regeling (drempel € 10.000 EU-breed voor afstandsverkopen B2C).
 * - EN 16931 / Peppol BIS Billing 3.0 (afronding per btw-categorie, PayableRoundingAmount).
 *
 * Belangrijk: de engine past bijzondere regelingen NIET blind toe. Situaties die afhangen van
 * bewijs (VIES-geldigheid, uitvoerbewijs, OSS-registratie) geven `needsConfirmation = true`.
 */

export type VatCategory = "S" | "Z" | "E" | "AE" | "K" | "G" | "O";
// S = standaard, Z = nultarief, E = vrijgesteld, AE = verlegd, K = intracommunautair, G = uitvoer, O = buiten toepassing
export type SellerRegime = "normal" | "franchise" | "exempt_art44";
export type CustomerType = "private" | "business";
export type SupplyKind = "goods" | "services";

export const BE_RATES = [21, 12, 6, 0] as const;

export const EU_COUNTRIES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
] as const;

/** Standaardtarieven EU-lidstaten (stand eind 2026, ter controle — aanpasbaar in Instellingen > Btw). */
export const EU_STANDARD_RATES: Record<string, number> = {
  AT: 20, BE: 21, BG: 20, HR: 25, CY: 19, CZ: 21, DK: 25, EE: 24, FI: 25.5, FR: 20, DE: 19, GR: 24, HU: 27, IE: 23,
  IT: 22, LV: 21, LT: 21, LU: 17, MT: 18, NL: 21, PL: 23, PT: 23, RO: 21, SK: 23, SI: 22, ES: 21, SE: 25,
};

export const isEU = (cc?: string | null) => !!cc && (EU_COUNTRIES as readonly string[]).includes(cc.toUpperCase() === "EL" ? "GR" : cc.toUpperCase());

export const LEGAL_MENTIONS: Record<string, string> = {
  franchise: "Bijzondere vrijstellingsregeling kleine ondernemingen",
  icl: "Vrijgestelde intracommunautaire levering – art. 39bis, eerste lid, 1° van het Btw-Wetboek",
  export: "Vrijstelling van btw – uitvoer, art. 39, §1 van het Btw-Wetboek",
  reverse_eu_services: "Btw verlegd – verlegging van heffing (art. 21, §2 Btw-Wetboek / art. 196 Richtlijn 2006/112/EG)",
  reverse_be: "Verlegging van heffing – medecontractant (art. 51, §2, 5° Btw-Wetboek)",
  oss: "Btw van het land van bestemming aangerekend via de OSS-regeling (Unieregeling)",
  art44: "Vrijgesteld van btw – art. 44 van het Btw-Wetboek",
  outside_scope: "Buiten het toepassingsgebied van de Belgische btw",
};

export interface VatContext {
  sellerRegime: SellerRegime;
  sellerCountry?: string; // standaard BE
  customerType: CustomerType;
  customerCountry: string;
  customerVatNumber?: string | null;
  customerVatValidated?: boolean | null; // resultaat van VIES-controle
  supplyKind: SupplyKind;
  goodsLeaveEU?: boolean | null; // voor uitvoer: is aangetoond dat de goederen de EU verlaten?
  ossRegistered?: boolean;
  euDistanceSalesYtd?: Num; // B2C afstandsverkopen EU (excl. BE) dit jaar
  euDistanceSalesPrevYear?: Num;
  rateOverrides?: Record<string, number>;
}

export interface VatDecision {
  category: VatCategory;
  /** Tarief voor standaard-lijnen. Bij categorie S gebruikt elke lijn haar eigen tarief (BE) of het bestemmingstarief (OSS). */
  rateCountry: string;
  defaultRate: number;
  forceZero: boolean;
  legalMention: string | null;
  needsConfirmation: boolean;
  reasons: string[];
  warnings: string[];
  scenario: "domestic" | "franchise" | "icl" | "eu_b2b_services" | "eu_b2c_be_vat" | "eu_b2c_oss" | "export" | "export_unconfirmed" | "art44" | "non_eu_services";
}

export function determineVat(ctx: VatContext): VatDecision {
  const cc = (ctx.customerCountry || "BE").toUpperCase();
  const seller = (ctx.sellerCountry || "BE").toUpperCase();
  const reasons: string[] = [];
  const warnings: string[] = [];
  const ossThreshold = new Decimal(10000);
  const base = { rateCountry: seller, defaultRate: 21, forceZero: false, needsConfirmation: false, reasons, warnings } as const;

  if (ctx.sellerRegime === "exempt_art44") {
    reasons.push("Je activiteit valt onder de vrijstelling van art. 44.");
    return { ...base, category: "E", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.art44, scenario: "art44" };
  }

  if (ctx.sellerRegime === "franchise") {
    reasons.push("Je gebruikt de bijzondere vrijstellingsregeling voor kleine ondernemingen: je rekent geen btw aan.");
    if (cc !== seller) {
      warnings.push(
        "Grensoverschrijdende verkoop onder de vrijstellingsregeling: controleer of de verkoop in het land van de klant belastbaar is (bv. OSS-drempel of EU-KMO-regeling). Bevestig de behandeling.",
      );
      return { ...base, category: "E", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.franchise, needsConfirmation: true, scenario: "franchise" };
    }
    return { ...base, category: "E", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.franchise, scenario: "franchise" };
  }

  // Normale btw-plichtige
  if (cc === seller) {
    reasons.push("Binnenlandse verkoop: Belgische btw-tarieven.");
    return { ...base, category: "S", legalMention: null, scenario: "domestic" };
  }

  if (isEU(cc)) {
    if (ctx.customerType === "business") {
      const hasVat = !!ctx.customerVatNumber && ctx.customerVatNumber.trim().length > 4;
      if (ctx.supplyKind === "goods") {
        if (hasVat && ctx.customerVatValidated === true) {
          reasons.push("Zakelijke klant in een andere EU-lidstaat met geldig btw-nummer (VIES) en goederen die naar die lidstaat vervoerd worden.");
          warnings.push("Bewaar het vervoersbewijs (bv. verzendbewijs/track-and-trace) als bewijs van de intracommunautaire levering, en vermeld deze levering in je IC-listing.");
          return { ...base, category: "K", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.icl, scenario: "icl" };
        }
        reasons.push(hasVat ? "Zakelijke klant in de EU: btw-nummer nog niet gecontroleerd via VIES, dus Belgische btw." : "Zakelijke klant in de EU zonder btw-nummer: Belgische btw, net als bij een particulier.");
        if (hasVat) warnings.push("Wil je 0% btw (intracommunautaire levering)? Controleer dan het btw-nummer van de klant via VIES. Zonder controle wordt gewoon Belgische btw aangerekend.");
        return { ...base, category: "S", legalMention: null, scenario: "eu_b2c_be_vat" };
      }
      // diensten B2B EU
      if (hasVat && ctx.customerVatValidated === true) {
        reasons.push("Dienst aan een btw-plichtige in een andere EU-lidstaat: btw verlegd naar de klant.");
        return { ...base, category: "AE", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.reverse_eu_services, scenario: "eu_b2b_services" };
      }
      if (hasVat) warnings.push("Wil je de btw verleggen naar de klant? Controleer dan eerst het btw-nummer via VIES. Zonder controle wordt gewoon Belgische btw aangerekend.");
      return { ...base, category: "S", legalMention: null, scenario: "eu_b2c_be_vat" };
    }

    // B2C binnen EU
    if (ctx.supplyKind === "goods") {
      const ytd = D(ctx.euDistanceSalesYtd);
      const prev = D(ctx.euDistanceSalesPrevYear);
      const overThreshold = ytd.gt(ossThreshold) || prev.gt(ossThreshold);
      if (overThreshold || ctx.ossRegistered) {
        const rate = ctx.rateOverrides?.[cc] ?? EU_STANDARD_RATES[cc === "EL" ? "GR" : cc] ?? 21;
        reasons.push(
          overThreshold
            ? "Je afstandsverkopen aan EU-particulieren overschrijden € 10.000: btw van het land van bestemming (OSS)."
            : "Je bent geregistreerd voor OSS en hebt gekozen voor heffing in het land van bestemming.",
        );
        warnings.push(`Controleer het tarief van ${cc} (${rate}% standaardtarief). Verlaagde tarieven in het land van bestemming moet je zelf bevestigen.`);
        if (!ctx.ossRegistered) warnings.push("Je bent niet geregistreerd als OSS-gebruiker in de instellingen. Registreer je via MyMinfin of laat je registreren in het land van bestemming.");
        return { ...base, category: "S", rateCountry: cc, defaultRate: rate, legalMention: LEGAL_MENTIONS.oss, needsConfirmation: true, scenario: "eu_b2c_oss" };
      }
      reasons.push("Verkoop aan een EU-particulier onder de OSS-drempel van € 10.000: Belgische btw.");
      if (ytd.gt(ossThreshold.mul(0.8))) warnings.push(`Je zit op ${ytd.toFixed(2)} van de € 10.000 OSS-drempel. Na overschrijding geldt de btw van het land van bestemming.`);
      return { ...base, category: "S", legalMention: null, scenario: "eu_b2c_be_vat" };
    }
    reasons.push("Dienst aan een EU-particulier: in de regel Belgische btw (algemene regel, art. 21bis). Controleer bij specifieke diensten.");
    return { ...base, category: "S", legalMention: null, scenario: "eu_b2c_be_vat" };
  }

  // Buiten de EU
  if (ctx.supplyKind === "goods") {
    if (ctx.goodsLeaveEU === true) {
      reasons.push("Goederen worden uitgevoerd buiten de EU: vrijgesteld (art. 39).");
      warnings.push("Bewaar het uitvoerbewijs (douaneaangifte / bewijs van de vervoerder).");
      return { ...base, category: "G", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.export, scenario: "export" };
    }
    reasons.push("Klant buiten de EU, maar uitvoer is nog niet bevestigd. Voorlopig met Belgische btw.");
    warnings.push("Vink 'goederen verlaten de EU (uitvoerbewijs aanwezig)' aan om de uitvoervrijstelling toe te passen.");
    return { ...base, category: "S", legalMention: null, scenario: "export_unconfirmed" };
  }
  if (ctx.customerType === "business") {
    reasons.push("Dienst aan een ondernemer buiten de EU: niet belastbaar in België (art. 21, §2).");
    return { ...base, category: "O", defaultRate: 0, forceZero: true, legalMention: LEGAL_MENTIONS.outside_scope, needsConfirmation: true, scenario: "non_eu_services" };
  }
  reasons.push("Dienst aan een particulier buiten de EU: controleer de plaats van dienst.");
  return { ...base, category: "S", legalMention: null, needsConfirmation: true, scenario: "non_eu_services" };
}

// ---------------------------------------------------------------- totalen

export type DiscountType = "pct" | "amount" | null | undefined;

export interface LineInput {
  quantity: Num;
  unitPrice: Num; // in de prijsmodus van het document (excl of incl)
  vatRate: Num; // percentage, bv. 21
  discountType?: DiscountType;
  discountValue?: Num;
}

export interface DocInput {
  lines: LineInput[];
  priceMode: "excl" | "incl";
  category: VatCategory; // uit determineVat
  forceZero?: boolean;
  docDiscountType?: DiscountType;
  docDiscountValue?: Num;
  shipping?: Num; // in prijsmodus van het document
  shippingVatRate?: Num | "follow"; // "follow" = volgt het tarief van de goederen (proportioneel)
  prepaid?: Num; // reeds betaalde voorschotten (incl. btw)
}

export interface LineResult {
  gross: Decimal; // qty × prijs (prijsmodus)
  discount: Decimal; // lijnkorting (prijsmodus)
  net: Decimal; // excl. btw, afgerond
  vatRate: Decimal;
  lineTotalInModeAfterDiscount: Decimal;
}

export interface VatBreakdownRow {
  rate: Decimal;
  category: VatCategory;
  taxable: Decimal;
  vat: Decimal;
  allowance: Decimal; // documentkorting excl. btw voor dit tarief
  charge: Decimal; // verzendkosten excl. btw voor dit tarief
}

export interface DocTotals {
  lines: LineResult[];
  linesNetTotal: Decimal; // som lijnen excl. btw (BT-106)
  docDiscount: Decimal; // documentkorting excl. btw (BT-107)
  shippingNet: Decimal; // verzendkosten excl. btw (BT-108)
  taxExclusive: Decimal; // BT-109
  vatTotal: Decimal; // BT-110
  taxInclusive: Decimal; // BT-112
  rounding: Decimal; // BT-114
  prepaid: Decimal; // BT-113
  payable: Decimal; // BT-115
  breakdown: VatBreakdownRow[];
}

const hundred = new Decimal(100);

function lineDiscount(gross: Decimal, type: DiscountType, value: Num): Decimal {
  if (!type || !value) return new Decimal(0);
  if (type === "pct") return r2(gross.mul(D(value)).div(hundred));
  return r2(D(value));
}

/**
 * Berekent totalen volgens EN 16931:
 * - lijnbedragen excl. btw afgerond op 2 decimalen;
 * - documentkorting en verzendkosten proportioneel verdeeld over de btw-tarieven;
 * - btw per tarief = belastbare grondslag × tarief, afgerond (BR-CO-17);
 * - bij prijzen incl. btw wordt een eventueel afrondingsverschil van een cent als afrondingsbedrag (BT-114) getoond,
 *   zodat het te betalen bedrag gelijk blijft aan wat de klant zag.
 */
export function computeTotals(doc: DocInput): DocTotals {
  const zero = !!doc.forceZero;
  const incl = doc.priceMode === "incl";
  const lines: LineResult[] = doc.lines.map((l) => {
    const rate = zero ? new Decimal(0) : D(l.vatRate);
    const gross = r2(D(l.quantity).mul(D(l.unitPrice)));
    const disc = lineDiscount(gross, l.discountType, l.discountValue);
    const after = gross.minus(disc);
    const net = incl ? r2(after.div(hundred.plus(rate).div(hundred))) : after;
    return { gross, discount: disc, net, vatRate: rate, lineTotalInModeAfterDiscount: after };
  });

  // groepeer per tarief, in prijsmodus en excl.
  const groups = new Map<string, { rate: Decimal; net: Decimal; mode: Decimal }>();
  for (const l of lines) {
    const k = l.vatRate.toString();
    const g = groups.get(k) ?? { rate: l.vatRate, net: new Decimal(0), mode: new Decimal(0) };
    g.net = g.net.plus(l.net);
    g.mode = g.mode.plus(l.lineTotalInModeAfterDiscount);
    groups.set(k, g);
  }
  const modeTotal = sum([...groups.values()].map((g) => g.mode));

  // documentkorting (in prijsmodus) proportioneel verdelen
  let docDiscMode = new Decimal(0);
  if (doc.docDiscountType && doc.docDiscountValue) {
    docDiscMode = doc.docDiscountType === "pct" ? r2(modeTotal.mul(D(doc.docDiscountValue)).div(hundred)) : r2(D(doc.docDiscountValue));
    if (docDiscMode.gt(modeTotal)) docDiscMode = modeTotal;
  }
  const shippingMode = r2(D(doc.shipping));

  const allocations = allocate(
    [...groups.values()].map((g) => ({ key: g.rate.toString(), weight: g.mode })),
    docDiscMode,
  );
  let shipAlloc: Map<string, Decimal>;
  if (shippingMode.gt(0)) {
    if (doc.shippingVatRate === undefined || doc.shippingVatRate === "follow" || zero) {
      if (groups.size === 0) {
        const rate = zero ? new Decimal(0) : new Decimal(21);
        groups.set(rate.toString(), { rate, net: new Decimal(0), mode: new Decimal(0) });
      }
      shipAlloc = allocate([...groups.values()].map((g) => ({ key: g.rate.toString(), weight: g.mode.gt(0) ? g.mode : new Decimal(1) })), shippingMode);
    } else {
      const rate = D(doc.shippingVatRate);
      if (!groups.has(rate.toString())) groups.set(rate.toString(), { rate, net: new Decimal(0), mode: new Decimal(0) });
      shipAlloc = new Map([[rate.toString(), shippingMode]]);
    }
  } else shipAlloc = new Map();

  const breakdown: VatBreakdownRow[] = [];
  let docDiscountNet = new Decimal(0);
  let shippingNet = new Decimal(0);
  let rounding = new Decimal(0);
  for (const g of groups.values()) {
    const k = g.rate.toString();
    const dMode = allocations.get(k) ?? new Decimal(0);
    const sMode = shipAlloc.get(k) ?? new Decimal(0);
    const factor = hundred.plus(g.rate).div(hundred);
    const dNet = incl ? r2(dMode.div(factor)) : dMode;
    const sNet = incl ? r2(sMode.div(factor)) : sMode;
    docDiscountNet = docDiscountNet.plus(dNet);
    shippingNet = shippingNet.plus(sNet);
    const taxable = g.net.minus(dNet).plus(sNet);
    const vat = r2(taxable.mul(g.rate).div(hundred));
    if (incl) {
      const expected = g.mode.minus(dMode).plus(sMode);
      rounding = rounding.plus(expected.minus(taxable.plus(vat)));
    }
    breakdown.push({ rate: g.rate, category: g.rate.isZero() && doc.category === "S" ? "Z" : doc.category, taxable, vat, allowance: dNet, charge: sNet });
  }
  breakdown.sort((a, b) => b.rate.comparedTo(a.rate));

  const linesNetTotal = sum(lines.map((l) => l.net));
  const taxExclusive = linesNetTotal.minus(docDiscountNet).plus(shippingNet);
  const vatTotal = sum(breakdown.map((b) => b.vat));
  const taxInclusive = taxExclusive.plus(vatTotal);
  const prepaid = r2(D(doc.prepaid));
  const payable = taxInclusive.plus(rounding).minus(prepaid);
  return { lines, linesNetTotal, docDiscount: docDiscountNet, shippingNet, taxExclusive, vatTotal, taxInclusive, rounding, prepaid, payable, breakdown };
}

/** Verdeel een bedrag proportioneel over gewichten; restcent naar het grootste gewicht (som blijft exact). */
export function allocate(items: { key: string; weight: Decimal }[], amount: Decimal): Map<string, Decimal> {
  const res = new Map<string, Decimal>();
  if (amount.isZero() || items.length === 0) return res;
  const total = sum(items.map((i) => i.weight));
  if (total.isZero()) {
    res.set(items[0].key, amount);
    return res;
  }
  let assigned = new Decimal(0);
  let maxKey = items[0].key;
  let maxW = items[0].weight;
  for (const i of items) {
    const part = r2(amount.mul(i.weight).div(total));
    res.set(i.key, part);
    assigned = assigned.plus(part);
    if (i.weight.gt(maxW)) {
      maxW = i.weight;
      maxKey = i.key;
    }
  }
  const diff = amount.minus(assigned);
  if (!diff.isZero()) res.set(maxKey, (res.get(maxKey) ?? new Decimal(0)).plus(diff));
  return res;
}

/** Btw-nummer normaliseren: "be 0123.456.789" -> { country: "BE", number: "0123456789" } */
export function normalizeVatNumber(input: string | null | undefined): { country: string; number: string; full: string } | null {
  if (!input) return null;
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^([A-Z]{2})([0-9A-Z]{2,13})$/);
  if (!m) return null;
  let country = m[1];
  if (country === "GR") country = "EL";
  return { country, number: m[2], full: country + m[2] };
}

/** Belgisch ondernemingsnummer valideren (mod 97). Formaat 0xxx.xxx.xxx of 1xxx.xxx.xxx */
export function isValidBelgianEnterpriseNumber(input: string | null | undefined): boolean {
  if (!input) return false;
  let s = input.replace(/[^0-9]/g, "");
  if (s.length === 9) s = "0" + s;
  if (s.length !== 10 || !/^[01]/.test(s)) return false;
  const base = parseInt(s.slice(0, 8), 10);
  const check = parseInt(s.slice(8), 10);
  return 97 - (base % 97) === check;
}
