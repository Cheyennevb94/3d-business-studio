import { describe, it, expect } from "vitest";
import { computeTotals, determineVat, isValidBelgianEnterpriseNumber, normalizeVatNumber, allocate } from "@/lib/core/vat";
import { D } from "@/lib/core/money";

const s = (d: { toFixed: (n: number) => string }) => d.toFixed(2);

describe("computeTotals – exclusief btw", () => {
  it("rekent eenvoudige factuur 21%", () => {
    const t = computeTotals({ priceMode: "excl", category: "S", lines: [{ quantity: 3, unitPrice: "12.50", vatRate: 21 }] });
    expect(s(t.taxExclusive)).toBe("37.50");
    expect(s(t.vatTotal)).toBe("7.88"); // 7.875 -> half-up 7.88
    expect(s(t.taxInclusive)).toBe("45.38");
    expect(s(t.payable)).toBe("45.38");
  });
  it("gemengde tarieven + lijnkorting % en €", () => {
    const t = computeTotals({
      priceMode: "excl", category: "S",
      lines: [
        { quantity: 2, unitPrice: "10.00", vatRate: 21, discountType: "pct", discountValue: 10 }, // 18.00
        { quantity: 1, unitPrice: "50.00", vatRate: 6, discountType: "amount", discountValue: 5 }, // 45.00
      ],
    });
    expect(s(t.linesNetTotal)).toBe("63.00");
    const b21 = t.breakdown.find((b) => b.rate.eq(21))!;
    const b6 = t.breakdown.find((b) => b.rate.eq(6))!;
    expect(s(b21.vat)).toBe("3.78");
    expect(s(b6.vat)).toBe("2.70");
    expect(s(t.taxInclusive)).toBe("69.48");
  });
  it("documentkorting en verzendkosten proportioneel over tarieven", () => {
    const t = computeTotals({
      priceMode: "excl", category: "S",
      lines: [{ quantity: 1, unitPrice: 75, vatRate: 21 }, { quantity: 1, unitPrice: 25, vatRate: 6 }],
      docDiscountType: "pct", docDiscountValue: 10, shipping: "10", shippingVatRate: "follow",
    });
    // korting 10 -> 7.50 / 2.50 ; verzending 10 -> 7.50 / 2.50
    expect(s(t.docDiscount)).toBe("10.00");
    expect(s(t.shippingNet)).toBe("10.00");
    expect(s(t.taxExclusive)).toBe("100.00");
    expect(s(t.breakdown[0].taxable)).toBe("75.00");
    expect(s(t.vatTotal)).toBe("17.25"); // 15.75 + 1.50
  });
  it("voorschot wordt afgetrokken van te betalen", () => {
    const t = computeTotals({ priceMode: "excl", category: "S", lines: [{ quantity: 1, unitPrice: 100, vatRate: 21 }], prepaid: "30.25" });
    expect(s(t.payable)).toBe("90.75");
  });
  it("creditnota met negatieve bedragen", () => {
    const t = computeTotals({ priceMode: "excl", category: "S", lines: [{ quantity: -1, unitPrice: "19.99", vatRate: 21 }] });
    expect(s(t.taxExclusive)).toBe("-19.99");
    expect(s(t.vatTotal)).toBe("-4.20"); // -4.1979 -> -4.20
  });
  it("vrijstellingsregeling: geen btw", () => {
    const t = computeTotals({ priceMode: "excl", category: "E", forceZero: true, lines: [{ quantity: 2, unitPrice: 15, vatRate: 21 }] });
    expect(s(t.vatTotal)).toBe("0.00");
    expect(s(t.payable)).toBe("30.00");
    expect(t.breakdown[0].category).toBe("E");
  });
});

