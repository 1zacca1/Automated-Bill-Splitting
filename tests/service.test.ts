import { beforeEach, describe, expect, it } from "vitest";
import type { Action, Contents } from "@/lib/schema";
import { actOnBill, createBill, getBill, joinBill } from "@/lib/service";
import { MemoryStore } from "@/lib/store";
import type { BillView, GuestView, HostView } from "@/lib/views";

const contents: Contents = {
  currency: "NOK",
  items: [
    { id: "ifood0001", name: "Pizza", quantity: 1, total: 60000, category: "main" },
    { id: "iwine0001", name: "Wine", quantity: 1, total: 90000, category: "alcohol" },
  ],
  adjustments: [],
  printedTotal: 150000,
  tip: 0,
};

let store: MemoryStore;
let id: string;
let host: string;

beforeEach(async () => {
  store = new MemoryStore();
  ({ id, token: host } = await createBill(store, {
    hostName: "Host",
    phone: "912 34 567",
    partySize: 3,
    contents,
  }));
});

const hostView = async () => (await getBill(store, id, host)) as HostView;
const join = async (name: string) => {
  const { token, view } = await joinBill(store, id, name);
  return { token, me: (view as GuestView).me.id };
};
const act = (token: string | null, action: Action) => actOnBill(store, id, token, action);
const fails = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toMatchObject({ code });

describe("roles", () => {
  it("uses long random ids and tokens", () => {
    expect(id).toHaveLength(22);
    expect(host).toHaveLength(43);
  });

  it("shows strangers only the basics", async () => {
    const view = await getBill(store, id, null);
    expect(Object.keys(view).sort()).toEqual(
      ["currency", "hostName", "id", "joined", "partySize", "role", "status", "version"].sort(),
    );
    expect((await getBill(store, id, "x".repeat(43))).role).toBe("public");
  });

  it("never sends or stores tokens, and hides other guests from guests", async () => {
    const anna = await join("Anna");
    const bo = await join("Bo");
    await act(bo.token, { type: "setOptOut", personId: bo.me, category: "alcohol", on: true });
    await act(bo.token, {
      type: "setChoice",
      personId: bo.me,
      itemId: "ifood0001",
      choice: "mine",
    });
    const seen = JSON.stringify(await getBill(store, id, anna.token));
    for (const secret of ["Bo", bo.me, "tokenHash", host, anna.token, bo.token, "912"]) {
      expect(seen).not.toContain(secret);
    }
    expect((await getBill(store, id, anna.token) as GuestView).me.optOuts).toEqual([]);
    const hostSees = JSON.stringify(await hostView());
    const stored = (await store.get(id))!.data;
    for (const token of [host, anna.token, bo.token]) {
      expect(hostSees).not.toContain(token);
      expect(stored).not.toContain(token);
    }
    expect(hostSees).not.toContain("tokenHash");
  });

  it("lets guests change only their own choices", async () => {
    const anna = await join("Anna");
    const bo = await join("Bo");
    await fails(
      act(anna.token, { type: "setOptOut", personId: bo.me, category: "alcohol", on: true }),
      "not_allowed",
    );
    const hostOnly: Action[] = [
      { type: "lock" },
      { type: "setPartySize", partySize: 9 },
      { type: "addPerson", name: "X" },
      { type: "removePerson", personId: anna.me },
      { type: "setPhone", phone: "" },
      { type: "editContents", contents },
    ];
    for (const action of hostOnly) await fails(act(anna.token, action), "not_allowed");
    await fails(act(null, { type: "lock" }), "not_allowed");
  });

  it("lets the host fix anyone's choices", async () => {
    const anna = await join("Anna");
    await act(host, { type: "setOptOut", personId: anna.me, category: "alcohol", on: true });
    const view = (await getBill(store, id, anna.token)) as GuestView;
    expect(view.me.share.total).toBe(20000);
  });
});

describe("people", () => {
  it("refuses a full party and a repeated name", async () => {
    await join("Anna");
    await fails(join("anna"), "name_taken");
    await join("Bo");
    await fails(join("Cleo"), "party_full");
  });

  it("never lets the party shrink below the people in it", async () => {
    await join("Anna");
    await join("Bo");
    await fails(act(host, { type: "setPartySize", partySize: 2 }), "party_too_small");
  });

  it("frees the seat and ends access when someone is removed", async () => {
    const anna = await join("Anna");
    await act(host, { type: "removePerson", personId: anna.me });
    expect((await getBill(store, id, anna.token)).role).toBe("public");
    expect((await hostView()).joined).toBe(1);
    await fails(act(host, { type: "removePerson", personId: (await hostView()).me.id }), "not_allowed");
  });
});

describe("locking", () => {
  it("is blocked while an item has nobody on it", async () => {
    await act(host, { type: "setPartySize", partySize: 2 });
    const anna = await join("Anna");
    const me = (await hostView()).me.id;
    for (const personId of [me, anna.me]) {
      await act(host, { type: "setOptOut", personId, category: "alcohol", on: true });
    }
    const view = await hostView();
    expect(view.unassignedItemIds).toEqual(["iwine0001"]);
    expect(view.unassignedTotal).toBe(90000);
    await fails(act(host, { type: "lock" }), "unassigned_items");

    await act(host, { type: "setChoice", personId: me, itemId: "iwine0001", choice: "mine" });
    expect((await act(host, { type: "lock" })).status).toBe("locked");
  });

  it("rejects every change afterwards and reveals the phone number", async () => {
    const anna = await join("Anna");
    expect(((await getBill(store, id, anna.token)) as GuestView).phone).toBe("");
    await act(host, { type: "lock" });
    expect(((await getBill(store, id, anna.token)) as GuestView).phone).toBe("912 34 567");
    const before = await store.get(id);
    await fails(join("Late"), "locked");
    await fails(
      act(anna.token, { type: "setOptOut", personId: anna.me, category: "alcohol", on: true }),
      "locked",
    );
    await fails(act(host, { type: "setPartySize", partySize: 9 }), "locked");
    await fails(act(host, { type: "editContents", contents }), "locked");
    await fails(act(host, { type: "lock" }), "locked");
    expect(await store.get(id)).toEqual(before);
  });
});

it("drops choices for items the host deletes", async () => {
  const anna = await join("Anna");
  await act(anna.token, {
    type: "setChoice",
    personId: anna.me,
    itemId: "iwine0001",
    choice: "mine",
  });
  await act(host, {
    type: "editContents",
    contents: { ...contents, items: [contents.items[0]!], printedTotal: 60000 },
  });
  const view = (await getBill(store, id, anna.token)) as GuestView;
  expect(view.me.choices).toEqual({});
  expect(view.me.share.total).toBe(20000);
});

it("keeps every change when 25 guests join and choose at the same moment", async () => {
  await act(host, { type: "setPartySize", partySize: 26 });
  const guests = await Promise.all(Array.from({ length: 25 }, (_, i) => join(`Guest ${i}`)));
  await Promise.all(
    guests.map((g) =>
      act(g.token, { type: "setOptOut", personId: g.me, category: "alcohol", on: true }),
    ),
  );
  const view = await hostView();
  expect(view.joined).toBe(26);
  expect(view.people.slice(1).every((p) => p.optOuts.includes("alcohol"))).toBe(true);
  expect(view.people.reduce((sum, p) => sum + p.share.total, 0)).toBe(150000);
});

it("reports unknown and malformed bill ids the same way", async () => {
  await fails(getBill(store, "A".repeat(22), host) as Promise<BillView>, "not_found");
  await fails(getBill(store, "../etc", host) as Promise<BillView>, "not_found");
});
