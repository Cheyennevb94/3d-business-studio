import { describe, expect, it } from "vitest";
import { parseCsv, etsyCsvToReceipts } from "@/lib/core/etsy-csv";
import { ledgerToFee } from "@/lib/integrations/etsy";

describe("Etsy CSV", () => {
  it("groepeert artikels per bestelling", () => {
    const csv = `Sale Date,Item Name,Buyer,Quantity,Price,Ship Name,Ship Address1,Ship City,Ship Zipcode,Ship Country,Order ID,Listing ID,Transaction ID,Shipping\n12/05/26,"Vaas, groen",jan,2,15.00,Jan Peeters,Kerkstraat 1,Gent,9000,Belgium,111,555,9,4.50\n12/05/26,Lamp,jan,1,30.00,Jan Peeters,Kerkstraat 1,Gent,9000,Belgium,111,556,10,4.50`;
    const rows = parseCsv(csv);
    expect(rows[0]["Item Name"]).toBe("Vaas, groen");
    const rec = etsyCsvToReceipts(rows, (n) => (n === "Belgium" ? "BE" : null));
    expect(rec).toHaveLength(1);
    expect(rec[0].transactions).toHaveLength(2);
    expect(rec[0].country_iso).toBe("BE");
    expect(rec[0].transactions[0].price.amount).toBe(1500);
    expect(rec[0].total_shipping_cost.amount).toBe(450);
  });
});
describe("Etsy ledger", () => {
  it("herkent kosten en negeert betalingen", () => {
    expect(ledgerToFee({ entry_id: 1, amount: -65, ledger_type: "transaction", create_date: 1764000000, reference_type: "receipt", reference_id: 111 })?.amount).toBe("0.65");
    expect(ledgerToFee({ entry_id: 2, amount: 2000, ledger_type: "sale", create_date: 1764000000 })).toBeNull();
    expect(ledgerToFee({ entry_id: 3, amount: -2000, ledger_type: "disbursement", create_date: 1764000000 })).toBeNull();
  });
});
