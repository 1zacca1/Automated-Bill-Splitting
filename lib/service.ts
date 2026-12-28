import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";
import type { Action, Contents, CreateInput, QuickOptOut } from "./schema";
import { computeSplit, type Choice, type Share } from "./split";
import type { BillStore } from "./store";
import type { BillView, GuestView, HostView, PersonalView, PublicView } from "./views";

const BILL_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_SAVE_ATTEMPTS = 40;

interface Person {
  id: string;
  name: string;
  /** null for people the host added by hand: they have no phone of their own. */
  tokenHash: string | null;
  optOuts: QuickOptOut[];
  choices: Record<string, Choice>;
  confirmed: boolean;
}

interface Bill {
  id: string;
  status: "open" | "locked";
  phone: string;
  partySize: number;
  contents: Contents;
  /** The first person is always the host. */
  people: Person[];
}

const secret = (bytes: number) => randomBytes(bytes).toString("base64url");
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function newPerson(name: string, tokenHash: string | null): Person {
  return { id: `p${secret(9)}`, name, tokenHash, optOuts: [], choices: {}, confirmed: false };
}

function findByToken(bill: Bill, token: string | null): Person | null {
  if (!token) return null;
  const given = Buffer.from(hash(token));
  return (
    bill.people.find(
      (p) => p.tokenHash !== null && timingSafeEqual(Buffer.from(p.tokenHash), given),
    ) ?? null
  );
}

async function load(store: BillStore, id: string): Promise<{ bill: Bill; version: number }> {
  const row = /^[\w-]{22}$/.test(id) ? await store.get(id) : null;
  if (!row) throw new AppError("not_found", 404);
  return { bill: JSON.parse(row.data) as Bill, version: row.version };
}

/**
 * Read, change, save - and start over from the fresh bill if someone else saved
 * in between, so simultaneous changes are all kept.
 */
async function update<T>(
  store: BillStore,
  id: string,
  change: (bill: Bill) => T,
): Promise<{ bill: Bill; version: number; result: T }> {
  for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt++) {
    const { bill, version } = await load(store, id);
    const result = change(bill);
    const saved = await store.replace(id, version, JSON.stringify(bill));
    if (saved === "ok") return { bill, version: version + 1, result };
    if (saved === "missing") throw new AppError("not_found", 404);
    await new Promise((r) => setTimeout(r, Math.random() * Math.min(25 * (attempt + 1), 250)));
  }
  throw new AppError("busy", 503);
}

function split(bill: Bill) {
  const { items, adjustments, tip } = bill.contents;
  const extras = adjustments.reduce(
    (sum, a) => sum + (a.kind === "discount" ? -a.amount : a.amount),
    tip,
  );
  return computeSplit({ items, extras, partySize: bill.partySize, people: bill.people });
}

function personalView(person: Person, share: Share): PersonalView {
  const { id, name, optOuts, choices, confirmed } = person;
  return { id, name, optOuts, choices, confirmed, share };
}

function viewFor(bill: Bill, version: number, viewer: Person | null): BillView {
  const host = bill.people[0]!;
  const base = {
    id: bill.id,
    version,
    status: bill.status,
    hostName: host.name,
    currency: bill.contents.currency,
    partySize: bill.partySize,
    joined: bill.people.length,
  };
  if (!viewer) return { ...base, role: "public" } satisfies PublicView;

  const result = split(bill);
  const me = personalView(viewer, result.people[bill.people.indexOf(viewer)]!);
  if (viewer === host) {
    return {
      ...base,
      role: "host",
      phone: bill.phone,
      contents: bill.contents,
      total: result.total,
      me,
      people: bill.people.map((p, i) => ({
        ...personalView(p, result.people[i]!),
        addedByHost: p.tokenHash === null,
      })),
      unjoined: result.unjoined.map((s) => s.total),
      unassignedItemIds: result.unassignedItemIds,
      unassignedTotal: result.unassignedTotal,
    } satisfies HostView;
  }
  return {
    ...base,
    role: "guest",
    phone: bill.status === "locked" ? bill.phone : "",
    contents: bill.contents,
    total: result.total,
    me,
  } satisfies GuestView;
}

