"use client";

import { useId, useState } from "react";
import { formatMoney, roughMoney } from "@/lib/money";
import { QUICK_OPT_OUTS, type Action, type Contents, type ErrorCode } from "@/lib/schema";
import type { Choice } from "@/lib/split";
import { t } from "@/lib/strings";
import type { PersonalView } from "@/lib/views";
import type { Act } from "./BillRoom";
import { ErrorNote } from "./ui";

const s = t.mine;

/** One person's exceptions. Used by guests for themselves and by the host for anyone. */
export function Choices({
  person,
  contents,
  act,
  self,
}: {
  person: PersonalView;
  contents: Contents;
  act: Act;
  self: boolean;
}) {
  // What was just tapped shows at once; the amount follows when the server answers.
  const [pending, setPending] = useState<Record<string, Choice | boolean | null>>({});
  const [error, setError] = useState<ErrorCode | null>(null);

  async function send(key: string, value: Choice | boolean | null, action: Action) {
    setPending((p) => ({ ...p, [key]: value }));
    setError(await act(action));
    setPending((p) => {
      const rest = { ...p };
      delete rest[key];
      return rest;
    });
  }

  const quick = QUICK_OPT_OUTS.filter(
    (category) =>
      person.optOuts.includes(category) || contents.items.some((i) => i.category === category),
  );

  return (
    <div className="stack" aria-busy={Object.keys(pending).length > 0}>
      <div className="toggles">
        {quick.map((category) => {
          const on = category in pending ? pending[category] === true : person.optOuts.includes(category);
          return (
            <button
              key={category}
              type="button"
              className="toggle"
              aria-pressed={on}
              disabled={category in pending}
              onClick={() =>
                send(category, !on, {
                  type: "setOptOut",
                  personId: person.id,
                  category,
                  on: !on,
                })
              }
            >
              <span className="tick" aria-hidden="true" />
              {self ? t.optOuts[category] : t.host.optOuts[category]}
            </button>
          );
        })}
      </div>
      <ErrorNote code={error} />
      <details className="specific" open={!self || undefined}>
        <summary>{s.specific}</summary>
        <p className="hint">{s.specificHint}</p>
        <ul className="lines">
          {contents.items.map((item) => {
            const share = person.share.perItem[item.id];
            const choice =
              item.id in pending ? pending[item.id] : (person.choices[item.id] ?? null);
            return (
              <li key={item.id} className="choice">
                <p className="row">
                  <span>
                    {item.quantity > 1 && `${item.quantity} × `}
                    {item.name}
                  </span>
                  <span className="num">{formatMoney(item.total)}</span>
                </p>
                <p className="hint">
                  {t.categories[item.category]},{" "}
                  {share === undefined
                    ? self
                      ? s.notInShare
                      : s.notInShareOf
                    : self
                      ? s.aboutShare(roughMoney(share))
                      : s.aboutShareOf(roughMoney(share))}
                </p>
                <ChoicePicker
                  name={item.name}
                  value={choice as Choice | null}
                  disabled={item.id in pending}
                  onChange={(next) =>
                    send(item.id, next, {
                      type: "setChoice",
                      personId: person.id,
                      itemId: item.id,
                      choice: next,
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}

function ChoicePicker({
  name,
  value,
  disabled,
  onChange,
}: {
  name: string;
  value: Choice | null;
  disabled: boolean;
  onChange: (value: Choice | null) => void;
}) {
  const group = useId();
  const options: [Choice | null, string][] = [
    [null, s.choiceShared],
    ["mine", s.choiceMine],
    ["not_mine", s.choiceNotMine],
  ];
  return (
    <fieldset className="segments" disabled={disabled}>
      <legend className="visually-hidden">{s.choiceFor(name)}</legend>
      {options.map(([option, label]) => (
        <label key={label}>
          <input
            type="radio"
            name={group}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** The big number, with where it comes from. */
export function Amount({ label, person }: { label: string; person: PersonalView }) {
  const { share } = person;
  const changed = person.optOuts.length > 0 || Object.keys(person.choices).length > 0;
  return (
    <section className="amount" aria-live="polite" aria-atomic="true">
      <h1>{label}</h1>
      <p className="big">{formatMoney(share.total)}</p>
      <p className="hint">{changed ? s.adjusted : s.equal}</p>
      {share.extras !== 0 && (
        <dl>
          <div className="row">
            <dt>{s.items}</dt>
            <dd>{formatMoney(share.items)}</dd>
          </div>
          <div className="row">
            <dt>{s.extras}</dt>
            <dd>{formatMoney(share.extras)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
