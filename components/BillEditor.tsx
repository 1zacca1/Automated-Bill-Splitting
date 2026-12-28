"use client";

import { useId, useRef, useState } from "react";
import {
  absorbDifference,
  blankItem,
  checkDraft,
  newId,
  readAmount,
  readQuantity,
  splitIntoUnits,
  type Draft,
  type DraftAdjustment,
  type DraftItem,
} from "@/lib/draft";
import { CURRENCIES, formatMoney, plainAmount } from "@/lib/money";
import { CATEGORIES, LIMITS, type Category, type Contents, type ErrorCode } from "@/lib/schema";
import { t } from "@/lib/strings";
import { ErrorNote, Field } from "./ui";

const s = t.editor;

export function BillEditor({
  draft,
  onChange,
  title,
  hint,
  submitLabel,
  onSubmit,
  onDiscard,
  busy,
  error,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  title?: string;
  hint: string;
  submitLabel: string;
  onSubmit: (contents: Contents) => void;
  onDiscard?: () => void;
  busy?: boolean;
  error?: ErrorCode | null;
}) {
  const [showErrors, setShowErrors] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const tipLabel = useId();
  const check = checkDraft(draft);

  const setItem = (id: string, change: Partial<DraftItem>) =>
    onChange({ ...draft, items: draft.items.map((i) => (i.id === id ? { ...i, ...change } : i)) });
  const setAdjustment = (id: string, change: Partial<DraftAdjustment>) =>
    onChange({
      ...draft,
      adjustments: draft.adjustments.map((a) => (a.id === id ? { ...a, ...change } : a)),
    });
  const addAdjustment = (kind: DraftAdjustment["kind"]) =>
    onChange({
      ...draft,
      adjustments: [
        ...draft.adjustments,
        { id: newId(), kind, label: kind === "discount" ? s.discount : s.fee, amount: "" },
      ],
    });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (check.contents) {
      onSubmit(check.contents);
      return;
    }
    setShowErrors(true);
    // Take the host to the first thing that needs fixing.
    requestAnimationFrame(() => {
      const invalid = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      (invalid ?? form.current?.querySelector<HTMLElement>(".balance"))?.focus();
    });
  }

  const tipFor = (percent: number) =>
    // Whole kroner, rounded with integer arithmetic.
    plainAmount(Math.floor(((check.printedTotal ?? check.sum) * percent + 5000) / 10_000) * 100);

  const difference = check.difference;
  const balanced = difference === 0;

  return (
    <form ref={form} className="stack editor" onSubmit={submit} noValidate>
      {title && <h1>{title}</h1>}
      <p className="hint">{hint}</p>

      <fieldset className="segments">
        <legend>{s.currency}</legend>
        {CURRENCIES.map((currency) => (
          <label key={currency}>
            <input
              type="radio"
              name="currency"
              checked={draft.currency === currency}
              onChange={() => onChange({ ...draft, currency })}
            />
            <span>{currency}</span>
          </label>
        ))}
      </fieldset>

      <section className="stack">
        <h2>{s.items}</h2>
        <ul className="lines">
          {draft.items.map((item, index) => {
            const quantity = readQuantity(item.quantity);
            const missingAmount = readAmount(item.total) === null;
            return (
              <li key={item.id}>
                <fieldset className="line">
                  <legend className="visually-hidden">{s.itemNumber(index + 1)}</legend>
                  <Field
                    className="line-name"
                    label={s.itemName}
                    value={item.name}
                    maxLength={LIMITS.label}
                    error={showErrors && !item.name.trim() ? s.needName : null}
                    onChange={(e) => setItem(item.id, { name: e.target.value })}
                  />
                  <Field
                    className="line-quantity"
                    label={s.quantity}
                    value={item.quantity}
                    inputMode="numeric"
                    maxLength={3}
                    error={showErrors && quantity === null ? s.needQuantity : null}
                    onChange={(e) => setItem(item.id, { quantity: e.target.value })}
                  />
                  <Field
                    className="line-total"
                    label={s.lineTotal}
                    value={item.total}
                    inputMode="decimal"
                    placeholder="0,00"
                    error={
                      missingAmount && (showErrors || item.total.trim()) ? s.needAmount : null
                    }
                    onChange={(e) => setItem(item.id, { total: e.target.value })}
                  />
                  <CategorySelect
                    value={item.category}
                    onChange={(category) => setItem(item.id, { category })}
                  />
                  <button
                    type="button"
                    className="quiet danger"
                    aria-label={s.removeItem(item.name)}
                    onClick={() =>
                      onChange({ ...draft, items: draft.items.filter((i) => i.id !== item.id) })
                    }
                  >
                    {t.remove}
                  </button>
                  {quantity !== null &&
                    quantity > 1 &&
                    !missingAmount &&
                    draft.items.length + quantity - 1 <= LIMITS.items && (
                      <button
                        type="button"
                        className="quiet line-wide"
                        onClick={() => onChange(splitIntoUnits(draft, item.id))}
                      >
                        {s.splitUnits(quantity)}
                      </button>
                    )}
                </fieldset>
              </li>
            );
          })}
        </ul>
        {showErrors && draft.items.length === 0 && <p className="error-note">{s.needItems}</p>}
        <button
          type="button"
          className="secondary"
          disabled={draft.items.length >= LIMITS.items}
          onClick={() => onChange({ ...draft, items: [...draft.items, blankItem()] })}
        >
          {s.addItem}
        </button>
      </section>

      <section className="stack">
        <h2>{s.adjustments}</h2>
        {draft.adjustments.map((a) => (
          <fieldset key={a.id} className="line">
            <legend>{a.kind === "discount" ? s.discount : s.fee}</legend>
            <Field
              className="line-label"
              label={s.label}
              value={a.label}
              maxLength={LIMITS.label}
              error={showErrors && !a.label.trim() ? s.needName : null}
              onChange={(e) => setAdjustment(a.id, { label: e.target.value })}
            />
            <Field
              className="line-total"
              label={s.amount}
              value={a.amount}
              inputMode="decimal"
              placeholder="0,00"
              error={
                readAmount(a.amount) === null && (showErrors || a.amount.trim())
                  ? s.needAmount
                  : null
              }
              onChange={(e) => setAdjustment(a.id, { amount: e.target.value })}
            />
            <button
              type="button"
              className="quiet danger line-wide"
              aria-label={s.removeItem(a.label)}
              onClick={() =>
                onChange({
                  ...draft,
                  adjustments: draft.adjustments.filter((other) => other.id !== a.id),
                })
              }
            >
              {t.remove}
            </button>
          </fieldset>
        ))}
        <div className="pair">
          <button
            type="button"
            className="secondary"
            disabled={draft.adjustments.length >= LIMITS.adjustments}
            onClick={() => addAdjustment("discount")}
          >
            {s.addDiscount}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={draft.adjustments.length >= LIMITS.adjustments}
            onClick={() => addAdjustment("fee")}
          >
            {s.addFee}
          </button>
        </div>
      </section>

      <Field
        label={s.printedTotal}
        hint={s.printedTotalHint}
        value={draft.printedTotal}
        inputMode="decimal"
        placeholder="0,00"
        error={
          check.printedTotal === null && (showErrors || draft.printedTotal.trim())
            ? s.needAmount
            : null
        }
        onChange={(e) => onChange({ ...draft, printedTotal: e.target.value })}
      />

      <div
        className={`balance ${balanced ? "ok" : difference === null ? "" : "off"}`}
        role="status"
        tabIndex={-1}
      >
        <p className="row">
          <span>{s.itemsAddUpTo}</span>
          <strong>{formatMoney(check.sum)}</strong>
        </p>
        {difference === null ? (
          <p>{s.enterTotal}</p>
        ) : balanced ? (
          <p>{s.matches}</p>
        ) : (
          <>
            <p>
              <strong>
                {difference > 0
                  ? s.missing(formatMoney(difference))
                  : s.tooMuch(formatMoney(-difference))}
              </strong>
            </p>
            <p>{s.mismatchHint}</p>
            <button
              type="button"
              className="secondary"
              onClick={() => onChange(absorbDifference(draft, difference))}
            >
              {difference > 0 ? s.addMissing : s.addAsDiscount}
            </button>
          </>
        )}
      </div>

      <section className="stack">
        <Field
          label={s.tip}
          hint={s.tipHint}
          value={draft.tip}
          inputMode="decimal"
          placeholder="0,00"
          error={check.tip === null ? s.needAmount : null}
          onChange={(e) => onChange({ ...draft, tip: e.target.value })}
        />
        <div className="chips" role="group" aria-labelledby={tipLabel}>
          <span id={tipLabel} className="visually-hidden">
            {s.tip}
          </span>
          <button type="button" onClick={() => onChange({ ...draft, tip: "" })}>
            {s.noTip}
          </button>
          {[5, 10, 15].map((percent) => (
            <button
              key={percent}
              type="button"
              onClick={() => onChange({ ...draft, tip: tipFor(percent) })}
            >
              {percent} %
            </button>
          ))}
        </div>
      </section>

      <p className="row grand">
        <span>{s.grandTotal}</span>
        <strong>{formatMoney((check.printedTotal ?? check.sum) + (check.tip ?? 0))}</strong>
      </p>

      <div role="alert">
        {showErrors && !check.contents && <p className="error-note">{s.fixFields}</p>}
      </div>
      <ErrorNote code={error ?? null} />
      <button type="submit" className="primary" disabled={busy}>
        {submitLabel}
      </button>
      {onDiscard && (
        <button type="button" className="quiet" onClick={onDiscard}>
          {s.startOver}
        </button>
      )}
    </form>
  );
}

function CategorySelect({
  value,
  onChange,
}: {
  value: Category;
  onChange: (value: Category) => void;
}) {
  const id = useId();
  return (
    <div className="field line-category">
      <label htmlFor={id}>{s.category}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as Category)}>
        {CATEGORIES.map((category) => (
          <option key={category} value={category}>
            {t.categories[category]}
          </option>
        ))}
      </select>
    </div>
  );
}
