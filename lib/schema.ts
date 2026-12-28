import { z } from "zod";
import { CURRENCIES } from "./money";

/** Shapes and limits shared by the browser and the server. */

export const CATEGORIES = [
  "starter",
  "main",
  "dessert",
  "alcohol",
  "soft_drink",
  "shared",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Categories guests can leave with one tap. */
export const QUICK_OPT_OUTS = ["alcohol", "starter", "dessert"] as const;
export type QuickOptOut = (typeof QUICK_OPT_OUTS)[number];

export const LIMITS = { party: 60, items: 150, adjustments: 20, name: 40, label: 80 } as const;
const MAX_AMOUNT = 100_000_000; // 1 000 000 kr

const amount = z.number().int().min(0).max(MAX_AMOUNT);
// Lowercase and prefixed, so an id can never collide with a built-in object key.
export const itemId = z.string().regex(/^i[a-z0-9]{6,24}$/);
export const personName = z.string().trim().min(1).max(LIMITS.name);
export const partySize = z.number().int().min(2).max(LIMITS.party);
export const phone = z
  .string()
  .trim()
  .regex(/^(\+?[0-9][0-9 ]{4,19})?$/);

export const itemSchema = z.object({
  id: itemId,
  name: z.string().trim().min(1).max(LIMITS.label),
  quantity: z.number().int().min(1).max(999),
  total: amount,
  category: z.enum(CATEGORIES),
});
export type Item = z.infer<typeof itemSchema>;

export const adjustmentSchema = z.object({
  kind: z.enum(["discount", "fee"]),
  label: z.string().trim().min(1).max(LIMITS.label),
  amount,
});
export type Adjustment = z.infer<typeof adjustmentSchema>;

export function receiptSum(items: { total: number }[], adjustments: Adjustment[]): number {
  return (
    items.reduce((sum, item) => sum + item.total, 0) +
    adjustments.reduce((sum, a) => sum + (a.kind === "discount" ? -a.amount : a.amount), 0)
  );
}

export const contentsSchema = z
  .object({
    currency: z.enum(CURRENCIES),
    items: z.array(itemSchema).min(1).max(LIMITS.items),
    adjustments: z.array(adjustmentSchema).max(LIMITS.adjustments),
    /** What the receipt says, VAT included, before any extra tip. */
    printedTotal: amount,
    tip: amount,
  })
  .refine((c) => new Set(c.items.map((i) => i.id)).size === c.items.length, {
    message: "duplicate item id",
  })
  .refine((c) => receiptSum(c.items, c.adjustments) === c.printedTotal, {
    message: "total mismatch",
  });
export type Contents = z.infer<typeof contentsSchema>;

export const createSchema = z.object({
  hostName: personName,
  phone,
  partySize,
  contents: contentsSchema,
});
export type CreateInput = z.infer<typeof createSchema>;

export const joinSchema = z.object({ name: personName });

const personId = z.string().min(1).max(40);
export const actionSchema = z.discriminatedUnion("type", [
  // Guests may use these on themselves; the host on anyone.
  z.object({
    type: z.literal("setOptOut"),
    personId,
    category: z.enum(QUICK_OPT_OUTS),
    on: z.boolean(),
  }),
  z.object({
    type: z.literal("setChoice"),
    personId,
    itemId,
    choice: z.enum(["mine", "not_mine"]).nullable(),
  }),
  z.object({ type: z.literal("setConfirmed"), personId, confirmed: z.boolean() }),
  // Host only.
  z.object({ type: z.literal("setPartySize"), partySize }),
  z.object({ type: z.literal("addPerson"), name: personName }),
  z.object({ type: z.literal("removePerson"), personId }),
  z.object({ type: z.literal("setPhone"), phone }),
  z.object({ type: z.literal("editContents"), contents: contentsSchema }),
  z.object({ type: z.literal("lock") }),
]);
export type Action = z.infer<typeof actionSchema>;

export const ERROR_CODES = [
  "invalid_input",
  "not_found",
  "not_allowed",
  "locked",
  "party_full",
  "party_too_small",
  "name_taken",
  "unassigned_items",
  "busy",
  "rate_limited",
  "storage_missing",
  "scan_disabled",
  "scan_bad_image",
  "scan_too_large",
  "scan_not_receipt",
  "scan_unreadable",
  "scan_too_long",
  "scan_busy",
  "scan_setup",
  "server_error",
  "offline",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
