import { parseAmount, plainAmount, type Currency } from "./money";
import type { ScannedReceipt } from "./receipt";
import {
  LIMITS,
  contentsSchema,
  receiptSum,
  type Adjustment,
  type Category,
  type Contents,
} from "./schema";
import { largestRemainder } from "./split";
import { t } from "./strings";

/** The bill while someone is typing it: amounts stay as text until it is saved. */
export interface DraftItem {
  id: string;
  name: string;
  quantity: string;
  total: string;
  category: Category;
}
export interface DraftAdjustment {
  id: string;
  kind: Adjustment["kind"];
  label: string;
  amount: string;
}
export interface Draft {
  currency: Currency;
  items: DraftItem[];
  adjustments: DraftAdjustment[];
  printedTotal: string;
  tip: string;
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return "i" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

export const blankItem = (): DraftItem => ({
  id: newId(),
  name: "",
  quantity: "1",
  total: "",
  category: "main",
});

export const blankDraft = (): Draft => ({
  currency: "NOK",
  items: [blankItem()],
  adjustments: [],
  printedTotal: "",
  tip: "",
});

const text = (amount: number | null) => (amount === null ? "" : plainAmount(amount));

export function draftFromScan(scan: ScannedReceipt): Draft {
  return {
    currency: scan.currency ?? "NOK",
    items: scan.items.map((i) => ({
      id: newId(),
      name: i.name,
      quantity: String(i.quantity),
      total: text(i.total),
      category: i.category,
    })),
    adjustments: scan.adjustments.map((a) => ({
      id: newId(),
      kind: a.kind,
      label: a.label,
      amount: text(a.amount),
    })),
    printedTotal: text(scan.printedTotal),
    tip: "",
  };
}

export function draftFromContents(contents: Contents): Draft {
  return {
    currency: contents.currency,
    items: contents.items.map((i) => ({
      ...i,
      quantity: String(i.quantity),
      total: plainAmount(i.total),
    })),
    adjustments: contents.adjustments.map((a) => ({
      id: newId(),
      kind: a.kind,
      label: a.label,
      amount: plainAmount(a.amount),
    })),
    printedTotal: plainAmount(contents.printedTotal),
    tip: contents.tip ? plainAmount(contents.tip) : "",
  };
}

/** A typed amount, or null when it is missing, negative or not a number. */
export function readAmount(value: string): number | null {
  const amount = parseAmount(value);
  return amount !== null && amount >= 0 ? amount : null;
}

export function readQuantity(value: string): number | null {
  const n = /^\d{1,3}$/.test(value.trim()) ? Number(value) : 0;
  return n >= 1 ? n : null;
}

export interface DraftCheck {
  /** Sum of the lines, counting unreadable amounts as zero. */
  sum: number;
  printedTotal: number | null;
  /** printedTotal - sum; null until a total is entered. */
  difference: number | null;
  tip: number | null;
  /** The finished bill, only when everything is filled in and adds up. */
  contents: Contents | null;
}

export function checkDraft(draft: Draft): DraftCheck {
  const items = draft.items.map((i) => ({
    ...i,
    quantity: readQuantity(i.quantity) ?? 0,
    total: readAmount(i.total),
  }));
  const adjustments = draft.adjustments.map((a) => ({
    kind: a.kind,
    label: a.label,
    amount: readAmount(a.amount),
  }));
  const sum = receiptSum(
    items.map((i) => ({ total: i.total ?? 0 })),
    adjustments.map((a) => ({ ...a, amount: a.amount ?? 0 })),
  );
  const printedTotal = readAmount(draft.printedTotal);
  const tip = draft.tip.trim() === "" ? 0 : readAmount(draft.tip);
  const parsed = contentsSchema.safeParse({
    currency: draft.currency,
    items,
    adjustments,
    printedTotal,
    tip,
  });
  return {
    sum,
    printedTotal,
    difference: printedTotal === null ? null : printedTotal - sum,
    tip,
    contents: parsed.success ? parsed.data : null,
  };
}

/** "3 Beer 300" becomes three lines of 100, so each can go to a different person. */
export function splitIntoUnits(draft: Draft, id: string): Draft {
  return {
    ...draft,
    items: draft.items.flatMap((item) => {
      const quantity = readQuantity(item.quantity);
      const total = readAmount(item.total);
      if (item.id !== id || !quantity || total === null) return [item];
      return largestRemainder(total, Array<bigint>(quantity).fill(1n)).map((part, i) => ({
        ...item,
        id: i === 0 ? item.id : newId(),
        name: `${item.name} (${i + 1}/${quantity})`.slice(0, LIMITS.label),
        quantity: "1",
        total: plainAmount(part),
      }));
    }),
  };
}

/** Closes a gap to the printed total openly, as a line everyone can see. */
export function absorbDifference(draft: Draft, difference: number): Draft {
  if (difference > 0) {
    return {
      ...draft,
      items: [
        ...draft.items,
        {
          id: newId(),
          name: t.editor.unlisted,
          quantity: "1",
          total: plainAmount(difference),
          category: "shared",
        },
      ],
    };
  }
  return {
    ...draft,
    adjustments: [
      ...draft.adjustments,
      {
        id: newId(),
        kind: "discount",
        label: t.editor.difference,
        amount: plainAmount(-difference),
      },
    ],
  };
}