export async function createBill(store: BillStore, input: CreateInput) {
  const id = secret(16);
  const token = secret(32);
  const bill: Bill = {
    id,
    status: "open",
    phone: input.phone,
    partySize: input.partySize,
    contents: input.contents,
    people: [newPerson(input.hostName, hash(token))],
  };
  await store.create(id, JSON.stringify(bill), BILL_TTL_SECONDS);
  return { id, token };
}

export async function getBill(store: BillStore, id: string, token: string | null) {
  const { bill, version } = await load(store, id);
  return viewFor(bill, version, findByToken(bill, token));
}

function requireOpen(bill: Bill) {
  if (bill.status !== "open") throw new AppError("locked", 409);
}

function addPerson(bill: Bill, name: string, tokenHash: string | null): Person {
  if (bill.people.length >= bill.partySize) throw new AppError("party_full", 409);
  const key = name.toLocaleLowerCase();
  if (bill.people.some((p) => p.name.toLocaleLowerCase() === key)) {
    throw new AppError("name_taken", 409);
  }
  const person = newPerson(name, tokenHash);
  bill.people.push(person);
  return person;
}

export async function joinBill(store: BillStore, id: string, name: string) {
  const token = secret(32);
  const { bill, version, result } = await update(store, id, (b) => {
    requireOpen(b);
    return addPerson(b, name, hash(token));
  });
  return { token, view: viewFor(bill, version, result) };
}

export async function actOnBill(
  store: BillStore,
  id: string,
  token: string | null,
  action: Action,
): Promise<BillView> {
  const { bill, version, result } = await update(store, id, (b) => {
    const actor = findByToken(b, token);
    if (!actor) throw new AppError("not_allowed", 403);
    const isHost = actor === b.people[0];
    const onSelf = "personId" in action && action.personId === actor.id;
    const selfService =
      action.type === "setOptOut" || action.type === "setChoice" || action.type === "setConfirmed";
    if (!isHost && !(selfService && onSelf)) throw new AppError("not_allowed", 403);
    requireOpen(b);
    apply(b, action);
    return actor;
  });
  return viewFor(bill, version, result);
}

function apply(bill: Bill, action: Action): void {
  const person = (personId: string) => {
    const found = bill.people.find((p) => p.id === personId);
    if (!found) throw new AppError("not_found", 404);
    return found;
  };

  switch (action.type) {
    case "setOptOut": {
      const p = person(action.personId);
      p.optOuts = p.optOuts.filter((c) => c !== action.category);
      if (action.on) p.optOuts.push(action.category);
      p.confirmed = false;
      return;
    }
    case "setChoice": {
      const p = person(action.personId);
      if (!bill.contents.items.some((i) => i.id === action.itemId)) {
        throw new AppError("not_found", 404);
      }
      if (action.choice) p.choices[action.itemId] = action.choice;
      else delete p.choices[action.itemId];
      p.confirmed = false;
      return;
    }
    case "setConfirmed":
      person(action.personId).confirmed = action.confirmed;
      return;
    case "setPartySize":
      if (action.partySize < bill.people.length) throw new AppError("party_too_small", 409);
      bill.partySize = action.partySize;
      return;
    case "addPerson":
      addPerson(bill, action.name, null);
      return;
    case "removePerson": {
      const p = person(action.personId);
      if (p === bill.people[0]) throw new AppError("not_allowed", 403);
      bill.people = bill.people.filter((other) => other !== p);
      return;
    }
    case "setPhone":
      bill.phone = action.phone;
      return;
    case "editContents": {
      bill.contents = action.contents;
      const kept = new Set(action.contents.items.map((i) => i.id));
      for (const p of bill.people) {
        for (const itemId of Object.keys(p.choices)) if (!kept.has(itemId)) delete p.choices[itemId];
        p.confirmed = false;
      }
      return;
    }
    case "lock":
      if (split(bill).unassignedItemIds.length > 0) throw new AppError("unassigned_items", 409);
      bill.status = "locked";
      return;
  }
}
