import { describe, expect, it } from "vitest";
import {
  computeSplit,
  largestRemainder,
  type Choice,
  type SplitInput,
  type SplitPerson,
} from "@/lib/split";

const person = (
  id: string,
  optOuts: string[] = [],
  choices: Record<string, Choice> = {},
): SplitPerson => ({ id, optOuts, choices });
const item = (id: string, total: number, category = "main") => ({ id, total, category });
const totals = (input: SplitInput) => {
  const r = computeSplit(input);
  return [...r.people, ...r.unjoined].map((s) => s.total);
};
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe("equal start", () => {
  it("divides everything over the full party, joined or not", () => {
    const r = computeSplit({
      items: [item("a", 40000), item("b", 20000, "alcohol")],
      extras: 0,
      partySize: 4,
      people: [person("host")],
    });
    expect(r.people.map((p) => p.total)).toEqual([15000]);
    expect(r.unjoined.map((p) => p.total)).toEqual([15000, 15000, 15000]);
  });

  it("does not change anyone's amount when a guest joins", () => {
    const base = { items: [item("a", 10001)], extras: 0, partySize: 3 };
    expect(totals({ ...base, people: [person("h")] })).toEqual(
      totals({ ...base, people: [person("h"), person("g")] }),
    );
  });
});

describe("opt-outs and claims", () => {
  const items = [item("food", 30000), item("wine", 60000, "alcohol")];

  it("removes a person from a category, unjoined seats still share it", () => {
    expect(
      totals({ items, extras: 0, partySize: 3, people: [person("h"), person("g", ["alcohol"])] }),
    ).toEqual([40000, 10000, 40000]);
  });

  it("removes a person from one item", () => {
    const people = [person("h"), person("g", [], { wine: "not_mine" }), person("x")];
    expect(totals({ items, extras: 0, partySize: 3, people })).toEqual([40000, 10000, 40000]);
  });

  it("divides a claimed item among just the claimers", () => {
    const one = [person("h"), person("g", [], { wine: "mine" }), person("x")];
    expect(totals({ items, extras: 0, partySize: 3, people: one })).toEqual([10000, 70000, 10000]);
    const two = [person("h", [], { wine: "mine" }), person("g", [], { wine: "mine" })];
    expect(totals({ items, extras: 0, partySize: 3, people: two })).toEqual([40000, 40000, 10000]);
  });

  it("lets a claim beat the same person's category opt-out", () => {
    const people = [person("h"), person("g", ["alcohol"], { wine: "mine" })];
    expect(totals({ items, extras: 0, partySize: 2, people })).toEqual([15000, 75000]);
  });

  it("flags items with nobody left and keeps their cost visible", () => {
    const people = [person("h", ["alcohol"]), person("g", [], { wine: "not_mine" })];
    const r = computeSplit({ items, extras: 9000, partySize: 2, people });
    expect(r.unassignedItemIds).toEqual(["wine"]);
    expect(r.unassignedTotal).toBe(66000);
    expect(sum(r.people.map((p) => p.total)) + r.unassignedTotal).toBe(99000);
  });

  it("does not flag an item while an unjoined seat still shares it", () => {
    const people = [person("h", ["alcohol"]), person("g", ["alcohol"])];
    const r = computeSplit({ items, extras: 0, partySize: 3, people });
    expect(r.unassignedItemIds).toEqual([]);
    expect(r.unjoined[0]!.total).toBe(70000);
  });

  it("does not flag free items", () => {
    const people = [person("h", ["dessert"])];
    const free = [item("a", 100), item("cake", 0, "dessert")];
    const r = computeSplit({ items: free, extras: 0, partySize: 1, people });
    expect(r.unassignedItemIds).toEqual([]);
  });
});

