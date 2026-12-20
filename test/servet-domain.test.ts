import { describe, expect, it } from "vitest";
import { accountKey, totals, type Balance } from "../src/servet/domain.js";

const r = { USD: 50, EUR: 55, GOLD_GRAM: 6000 };

describe("servet domain", () => {
  it("separates personal and company and keeps negatives", () => {
    const t = totals(
      [
        { bank: "QNB", owner: "personal", kind: "Vadesiz", currency: "USD", amount: 100 },
        { bank: "QNB", owner: "company", kind: "Vadesiz", currency: "TRY", amount: 1000 },
        { bank: "QNB", owner: "personal", kind: "Kredi kartı", currency: "TRY", amount: -300 },
      ],
      r,
    );
    expect(t.personal.tryTotal).toBe(5000 - 300);
    expect(t.company.tryTotal).toBe(1000);
    expect(t.all.tryTotal).toBe(5700);
    expect(t.personal.byCurrency.USD).toBe(100);
    expect(t.company.byCurrency).toEqual({ TRY: 1000, USD: 0, EUR: 0, GOLD_GRAM: 0 });
  });

  it("accountKey ignores case, spaces and Turkish letters", () => {
    expect(accountKey({ bank: "Şeker Bank", owner: "company", kind: "Vadesiz", currency: "TRY" })).toBe(
      accountKey({ bank: "seker  bank", owner: "company", kind: "vadesiz", currency: "TRY" }),
    );
    expect(accountKey({ bank: "IŞBANK", owner: "personal", kind: "Vadesiz", currency: "TRY" })).toBe(
      accountKey({ bank: "işbank", owner: "personal", kind: "vadesiz", currency: "TRY" }),
    );
  });
});
