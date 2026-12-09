import { D, r2, sum, Decimal, type Num } from "./money";

/**
 * 3D-print prijscalculator.
 * Definities (duidelijk gescheiden):
 *  - Winstmarge  = winst / verkoopprijs excl. btw      (hoeveel % van de verkoopprijs is winst)
 *  - Opslag      = winst / totale kostprijs            (hoeveel % zet je bovenop je kosten)
 * Verkoopkosten (Etsy-transactiekost, betaalkost) hangen af van de verkoopprijs en worden algebraïsch opgelost,
 * zodat de gekozen marge/opslag ook na die kosten klopt.
 */
export interface FilamentUse { label?: string; pricePerKg: Num; grams: Num; supportGrams?: Num }
export interface CalcInput {
  filaments: FilamentUse[];
  purgeGrams?: Num; // purge / kleurwissel / afval
  failureRatePct?: Num; // verwachte mislukte prints (%)
  printMinutes: Num;
  printerPowerW?: Num;
  kwhPrice?: Num;
  printerPurchasePrice?: Num;
  printerLifetimeHours?: Num;
  maintenancePerHour?: Num;
  wearPerHour?: Num;
  labor: { designMin?: Num; prepMin?: Num; postMin?: Num; assemblyMin?: Num; cleanMin?: Num; packMin?: Num };
  hourlyRate?: Num;
  packaging?: Num;
  shippingCost?: Num; // eigen verzendkost (kosten, niet doorgerekend)
  licenseCost?: Num;
  hardwareCost?: Num; // magneten, schroeven…
  otherCost?: Num;
  piecesPerPrint?: Num; // aantal stuks in deze print
  partsPerProduct?: Num; // aantal onderdelen per eindproduct
  // verkoopkosten (afhankelijk van prijs)
  platformFeePct?: Num; // bv. Etsy 6,5%
  paymentFeePct?: Num;
  paymentFeeFixed?: Num;
  listingFee?: Num;
  vatRate?: Num; // 0 bij vrijstellingsregeling
  target: { mode: "margin" | "markup" | "price"; value: Num }; // value = % of prijs excl. btw
  roundTo?: "none" | "0.05" | "0.10" | "0.50" | "0.99" | "1.00";
}
export interface CalcResult {
  materialCost: Decimal; materialGrams: Decimal; machineCost: Decimal; energyCost: Decimal; depreciationCost: Decimal;
  maintenanceCost: Decimal; laborCost: Decimal; laborMinutes: Decimal; otherCost: Decimal; failureSurcharge: Decimal;
  productionCostPerPrint: Decimal; costPerPart: Decimal; costPerProduct: Decimal;
  priceExcl: Decimal; vat: Decimal; priceIncl: Decimal; salesFees: Decimal; profit: Decimal; marginPct: Decimal; markupPct: Decimal;
  breakEvenExcl: Decimal; breakEvenIncl: Decimal; totalCostPerProduct: Decimal; machineCostPerHour: Decimal; error?: string;
}

const H = new Decimal(100);

