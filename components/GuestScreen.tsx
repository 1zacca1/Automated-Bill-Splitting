"use client";

import { useState } from "react";
import { formatMoney, plainAmount } from "@/lib/money";
import type { ErrorCode } from "@/lib/schema";
import { t } from "@/lib/strings";
import type { GuestView } from "@/lib/views";
import type { Act } from "./BillRoom";
import { Amount, Choices } from "./Choices";
import { CopyButton, ErrorNote } from "./ui";

const s = t.mine;

export function GuestScreen({ view, act }: { view: GuestView; act: Act }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const { me } = view;

  if (view.status === "locked") return <PayScreen view={view} />;

  return (
    <div className="stack">
      <p className="brand">{t.room.joinTitle(view.hostName)}</p>
      <Amount label={s.yourPart} person={me} />
      <section className="stack">
        <h2>{s.anythingDifferent}</h2>
        <p className="hint">{s.nothingNeeded}</p>
        <Choices person={me} contents={view.contents} act={act} self />
      </section>
      <ErrorNote code={error} />
      <button
        type="button"
        className={me.confirmed ? "secondary" : "primary"}
        aria-pressed={me.confirmed}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(
            await act({ type: "setConfirmed", personId: me.id, confirmed: !me.confirmed }),
          );
          setBusy(false);
        }}
      >
        {me.confirmed ? `✓ ${s.confirmed}` : s.confirm}
      </button>
      <p className="hint">{s.waiting(view.hostName)}</p>
    </div>
  );
}

function PayScreen({ view }: { view: GuestView }) {
  const { total } = view.me.share;
  const app = t.pay.appName[view.currency];
  return (
    <div className="stack">
      <p className="brand">{t.host.lockedTitle}</p>
      <section className="amount final" role="status">
        <h1>{t.pay.youOwe(view.hostName)}</h1>
        <p className="big">{formatMoney(total)}</p>
      </section>
      {total === 0 ? (
        <p>{t.pay.nothing}</p>
      ) : (
        <>
          <CopyButton className="primary" text={plainAmount(total)} label={t.pay.copyAmount} />
          {view.phone && (
            <CopyButton
              className="secondary"
              text={view.phone.replace(/ /g, "")}
              label={`${t.pay.copyPhone}: ${view.phone}`}
            />
          )}
          <p>
            {view.phone
              ? t.pay.withPhone(app, view.hostName, view.phone)
              : t.pay.withoutPhone(app, view.hostName)}
          </p>
          <p className="hint">{t.pay.note}</p>
        </>
      )}
    </div>
  );
}