describe("computeTotals – inclusief btw", () => {
  it("prijs incl. btw blijft exact te betalen (afrondingsbedrag)", () => {
    const t = computeTotals({ priceMode: "incl", category: "S", lines: [{ quantity: 1, unitPrice: "24.99", vatRate: 21 }] });
    // 24.99/1.21 = 20.6528 -> 20.65 ; btw 4.3365 -> 4.34 ; samen 24.99
    expect(s(t.taxExclusive)).toBe("20.65");
    expect(s(t.vatTotal)).toBe("4.34");
    expect(s(t.payable)).toBe("24.99");
  });
  it("veel lijnen incl. btw: te betalen = som van de getoonde prijzen", () => {
    const lines = Array.from({ length: 7 }, (_, i) => ({ quantity: 1, unitPrice: (9.99 + i).toFixed(2), vatRate: 21 }));
    const t = computeTotals({ priceMode: "incl", category: "S", lines });
    const expected = lines.reduce((a, l) => a.plus(D(l.unitPrice)), D(0));
    expect(s(t.payable)).toBe(s(expected));
    // btw = grondslag × tarief, afgerond (BR-CO-17)
    for (const b of t.breakdown) expect(s(b.vat)).toBe(s(b.taxable.mul(b.rate).div(100).toDecimalPlaces(2)));
  });
});

describe("allocate", () => {
  it("verdeelt zonder centverlies", () => {
    const m = allocate([{ key: "a", weight: D(1) }, { key: "b", weight: D(1) }, { key: "c", weight: D(1) }], D("10.00"));
    const total = [...m.values()].reduce((a, b) => a.plus(b), D(0));
    expect(s(total)).toBe("10.00");
  });
});

describe("determineVat", () => {
  const base = { sellerRegime: "normal" as const, supplyKind: "goods" as const };
  it("binnenland", () => expect(determineVat({ ...base, customerType: "private", customerCountry: "BE" }).scenario).toBe("domestic"));
  it("IC-levering enkel met gevalideerd btw-nummer", () => {
    const ok = determineVat({ ...base, customerType: "business", customerCountry: "NL", customerVatNumber: "NL123456789B01", customerVatValidated: true });
    expect(ok.category).toBe("K");
    expect(ok.legalMention).toContain("39bis");
    const nok = determineVat({ ...base, customerType: "business", customerCountry: "NL", customerVatNumber: "NL123456789B01", customerVatValidated: null });
    expect(nok.category).toBe("S");
    expect(nok.needsConfirmation).toBe(false); // Belgische btw is altijd veilig: geen extra bevestiging
  });
  it("EU-particulier onder OSS-drempel: Belgische btw", () => {
    const d = determineVat({ ...base, customerType: "private", customerCountry: "DE", euDistanceSalesYtd: 4000 });
    expect(d.rateCountry).toBe("BE");
  });
  it("EU-particulier boven OSS-drempel: tarief bestemming, bevestiging nodig", () => {
    const d = determineVat({ ...base, customerType: "private", customerCountry: "DE", euDistanceSalesYtd: 12000, ossRegistered: true });
    expect(d.rateCountry).toBe("DE");
    expect(d.defaultRate).toBe(19);
    expect(d.needsConfirmation).toBe(true);
  });
  it("uitvoer enkel na bevestiging", () => {
    expect(determineVat({ ...base, customerType: "private", customerCountry: "US" }).category).toBe("S");
    expect(determineVat({ ...base, customerType: "private", customerCountry: "US", goodsLeaveEU: true }).category).toBe("G");
  });
  it("vrijstellingsregeling", () => {
    const d = determineVat({ ...base, sellerRegime: "franchise", customerType: "private", customerCountry: "BE" });
    expect(d.forceZero).toBe(true);
    expect(d.legalMention).toBe("Bijzondere vrijstellingsregeling kleine ondernemingen");
  });
});

describe("nummers", () => {
  it("ondernemingsnummer mod 97", () => {
    expect(isValidBelgianEnterpriseNumber("0403.170.701")).toBe(true); // bpost? geldig controlegetal
    expect(isValidBelgianEnterpriseNumber("0403.170.702")).toBe(false);
  });
  it("btw-nummer normaliseren", () => {
    expect(normalizeVatNumber("be 0403.170.701")?.full).toBe("BE0403170701");
    expect(normalizeVatNumber("GR123456789")?.country).toBe("EL");
  });
});