export function calculate(i: CalcInput): CalcResult {
  const pieces = Decimal.max(D(i.piecesPerPrint || 1), 1);
  const parts = Decimal.max(D(i.partsPerProduct || 1), 1);
  const hours = D(i.printMinutes).div(60);
  const materialGrams = sum(i.filaments.map((f) => D(f.grams).plus(D(f.supportGrams)))).plus(D(i.purgeGrams));
  const avgPricePerGram = (() => {
    const g = sum(i.filaments.map((f) => D(f.grams).plus(D(f.supportGrams))));
    if (g.isZero()) return i.filaments.length ? D(i.filaments[0].pricePerKg).div(1000) : new Decimal(0);
    return sum(i.filaments.map((f) => D(f.grams).plus(D(f.supportGrams)).mul(D(f.pricePerKg).div(1000)))).div(g);
  })();
  const filamentCost = sum(i.filaments.map((f) => D(f.grams).plus(D(f.supportGrams)).mul(D(f.pricePerKg)).div(1000)));
  const purgeCost = D(i.purgeGrams).mul(avgPricePerGram);
  const materialCost = filamentCost.plus(purgeCost);

  const energyCost = D(i.printerPowerW).div(1000).mul(hours).mul(D(i.kwhPrice));
  const lifetime = D(i.printerLifetimeHours);
  const depreciationPerHour = lifetime.gt(0) ? D(i.printerPurchasePrice).div(lifetime) : new Decimal(0);
  const depreciationCost = depreciationPerHour.mul(hours);
  const maintenanceCost = D(i.maintenancePerHour).plus(D(i.wearPerHour)).mul(hours);
  const machineCost = energyCost.plus(depreciationCost).plus(maintenanceCost);
  const machineCostPerHour = D(i.printerPowerW).div(1000).mul(D(i.kwhPrice)).plus(depreciationPerHour).plus(D(i.maintenancePerHour)).plus(D(i.wearPerHour));

  // mislukte prints: materiaal + machine worden met 1/(1-f) vermenigvuldigd
  const f = Decimal.min(D(i.failureRatePct), 95).div(H);
  const riskBase = materialCost.plus(machineCost);
  const failureSurcharge = f.gt(0) ? riskBase.div(new Decimal(1).minus(f)).minus(riskBase) : new Decimal(0);

  const L = i.labor || {};
  const perPrintLaborMin = D(L.prepMin).plus(D(L.postMin)).plus(D(L.cleanMin));
  const perProductLaborMin = D(L.designMin).plus(D(L.assemblyMin)).plus(D(L.packMin));
  const rate = D(i.hourlyRate).div(60);

  const productionCostPerPrint = materialCost.plus(machineCost).plus(failureSurcharge).plus(perPrintLaborMin.mul(rate));
  const costPerPart = productionCostPerPrint.div(pieces);
  const laborMinutes = perPrintLaborMin.div(pieces).mul(parts).plus(perProductLaborMin);
  const laborCost = laborMinutes.mul(rate);
  const otherCost = D(i.packaging).plus(D(i.shippingCost)).plus(D(i.licenseCost)).plus(D(i.hardwareCost)).plus(D(i.otherCost)).plus(D(i.listingFee));
  const costPerProduct = costPerPart.mul(parts).plus(perProductLaborMin.mul(rate)).plus(otherCost);

  // verkoopkosten: fee = p% × prijs incl. btw + vast
  const v = D(i.vatRate).div(H);
  const feePct = D(i.platformFeePct).plus(D(i.paymentFeePct)).div(H).mul(new Decimal(1).plus(v));
  const feeFixed = D(i.paymentFeeFixed);
  const C = costPerProduct.plus(feeFixed);

  let priceExcl: Decimal;
  let error: string | undefined;
  const t = D(i.target.value);
  if (i.target.mode === "price") priceExcl = t;
  else if (i.target.mode === "margin") {
    const denom = new Decimal(1).minus(t.div(H)).minus(feePct);
    if (denom.lte(0)) { error = "Deze winstmarge is onmogelijk met de huidige verkoopkosten (marge + kosten ≥ 100%)."; priceExcl = new Decimal(0); }
    else priceExcl = C.div(denom);
  } else {
    const u = new Decimal(1).plus(t.div(H));
    const denom = new Decimal(1).minus(feePct.mul(u));
    if (denom.lte(0)) { error = "Deze opslag is onmogelijk met de huidige verkoopkosten."; priceExcl = new Decimal(0); }
    else priceExcl = C.mul(u).div(denom);
  }

  // afronding op prijs incl. btw (psychologische prijzen)
  if (!error && i.roundTo && i.roundTo !== "none" && i.target.mode !== "price") {
    const incl = priceExcl.mul(new Decimal(1).plus(v));
    let rounded: Decimal;
    if (i.roundTo === "0.99") { rounded = incl.floor().plus(0.99); if (rounded.lt(incl)) rounded = rounded.plus(1); }
    else { const step = D(i.roundTo); rounded = incl.div(step).ceil().mul(step); }
    priceExcl = rounded.div(new Decimal(1).plus(v));
  }

  const breakEvenDen = new Decimal(1).minus(feePct);
  const breakEvenExcl = breakEvenDen.gt(0) ? C.div(breakEvenDen) : new Decimal(0);
  const salesFees = priceExcl.mul(feePct).plus(feeFixed);
  const totalCostPerProduct = costPerProduct.plus(salesFees);
  const profit = priceExcl.minus(totalCostPerProduct);
  const marginPct = priceExcl.gt(0) ? profit.div(priceExcl).mul(H) : new Decimal(0);
  const markupPct = totalCostPerProduct.gt(0) ? profit.div(totalCostPerProduct).mul(H) : new Decimal(0);
  const vat = r2(r2(priceExcl).mul(v));
  return {
    materialCost, materialGrams, machineCost, energyCost, depreciationCost, maintenanceCost, laborCost, laborMinutes, otherCost, failureSurcharge,
    productionCostPerPrint, costPerPart, costPerProduct, priceExcl: r2(priceExcl), vat, priceIncl: r2(priceExcl).plus(vat), salesFees, profit,
    marginPct, markupPct, breakEvenExcl: r2(breakEvenExcl.toDecimalPlaces(2, Decimal.ROUND_UP)), breakEvenIncl: r2(breakEvenExcl.mul(new Decimal(1).plus(v))),
    totalCostPerProduct, machineCostPerHour, error,
  };
}
