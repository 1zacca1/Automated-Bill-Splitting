import { describe, expect, it } from "vitest";
import { formatMoney, parseAmount, plainAmount, roughMoney } from "@/lib/money";

describe("parseAmount", () => {
  it.each([
    ["129", 12900],
    ["129,-", 12900],
    ["129,00", 12900],
    ["129.5", 12950],
    ["1 234,50", 123450],
    ["1\u00a0234,50 kr", 123450],
    ["1.234,50", 123450],
    ["1,234.50", 123450],
    ["1.234", 123400],
    ["12.345.678", 1234567800],
    ["kr 45,5", 4550],
    ["0", 0],
    ["-50,00", -5000],
    ["50,00-", -5000],
    ["0,29", 29],
    ["1.15", 115],
  ])("reads %s", (input, expected) => expect(parseAmount(input)).toBe(expected));

  it.each(["", "abc", "12,3,4", "1.23.45", "12a", ",50", "--5", "12.3456", "9".repeat(20)])(
    "rejects %j",
    (input) => expect(parseAmount(input)).toBeNull(),
  );
});

it("formats without floating point", () => {
  expect(formatMoney(123450)).toBe("1\u00a0234,50\u00a0kr");
  expect(formatMoney(5)).toBe("0,05\u00a0kr");
  expect(formatMoney(-5000)).toBe("-50,00\u00a0kr");
  expect(formatMoney(1_500_000_000_99)).toBe("1\u00a0500\u00a0000\u00a0000,99\u00a0kr");
  expect(plainAmount(123450)).toBe("1234,50");
  expect(roughMoney(4567)).toBe("46\u00a0kr");
});

it("reads back what it writes", () => {
  for (let amount = 0; amount < 200_000; amount += 37) {
    expect(parseAmount(plainAmount(amount))).toBe(amount);
    expect(parseAmount(formatMoney(amount))).toBe(amount);
  }
});
