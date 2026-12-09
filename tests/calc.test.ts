import { describe, it, expect } from "vitest";
import { calculate } from "@/lib/core/calculator";
import { makeStructuredReference, isValidStructuredReference, isValidIBAN, epcPayload } from "@/lib/core/payment-codes";

const base = {
  filaments: [{ pricePerKg: 20, grams: 100 }], printMinutes: 120, printerPowerW: 150, kwhPrice: "0.30",
  printerPurchasePrice: 1200, printerLifetimeHours: 6000, maintenancePerHour: "0.10", labor: { postMin: 15 }, hourlyRate: 30,
  packaging: 1, vatRate: 21,
};

describe("calculator", () => {
  it("kostprijs klopt", () => {
    const r = calculate({ ...base, target: { mode: "margin", value: 0 } });
    // materiaal 2.00, stroom 0.09, afschrijving 0.40, onderhoud 0.20, arbeid 7.50, verpakking 1 => 11.19
    expect(r.costPerProduct.toFixed(2)).toBe("11.19");
    expect(r.priceExcl.toFixed(2)).toBe("11.19");
  });
  it("marge versus opslag", () => {
    const m = calculate({ ...base, target: { mode: "margin", value: 40 } });
    expect(m.marginPct.toFixed(1)).toBe("40.0");
    const u = calculate({ ...base, target: { mode: "markup", value: 40 } });
    expect(u.markupPct.toFixed(0)).toBe("40");
    expect(m.priceExcl.gt(u.priceExcl)).toBe(true);
  });
  it("Etsy-kosten worden mee opgelost", () => {
    const r = calculate({ ...base, platformFeePct: 6.5, paymentFeePct: 4, paymentFeeFixed: "0.30", target: { mode: "margin", value: 30 } });
    expect(r.marginPct.toDecimalPlaces(0).toNumber()).toBe(30);
    expect(r.breakEvenExcl.gt(r.costPerProduct)).toBe(true);
  });
  it("mislukte prints verhogen kost", () => {
    const a = calculate({ ...base, target: { mode: "margin", value: 0 } });
    const b = calculate({ ...base, failureRatePct: 10, target: { mode: "margin", value: 0 } });
    expect(b.costPerProduct.gt(a.costPerProduct)).toBe(true);
  });
  it("psychologische afronding .99", () => {
    const r = calculate({ ...base, target: { mode: "margin", value: 40 }, roundTo: "0.99" });
    expect(r.priceIncl.toFixed(2).endsWith(".99")).toBe(true);
  });
  it("onmogelijke marge geeft fout", () => {
    expect(calculate({ ...base, platformFeePct: 50, target: { mode: "margin", value: 60 } }).error).toBeTruthy();
  });
});

describe("betaalcodes", () => {
  it("OGM", () => {
    const r = makeStructuredReference(2026000123);
    expect(isValidStructuredReference(r)).toBe(true);
    expect(r).toMatch(/^\+\+\+\d{3}\/\d{4}\/\d{5}\+\+\+$/);
  });
  it("IBAN", () => {
    expect(isValidIBAN("BE68 5390 0754 7034")).toBe(true);
    expect(isValidIBAN("BE68 5390 0754 7035")).toBe(false);
  });
  it("EPC", () => {
    const p = epcPayload({ name: "Test BV", iban: "BE68539007547034", bic: "GKCCBEBB", amount: "12.5", text: "Factuur 2026-0001" });
    expect(p.split("\n")[7]).toBe("EUR12.50");
  });
});
