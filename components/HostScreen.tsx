"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { draftFromContents } from "@/lib/draft";
import { formatMoney } from "@/lib/money";
import { LIMITS, phone as phoneSchema, type Action, type ErrorCode } from "@/lib/schema";
import { t } from "@/lib/strings";
import type { HostView } from "@/lib/views";
import { BillEditor } from "./BillEditor";
import type { Act } from "./BillRoom";
import { Amount, Choices } from "./Choices";
import { CopyButton, ErrorNote, Field, Sheet, Stepper } from "./ui";

const s = t.host;
type Person = HostView["people"][number];
type OpenSheet = { kind: "person"; id: string } | { kind: "bill" } | { kind: "lock" } | null;

export function HostScreen({ view, act }: { view: HostView; act: Act }) {
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);

  if (view.status === "locked") return <LockedScreen view={view} />;

  async function run(action: Action): Promise<boolean> {
    setBusy(true);
    const failure = await act(action);
    setError(failure);
    setBusy(false);
    return failure === null;
  }

  const person =
    sheet?.kind === "person" ? view.people.find((p) => p.id === sheet.id) : undefined;
  const blocked = view.unassignedItemIds.length > 0;

  return (
    <div className="stack">
      <Amount label={t.mine.yourPart} person={view.me} />
      <button
        type="button"
        className="secondary"
        onClick={() => setSheet({ kind: "person", id: view.me.id })}
      >
        {s.editMine}
      </button>
      {blocked && <Unassigned view={view} busy={busy} run={run} />}
      <ShareCard id={view.id} />

      <section className="stack">
        <h2 className="row">
          <span>{s.people}</span>
          <span className="hint">{s.joinedOf(view.joined, view.partySize)}</span>
        </h2>
        <ul className="people">
          {view.people.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-label={`${s.edit(p.name)}. ${personStatus(p, view)}. ${formatMoney(p.share.total)}`}
                onClick={() => setSheet({ kind: "person", id: p.id })}
              >
                <span>
                  <strong>{p.name}</strong>
                  <small>{personStatus(p, view)}</small>
                </span>
                <span className="num">{formatMoney(p.share.total)}</span>
              </button>
            </li>
          ))}
          {view.unjoined.length > 0 && (
            <li className="empty-seats">
              <span>{s.notJoined(view.unjoined.length)}</span>
              <span className="num">{seatRange(view.unjoined)}</span>
            </li>
          )}
        </ul>
        <Stepper
          label={s.partySize}
          value={view.partySize}
          min={busy ? view.partySize : Math.max(2, view.joined)}
          max={busy ? view.partySize : LIMITS.party}
          onChange={(partySize) => run({ type: "setPartySize", partySize })}
        />
        {view.unjoined.length > 0 && (
          <AddPerson busy={busy} onAdd={(name) => run({ type: "addPerson", name })} />
        )}
      </section>

      <PhoneForm saved={view.phone} busy={busy} onSave={(phone) => run({ type: "setPhone", phone })} />

      <p className="row grand">
        <span>{s.billTotal}</span>
        <strong>{formatMoney(view.total)}</strong>
      </p>
      <button type="button" className="secondary" onClick={() => setSheet({ kind: "bill" })}>
        {s.editBill}
      </button>
      {!sheet && <ErrorNote code={error} />}
      {blocked && <p className="hint">{s.lockBlocked}</p>}
      <button
        type="button"
        className="primary"
        disabled={blocked || busy}
        onClick={() => setSheet({ kind: "lock" })}
      >
        {s.lock}
      </button>

      {person && (
        <Sheet title={s.editing(person.name)} onClose={() => setSheet(null)}>
          <p className="big small">{formatMoney(person.share.total)}</p>
          <Choices person={person} contents={view.contents} act={act} self={false} />
          <ErrorNote code={error} />
          {person.id !== view.me.id && (
            <button
              type="button"
              className="quiet danger"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(s.removeConfirm(person.name))) return;
                if (await run({ type: "removePerson", personId: person.id })) setSheet(null);
              }}
            >
              {s.removePerson(person.name)}
            </button>
          )}
        </Sheet>
      )}
      {sheet?.kind === "bill" && (
        <Sheet title={t.editor.editTitle} onClose={() => setSheet(null)}>
          <EditBill
            view={view}
            busy={busy}
            error={error}
            onSave={async (action) => {
              if (await run(action)) setSheet(null);
            }}
          />
        </Sheet>
      )}
      {sheet?.kind === "lock" && (
        <Sheet title={s.lockTitle} onClose={() => setSheet(null)}>
          <p>{s.lockBody}</p>
          {view.unjoined.length > 0 && (
            <p className="error-note">{s.lockUnjoined(view.unjoined.length)}</p>
          )}
          <ErrorNote code={error} />
          <button
            type="button"
            className="primary"
            disabled={busy || blocked}
            onClick={() => run({ type: "lock" })}
          >
            {s.lockConfirm}
          </button>
          <button type="button" className="secondary" onClick={() => setSheet(null)}>
            {t.cancel}
          </button>
        </Sheet>
      )}
    </div>
  );
}

function personStatus(p: Person, view: HostView): string {
  const status =
    p.id === view.me.id
      ? s.statusHost
      : p.confirmed
        ? s.statusConfirmed
        : p.addedByHost
          ? s.statusAdded
          : s.statusJoined;
  const changes = Object.keys(p.choices).length;
  return [
    status,
    ...p.optOuts.map((c) => s.optOuts[c]),
    ...(changes ? [s.exceptionCount(changes)] : []),
  ].join(", ");
}