describe("tip, fees and discounts", () => {
  const items = [item("food", 20000), item("wine", 20000, "alcohol")];
  const people = [person("h"), person("g", ["alcohol"])];

  it("follow each person's item subtotal", () => {
    const r = computeSplit({ items, extras: 4000, partySize: 2, people });
    expect(r.people.map((p) => [p.items, p.extras, p.total])).toEqual([
      [30000, 3000, 33000],
      [10000, 1000, 11000],
    ]);
  });

  it("work as a discount, down to a free bill", () => {
    expect(totals({ items, extras: -4000, partySize: 2, people })).toEqual([27000, 9000]);
    expect(totals({ items, extras: -40000, partySize: 2, people })).toEqual([0, 0]);
  });

  it("charge no tip to someone with no items", () => {
    const none = [person("h"), person("g", ["main", "alcohol"])];
    expect(totals({ items, extras: 4000, partySize: 2, people: none })).toEqual([44000, 0]);
  });

  it("are split equally when all items are free", () => {
    expect(
      totals({ items: [item("a", 0)], extras: 100, partySize: 3, people: [person("h")] }),
    ).toEqual([34, 33, 33]);
  });

  it("reject a discount larger than the bill", () => {
    expect(() => computeSplit({ items, extras: -40001, partySize: 2, people })).toThrow(RangeError);
  });
});

describe("rounding", () => {
  it("gives leftover öre to the largest remainders, earliest first on ties", () => {
    expect(largestRemainder(100, [1n, 1n, 1n])).toEqual([34, 33, 33]);
    expect(largestRemainder(101, [1n, 1n, 1n])).toEqual([34, 34, 33]);
    expect(largestRemainder(10, [1n, 2n, 4n])).toEqual([1, 3, 6]);
  });

  it("rounds once, so many small items do not pile up on one person", () => {
    const items = Array.from({ length: 90 }, (_, i) => item(`i${i}`, 100));
    expect(totals({ items, extras: 0, partySize: 3, people: [person("h")] })).toEqual([
      3000, 3000, 3000,
    ]);
  });

  it("stays exact with large amounts and awkward party sizes", () => {
    const items = Array.from({ length: 150 }, (_, i) => item(`i${i}`, 99_999_999));
    const people = Array.from({ length: 59 }, (_, i) =>
      person(`p${i}`, [], Object.fromEntries(items.slice(i).map((x) => [x.id, "not_mine"]))),
    );
    const input = { items, extras: 12_345_677, partySize: 60, people };
    expect(sum(totals(input))).toBe(150 * 99_999_999 + 12_345_677);
  });
});

describe("limits", () => {
  it("refuses a party smaller than the people in it", () => {
    expect(() =>
      computeSplit({
        items: [item("a", 1)],
        extras: 0,
        partySize: 1,
        people: [person("a"), person("b")],
      }),
    ).toThrow(RangeError);
  });

  it("refuses fractional amounts", () => {
    expect(() =>
      computeSplit({ items: [item("a", 1.5)], extras: 0, partySize: 1, people: [] }),
    ).toThrow(RangeError);
  });
});

/** Small seeded generator, so a failure can be reproduced. */
function random(seed: number) {
  let a = seed;
  return (max: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % max;
  };
}

it("always adds up exactly, for 5000 random bills", () => {
  const categories = ["starter", "main", "dessert", "alcohol", "other"];
  for (let seed = 1; seed <= 5000; seed++) {
    const r = random(seed);
    const partySize = 1 + r(20);
    const items = Array.from({ length: 1 + r(15) }, (_, i) =>
      item(`i${i}`, r(10) === 0 ? 0 : r(200_000), categories[r(categories.length)]),
    );
    const people = Array.from({ length: r(partySize + 1) }, (_, i) => {
      const choices: Record<string, Choice> = {};
      for (const x of items) {
        const roll = r(8);
        if (roll === 0) choices[x.id] = "mine";
        if (roll === 1) choices[x.id] = "not_mine";
      }
      return person(`p${i}`, categories.filter(() => r(5) === 0), choices);
    });
    const itemsTotal = sum(items.map((i) => i.total));
    const extras = r(2) ? r(50_000) : -r(itemsTotal + 1);
    const input = { items, extras, partySize, people };
    const result = computeSplit(input);
    const everyone = [...result.people, ...result.unjoined];

    expect(everyone.length, `seed ${seed}`).toBe(partySize);
    expect(sum(everyone.map((s) => s.total)) + result.unassignedTotal, `seed ${seed}`).toBe(
      itemsTotal + extras,
    );
    for (const share of everyone) {
      expect(Number.isInteger(share.total) && share.total >= 0, `seed ${seed}`).toBe(true);
      expect(share.items + share.extras, `seed ${seed}`).toBe(share.total);
    }
    expect(computeSplit(input), `seed ${seed}`).toEqual(result);
  }
});
