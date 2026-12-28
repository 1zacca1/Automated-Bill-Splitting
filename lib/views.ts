import type { Currency } from "./money";
import type { Contents, QuickOptOut } from "./schema";
import type { Choice, Share } from "./split";

/** What the server sends to each kind of viewer. */

export interface PersonalView {
  id: string;
  name: string;
  optOuts: QuickOptOut[];
  choices: Record<string, Choice>;
  confirmed: boolean;
  share: Share;
}

interface Base {
  id: string;
  version: number;
  status: "open" | "locked";
  hostName: string;
  currency: Currency;
  partySize: number;
  joined: number;
}

/** Someone with the link who has not joined. */
export interface PublicView extends Base {
  role: "public";
}

/** Holds nothing about other guests beyond how many have joined. */
export interface GuestView extends Base {
  role: "guest";
  /** Empty until the bill is locked. */
  phone: string;
  contents: Contents;
  total: number;
  me: PersonalView;
}

export interface HostView extends Base {
  role: "host";
  phone: string;
  contents: Contents;
  total: number;
  me: PersonalView;
  people: (PersonalView & { addedByHost: boolean })[];
  unjoined: number[];
  unassignedItemIds: string[];
  unassignedTotal: number;
}

export type BillView = PublicView | GuestView | HostView;
