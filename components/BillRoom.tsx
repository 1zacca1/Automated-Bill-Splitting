"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorCode, storage, tokenKey } from "@/lib/client";
import { LIMITS, type Action, type ErrorCode } from "@/lib/schema";
import { t } from "@/lib/strings";
import type { BillView, PublicView } from "@/lib/views";
import { GuestScreen } from "./GuestScreen";
import { HostScreen } from "./HostScreen";
import { ErrorNote, Field } from "./ui";

const POLL_MS = 4000;
const s = t.room;

/** Sends a change. Resolves to an error code, or null when it worked. */
export type Act = (action: Action) => Promise<ErrorCode | null>;

export function BillRoom({ id }: { id: string }) {
  const [token, setToken] = useState(() => storage.get(tokenKey(id)));
  const [view, setView] = useState<BillView | null>(null);
  const [loadError, setLoadError] = useState<ErrorCode | null>(null);
  const [removed, setRemoved] = useState(false);
  const [reloads, setReloads] = useState(0);
  // Requests overlap; whatever left with an old token must not be shown.
  const currentToken = useRef(token);

  const show = useCallback((next: BillView, usedToken: string | null) => {
    if (usedToken !== currentToken.current) return;
    if (usedToken && next.role === "public") {
      storage.remove(tokenKey(next.id));
      currentToken.current = null;
      setToken(null);
      setRemoved(true);
      setView(next);
      return;
    }
    // A slow answer can arrive after a newer one. Never step backwards.
    setView((old) => (old && old.version > next.version ? old : next));
  }, []);

  const finished = view?.status === "locked" || loadError === "not_found";
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      clearTimeout(timer);
      if (document.visibilityState === "visible") {
        try {
          const next = await api.get(id, token);
          if (stopped) return;
          show(next, token);
          setLoadError(null);
        } catch (e) {
          if (stopped) return;
          setLoadError(errorCode(e));
        }
      }
      // A second refresh can finish while this one waited; keep only one timer.
      clearTimeout(timer);
      if (!finished) timer = setTimeout(refresh, POLL_MS);
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id, token, finished, show, reloads]);

  const act: Act = async (action) => {
    try {
      show(await api.act(id, token, action), token);
      return null;
    } catch (e) {
      const code = errorCode(e);
      // Someone changed the bill under us: fetch what it looks like now.
      if (code === "locked" || code === "not_allowed" || code === "not_found") {
        setReloads((n) => n + 1);
      }
      return code;
    }
  };

  if (!view) {
    if (loadError === "not_found") {
      return (
        <div className="notice">
          <h1>{s.missingTitle}</h1>
          <p>{s.missingBody}</p>
          <Link className="button primary" href="/">
            {s.newBill}
          </Link>
        </div>
      );
    }
    if (loadError) {
      return (
        <div className="notice">
          <ErrorNote code={loadError} />
          <button type="button" className="primary" onClick={() => setReloads((n) => n + 1)}>
            {s.retry}
          </button>
        </div>
      );
    }
    return (
      <p className="loading" role="status">
        {s.loading}
      </p>
    );
  }

  return (
    <>
      <div role="status">{loadError && <p className="stale">{s.stale}</p>}</div>
      {view.role === "public" && (
        <JoinScreen
          view={view}
          removed={removed}
          onJoined={(newToken, next) => {
            storage.set(tokenKey(id), newToken);
            currentToken.current = newToken;
            setToken(newToken);
            setView(next);
            window.scrollTo(0, 0);
          }}
        />
      )}
      {view.role === "guest" && <GuestScreen view={view} act={act} />}
      {view.role === "host" && <HostScreen view={view} act={act} />}
    </>
  );
}

function JoinScreen({
  view,
  removed,
  onJoined,
}: {
  view: PublicView;
  removed: boolean;
  onJoined: (token: string, view: BillView) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);

  if (view.status === "locked") {
    return (
      <div className="notice">
        <h1>{s.lockedOutTitle}</h1>
        <p>{s.lockedOutBody(view.hostName)}</p>
      </div>
    );
  }
  if (view.joined >= view.partySize) {
    return (
      <div className="notice">
        <h1>{s.fullTitle}</h1>
        <p>{s.fullBody(view.hostName)}</p>
      </div>
    );
  }

  async function join(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const joined = await api.join(view.id, name);
      onJoined(joined.token, joined.view);
    } catch (e) {
      setError(errorCode(e));
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={join}>
      <header className="hero">
        <p className="brand">{t.appName}</p>
        <h1>{s.joinTitle(view.hostName)}</h1>
        <p>{removed ? s.removed : s.joinBody(view.partySize)}</p>
      </header>
      <Field
        label={s.yourName}
        value={name}
        required
        maxLength={LIMITS.name}
        autoComplete="given-name"
        enterKeyHint="go"
        onChange={(e) => setName(e.target.value)}
      />
      <ErrorNote code={error} />
      <button type="submit" className="primary" disabled={busy || !name.trim()}>
        {busy ? s.joining : s.join}
      </button>
    </form>
  );
}