function seatRange(seats: number[]): string {
  const low = Math.min(...seats);
  const high = Math.max(...seats);
  return low === high
    ? s.eachAbout(formatMoney(low))
    : s.eachRange(formatMoney(low), formatMoney(high));
}

function ShareCard({ id }: { id: string }) {
  const url = `${window.location.origin}/b/${id}`;
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(true);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(url, { margin: 2, width: 480 }).then(
      (data) => current && setQr(data),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [url]);

  return (
    <section className="card stack">
      <h2>{s.share}</h2>
      <p className="hint">{s.shareHint}</p>
      {showQr && qr && (
        // eslint-disable-next-line @next/next/no-img-element -- generated in the browser
        <img className="qr" src={qr} alt={s.qrAlt} width={240} height={240} />
      )}
      <div className="pair">
        {typeof navigator.share === "function" ? (
          <button
            type="button"
            className="primary"
            onClick={() => navigator.share({ title: t.appName, url }).catch(() => {})}
          >
            {s.shareLink}
          </button>
        ) : (
          <button type="button" className="secondary" onClick={() => setShowQr(!showQr)}>
            {showQr ? s.hideQr : s.showQr}
          </button>
        )}
        <CopyButton className="secondary" text={url} label={s.copyLink} />
      </div>
      <p className="hint">{s.keepPhone}</p>
    </section>
  );
}

function Unassigned({
  view,
  busy,
  run,
}: {
  view: HostView;
  busy: boolean;
  run: (action: Action) => Promise<boolean>;
}) {
  const items = view.contents.items.filter((i) => view.unassignedItemIds.includes(i.id));
  return (
    <section className="card warning stack" role="alert">
      <h2>{s.unassignedTitle}</h2>
      <p>{s.unassignedBody(formatMoney(view.unassignedTotal))}</p>
      {items.map((item) => (
        <div key={item.id} className="field">
          <label htmlFor={`who-${item.id}`}>
            {s.unassignedPick(item.name)} ({formatMoney(item.total)})
          </label>
          <select
            id={`who-${item.id}`}
            value=""
            disabled={busy}
            onChange={(e) =>
              run({
                type: "setChoice",
                personId: e.target.value,
                itemId: item.id,
                choice: "mine",
              })
            }
          >
            <option value="" disabled>
              {s.pickPerson}
            </option>
            {view.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ))}
    </section>
  );
}

function AddPerson({ busy, onAdd }: { busy: boolean; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  return (
    <details className="specific">
      <summary>{s.addPerson}</summary>
      <form
        className="inline"
        onSubmit={async (event) => {
          event.preventDefault();
          if (name.trim() && (await onAdd(name))) setName("");
        }}
      >
        <Field
          label={s.addPersonName}
          value={name}
          maxLength={LIMITS.name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="secondary" disabled={busy || !name.trim()}>
          {s.add}
        </button>
      </form>
    </details>
  );
}

function PhoneForm({
  saved,
  busy,
  onSave,
}: {
  saved: string;
  busy: boolean;
  onSave: (phone: string) => void;
}) {
  const [phone, setPhone] = useState(saved);
  const valid = phoneSchema.safeParse(phone).success;
  const unchanged = phone.trim() === saved;
  return (
    <form
      className="inline"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSave(phone);
      }}
    >
      <Field
        label={s.phone}
        type="tel"
        autoComplete="tel"
        value={phone}
        maxLength={20}
        error={valid ? null : t.details.phoneInvalid}
        onChange={(e) => setPhone(e.target.value)}
      />
      <button type="submit" className="secondary" disabled={busy || !valid || unchanged}>
        {unchanged && saved ? s.phoneSaved : s.phoneSave}
      </button>
    </form>
  );
}

function EditBill({
  view,
  busy,
  error,
  onSave,
}: {
  view: HostView;
  busy: boolean;
  error: ErrorCode | null;
  onSave: (action: Action) => void;
}) {
  const [draft, setDraft] = useState(() => draftFromContents(view.contents));
  return (
    <BillEditor
      draft={draft}
      onChange={setDraft}
      hint={t.editor.scannedHint}
      submitLabel={t.editor.save}
      busy={busy}
      error={error}
      onSubmit={(contents) => onSave({ type: "editContents", contents })}
    />
  );
}

function LockedScreen({ view }: { view: HostView }) {
  const others = view.people.filter((p) => p.id !== view.me.id);
  return (
    <div className="stack">
      <p className="brand">{s.lockedTitle}</p>
      <section className="amount final">
        <h1>{s.toCollect}</h1>
        <p className="big">{formatMoney(view.total - view.me.share.total)}</p>
      </section>
      <ul className="people">
        {others.map((p) => (
          <li key={p.id} className="settled">
            <span>
              <strong>{p.name}</strong>
              <small>{personStatus(p, view)}</small>
            </span>
            <span className="num">{formatMoney(p.share.total)}</span>
          </li>
        ))}
        {view.unjoined.map((amount, i) => (
          <li key={i} className="settled">
            <span>{s.emptySeat(i + 1)}</span>
            <span className="num">{formatMoney(amount)}</span>
          </li>
        ))}
      </ul>
      <dl>
        <div className="row">
          <dt>{s.yourOwn}</dt>
          <dd>{formatMoney(view.me.share.total)}</dd>
        </div>
        <div className="row grand">
          <dt>{s.billTotal}</dt>
          <dd>{formatMoney(view.total)}</dd>
        </div>
      </dl>
    </div>
  );
}
