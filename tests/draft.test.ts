import { expect, it } from "vitest";
import {
  absorbDifference,
  blankDraft,
  checkDraft,
  draftFromContents,
  draftFromScan,
  splitIntoUnits,
  type Draft,
} from "@/lib/draft";
import { contentsSchema } from "@/lib/schema";

const draft = (change: Partial<Draft> = {}): Draft => ({
  ...blankDraft(),
  items: [
    { id: "ibeer00001", name: "Beer", quantity: "3", total: "100,00", category: "alcohol" },
    { id: "ipizza0001", name: "Pizza", quantity: "1", total: "200", category: "main" },
  ],
  printedTotal: "300",
  ...change,
});

it("accepts a bill that adds up", () => {
  const { contents, difference } = checkDraft(draft({ tip: "30" }));
  expect(difference).toBe(0);
  expect(contents).toMatchObject({ printedTotal: 30000, tip: 3000 });
  expect(checkDraft(draftFromContents(contents!)).contents).toEqual(contents);
});

it("holds back a bill that does not, until the gap is closed in the open", () => {
  for (const printedTotal of ["350", "250"]) {
    const off = draft({ printedTotal });
    const check = checkDraft(off);
    expect(check.contents).toBeNull();
    const fixed = checkDraft(absorbDifference(off, check.difference!));
    expect(fixed.difference).toBe(0);
    expect(fixed.contents).not.toBeNull();
  }
});

it("holds back missing totals, amounts and names", () => {
  expect(checkDraft(draft({ printedTotal: "" })).contents).toBeNull();
  expect(checkDraft(draft({ tip: "abc" })).contents).toBeNull();
  expect(checkDraft(draft({ items: [] , printedTotal: "0" })).contents).toBeNull();
  const items = draft().items;
  items[0]!.name = " ";
  expect(checkDraft(draft({ items })).contents).toBeNull();
});

it("leaves unreadable scanned amounts blank instead of guessing", () => {
  const scanned = draftFromScan({
    currency: "SEK",
    items: [{ name: "Öl", quantity: 1, total: null, category: "alcohol" }],
    adjustments: [],
    printedTotal: 5000,
  });
  expect(scanned).toMatchObject({ currency: "SEK", printedTotal: "50,00" });
  expect(scanned.items[0]!.total).toBe("");
  expect(checkDraft(scanned).contents).toBeNull();
});

it("splits a line into units without losing an öre", () => {
  const split = splitIntoUnits(draft(), "ibeer00001");
  expect(split.items.map((i) => i.total)).toEqual(["33,34", "33,33", "33,33", "200"]);
  expect(split.items[0]!.id).toBe("ibeer00001");
  expect(checkDraft(split).contents).not.toBeNull();
});

it("is enforced by the server's schema too", () => {
  const { contents } = checkDraft(draft());
  expect(contentsSchema.safeParse({ ...contents, printedTotal: 30001 }).success).toBe(false);
  const twice = [contents!.items[0]!, contents!.items[0]!];
  expect(
    contentsSchema.safeParse({ ...contents, items: twice, printedTotal: 20000 }).success,
  ).toBe(false);
  const bad = [{ ...contents!.items[0]!, id: "__proto__" }];
  expect(contentsSchema.safeParse({ ...contents, items: bad, printedTotal: 10000 }).success).toBe(
    false,
  );
});
