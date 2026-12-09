import { describe, expect, it } from "vitest";
import { parseReceiptText, toAmount } from "@/lib/core/receipt";

describe("bonnetje-OCR suggesties", () => {
  it("leest bedragen in Belgisch formaat", () => {
    expect(toAmount("1.234,56")).toBe("1234.56");
    expect(toAmount("12,50")).toBe("12.50");
    expect(toAmount("1,234.56")).toBe("1234.56");
  });
  it("haalt datum, totaal, btw en btw-nummer", () => {
    const g = parseReceiptText(`Filament Shop BV\nBTW BE 0123.456.789\nDatum: 05/11/2026\nFactuur nr: F2026-118\n2x PLA 1kg 39,98\nSubtotaal 33,04\nBTW 21% 6,94\nTotaal te betalen 39,98`);
    expect(g.supplier).toBe("Filament Shop BV");
    expect(g.date).toBe("2026-11-05");
    expect(g.total).toBe("39.98");
    expect(g.vat).toBe("6.94");
    expect(g.vatRate).toBe("21");
    expect(g.vatNumber).toBe("BE0123456789");
    expect(g.invoiceNumber).toBe("F2026-118");
  });
  it("laat onzekere velden leeg", () => {
    const g = parseReceiptText("onleesbaar");
    expect(g.total).toBeNull();
    expect(g.date).toBeNull();
  });
});
