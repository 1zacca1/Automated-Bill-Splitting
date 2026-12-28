/**
 * The split rules. Pure and deterministic: same bill in, same shares out.
 *
 * Each person's share is kept as an exact fraction until one single rounding at
 * the end, so rounding never piles up across items and the shares always add up
 * to the bill total to the last öre.
 */

export type Choice = "mine" | "not_mine";

export interface SplitItem {
  id: string;
  /** Line total in minor units, >= 0. */
  total: number;
  category: string;
}

export interface SplitPerson {
  id: string;
  optOuts: readonly string[];
  choices: Readonly<Record<string, Choice>>;
}

export interface SplitInput {
  items: readonly SplitItem[];
  /** Tip + fees - discounts, in minor units. May be negative. */
  extras: number;
  partySize: number;
  /** People who have joined. The remaining seats share everything by default. */
  people: readonly SplitPerson[];
}

export interface Share {
  total: number;
  /** total = items + extras */
  items: number;
  extras: number;
  /** Rounded share of each item this person is on. For display only. */
  perItem: Record<string, number>;
}

export interface SplitResult {
  total: number;
  /** Same order as input.people. */
  people: Share[];
  /** One entry for each seat nobody has taken yet. */
  unjoined: Share[];
  /** Items that cost something but have nobody left to pay for them. */
  unassignedItemIds: string[];
  /** The part of the total that belongs to those items. */
  unassignedTotal: number;
}

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
const lcm = (a: bigint, b: bigint): bigint => (a / gcd(a, b)) * b;

/**
 * Divides `amount` (>= 0) in proportion to `weights` using largest remainders.
 * Ties go to the earliest entry. The result always sums to `amount`.
 */
export function largestRemainder(amount: number, weights: readonly bigint[]): number[] {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError("Invalid amount");
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) throw new RangeError("Weights must have a positive sum");
  const exact = weights.map((w) => BigInt(amount) * w);
  const shares = exact.map((x) => Number(x / sum));
  let left = amount - shares.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, rest: x % sum }))
    .sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1));
  for (const { i } of order) {
    if (left <= 0) break;
    shares[i]! += 1;
    left -= 1;
  }
  return shares;
}

/** Seat indexes that pay for an item. Seats after `people` have not joined yet. */
export function seatsOnItem(
  item: SplitItem,
  people: readonly SplitPerson[],
  partySize: number,
): number[] {
  const claimed = people.flatMap((p, i) => (p.choices[item.id] === "mine" ? [i] : []));
  if (claimed.length > 0) return claimed;
  const seats: number[] = [];
  for (let i = 0; i < partySize; i++) {
    const person = people[i];
    const out =
      person !== undefined &&
      (person.choices[item.id] === "not_mine" || person.optOuts.includes(item.category));
    if (!out) seats.push(i);
  }
  return seats;
}

export function computeSplit(input: SplitInput): SplitResult {
  const { items, extras, partySize, people } = input;
  if (!Number.isInteger(partySize) || partySize < 1) throw new RangeError("Invalid party size");
  if (people.length > partySize) throw new RangeError("Party size is below the number of people");
  if (!Number.isSafeInteger(extras)) throw new RangeError("Invalid extras");
  for (const item of items) {
    if (!Number.isSafeInteger(item.total) || item.total < 0) throw new RangeError("Invalid item");
  }

  const itemsTotal = items.reduce((sum, item) => sum + item.total, 0);
  const total = itemsTotal + extras;
  if (total < 0) throw new RangeError("Discounts are larger than the bill");

  const seating = items.map((item) => seatsOnItem(item, people, partySize));
  const denominator = seating.reduce((d, s) => (s.length ? lcm(d, BigInt(s.length)) : d), 1n);

  // Exact item subtotals as numerators over `denominator`. The last slot holds
  // items nobody is on, so their cost stays visible instead of vanishing.
  const weights: bigint[] = Array.from({ length: partySize + 1 }, () => 0n);
  const perItem: Record<string, number>[] = Array.from({ length: partySize }, () => ({}));
  const unassignedItemIds: string[] = [];
  items.forEach((item, index) => {
    const seats = seating[index]!;
    if (seats.length === 0) {
      weights[partySize]! += BigInt(item.total) * denominator;
      if (item.total > 0) unassignedItemIds.push(item.id);
      return;
    }
    const part = BigInt(item.total) * (denominator / BigInt(seats.length));
    for (const seat of seats) {
      weights[seat]! += part;
      perItem[seat]![item.id] = Math.round(item.total / seats.length);
    }
  });

  // Extras follow each person's item subtotal, so the whole total can be divided
  // by the same weights. With no item costs at all, everyone pays equally.
  const finalWeights =
    itemsTotal > 0 ? weights : weights.map((_, i) => (i < partySize ? 1n : 0n));
  const totals = largestRemainder(total, finalWeights);
  const subtotals = largestRemainder(itemsTotal, finalWeights);

  const share = (seat: number): Share => ({
    total: totals[seat]!,
    items: subtotals[seat]!,
    extras: totals[seat]! - subtotals[seat]!,
    perItem: perItem[seat]!,
  });
  const seats = Array.from({ length: partySize }, (_, i) => share(i));
  return {
    total,
    people: seats.slice(0, people.length),
    unjoined: seats.slice(people.length),
    unassignedItemIds,
    unassignedTotal: totals[partySize]!,
  };
}
