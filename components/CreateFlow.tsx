"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DRAFT_KEY, api, errorCode, storage, tokenKey } from "@/lib/client";
import { blankDraft, checkDraft, draftFromScan, type Draft } from "@/lib/draft";
import { preparePhoto } from "@/lib/photo";
import { LIMITS, phone as phoneSchema, type Contents, type ErrorCode } from "@/lib/schema";
import { t } from "@/lib/strings";
import { BillEditor } from "./BillEditor";
import { ErrorNote, Field, Stepper } from "./ui";

type Step = "start" | "reading" | "review" | "details";
interface Saved {
  draft: Draft;
  scanned: boolean;
}

function readSaved(): Saved | null {
  try {
    const saved = JSON.parse(storage.get(DRAFT_KEY) ?? "null") as Saved | null;
    if (saved) checkDraft(saved.draft); // throws if an older version saved something else
    return saved;
  } catch {
    return null;
  }
}

export function CreateFlow({ scanEnabled }: { scanEnabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("start");
  const [work, setWork] = useState<Saved | null>(readSaved);
  const [contents, setContents] = useState<Contents | null>(null);
  const [name, setName] = useState("");
  const [party, setParty] = useState(4);
  const [phone, setPhone] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);

  useEffect(() => {
    if (work) storage.set(DRAFT_KEY, JSON.stringify(work));
    else storage.remove(DRAFT_KEY);
  }, [work]);

  function go(next: Step) {
    setError(null);
    setStep(next);
    window.scrollTo(0, 0);
  }

  async function scan(file: File) {
    go("reading");
    try {
      const receipt = await api.scan(await preparePhoto(file));
      setWork({ draft: draftFromScan(receipt), scanned: true });
      go("review");
    } catch (e) {
      go("start");
      setError(errorCode(e));
    }
  }

  const phoneError = phoneSchema.safeParse(phone).success ? null : t.details.phoneInvalid;

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (!contents || !name.trim() || phoneError) return;
    setCreating(true);
    setError(null);
    try {
      const { id, token } = await api.create({ hostName: name, partySize: party, phone, contents });
      storage.set(tokenKey(id), token);
      storage.remove(DRAFT_KEY);
      router.push(`/b/${id}`);
    } catch (e) {
      setError(errorCode(e));
      setCreating(false);
    }
  }

  if (step === "reading") {
    return (
      <div className="reading" role="status">
        <div className="reading-slip" aria-hidden="true" />
        <h1>{t.start.reading}</h1>
        <p>{t.start.readingHint}</p>
      </div>
    );
  }

  if (step === "review" && work) {
    return (
      <BillEditor
        draft={work.draft}
        onChange={(draft) => setWork({ ...work, draft })}
        title={t.editor.title}
        hint={work.scanned ? t.editor.scannedHint : t.editor.manualHint}
        submitLabel={t.editor.next}
        onSubmit={(done) => {
          setContents(done);
          go("details");
        }}
        onDiscard={() => {
          if (!window.confirm(t.editor.startOverConfirm)) return;
          setWork(null);
          go("start");
        }}
      />
    );
  }

  if (step === "details" && contents) {
    return (
      <form className="stack" onSubmit={create} noValidate>
        <h1>{t.details.title}</h1>
        <Field
          label={t.details.yourName}
          hint={t.details.yourNameHint}
          error={showErrors && !name.trim() ? t.editor.needName : null}
          value={name}
          maxLength={LIMITS.name}
          autoComplete="given-name"
          onChange={(e) => setName(e.target.value)}
        />
        <Stepper
          label={t.details.partySize}
          value={party}
          min={2}
          max={LIMITS.party}
          onChange={setParty}
        />
        <Field
          label={t.details.phone}
          hint={t.details.phoneHint}
          error={showErrors ? phoneError : null}
          value={phone}
          type="tel"
          autoComplete="tel"
          maxLength={20}
          onChange={(e) => setPhone(e.target.value)}
        />
        <ErrorNote code={error} />
        <button type="submit" className="primary" disabled={creating}>
          {creating ? t.details.creating : t.details.create}
        </button>
        <button type="button" className="quiet" onClick={() => go("review")}>
          {t.details.back}
        </button>
      </form>
    );
  }

  return (
    <div className="stack">
      <header className="hero">
        <p className="brand">{t.appName}</p>
        <h1>{t.tagline}</h1>
        <p>{t.start.intro}</p>
      </header>
      <ErrorNote code={error} />
      {work && (
        <button type="button" className="secondary" onClick={() => go("review")}>
          {t.start.resume}
        </button>
      )}
      {scanEnabled ? (
        <>
          <PhotoButton label={t.start.takePhoto} className="primary" camera onPick={scan} />
          <PhotoButton label={t.start.choosePhoto} className="secondary" onPick={scan} />
        </>
      ) : (
        <p className="hint">{t.start.noScan}</p>
      )}
      <button
        type="button"
        className={scanEnabled ? "secondary" : "primary"}
        onClick={() => {
          setWork({ draft: blankDraft(), scanned: false });
          go("review");
        }}
      >
        {t.start.manual}
      </button>
      {scanEnabled && <p className="hint">{t.start.privacy}</p>}
      <section className="how">
        <h2>{t.start.howTitle}</h2>
        <ol>
          {t.start.how.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function PhotoButton({
  label,
  className,
  camera,
  onPick,
}: {
  label: string;
  className: string;
  camera?: boolean;
  onPick: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture={camera ? "environment" : undefined}
        aria-label={label}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
    </>
  );
}
