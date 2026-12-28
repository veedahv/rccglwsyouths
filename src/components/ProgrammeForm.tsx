"use client";

import { useState } from "react";
import { KIND_HELP, KIND_LABEL, MONTH_NAMES, parseDays, type ProgrammeInput } from "@/lib/programmes";
import NamePicker from "./NamePicker";
import { Field, Notice } from "./ui";
import type { Programme, ProgrammeKind, ProgrammePart } from "@/types";

const KINDS: ProgrammeKind[] = ["major", "side", "fellowship"];

interface Props {
  initial?: Programme;
  defaultYear: number;
  /** Pre-filled in "Suggested by" for a new idea: whoever is typing it in. They can change it to the real proposer. */
  defaultSuggestedBy?: string;
  years: number[];
  /** The excos, to suggest names for "Suggested by" and "To be handled by". Names can still be typed. */
  people?: { name: string; note?: string }[];
  /** The year's other programmes, to attach this one to a bigger programme or hold it together with others. */
  others?: { id: string; title: string; partOf?: string }[];
  submitLabel: string;
  onSubmit: (input: ProgrammeInput) => Promise<void>;
  onCancel: () => void;
}

// Used both for suggesting a new programme and for editing one. Only the
// title is required — this is the idea phase, so everything else can be
// vague or left blank and filled in as the plan firms up.
export default function ProgrammeForm({ initial, defaultYear, defaultSuggestedBy, years, people = [], others = [], submitLabel, onSubmit, onCancel }: Props) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [idea, setIdea] = useState(initial?.idea ?? "");
  const [year, setYear] = useState(initial?.year ?? defaultYear);
  const [month, setMonth] = useState<number | null>(initial?.month ?? null);
  const [daysText, setDaysText] = useState((initial?.days ?? []).join(" & "));
  const [timeNote, setTimeNote] = useState(initial?.timeNote ?? "");
  const [budget, setBudget] = useState(initial?.estimatedBudget ? String(initial.estimatedBudget) : "");
  const [suggestedBy, setSuggestedBy] = useState(initial ? initial.suggestedBy ?? initial.createdByName : defaultSuggestedBy ?? "");
  const [kind, setKind] = useState<ProgrammeKind>(initial?.kind ?? "major");
  const [theme, setTheme] = useState(initial?.theme ?? "");
  const [audience, setAudience] = useState(initial?.audience ?? "");
  const [handledBy, setHandledBy] = useState(initial?.handledBy ?? "");
  const [times, setTimes] = useState(String(initial?.timesPerYear ?? 1));
  const [parts, setParts] = useState<ProgrammePart[]>(initial?.parts ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [partOf, setPartOf] = useState(initial?.partOf ?? "");
  const [togetherWith, setTogetherWith] = useState<string[]>(initial?.togetherWith ?? []);
  // A programme can be attached to one that stands on its own, and one that others are attached to cannot itself be attached.
  const hasAttached = !!initial && others.some((o) => o.partOf === initial.id);
  const attachChoices = others.filter((o) => o.id !== initial?.id && !o.partOf);
  const togetherChoices = others.filter((o) => o.id !== initial?.id && o.id !== partOf);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    let days: number[] = [];
    if (month && daysText.trim()) {
      const read = parseDays(daysText, year, month);
      if ("error" in read) {
        setError(read.error);
        return;
      }
      days = read.days;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        title,
        suggestedBy,
        kind,
        theme,
        audience,
        handledBy,
        partOf,
        togetherWith: togetherWith.filter((id) => id !== partOf),
        timesPerYear: Math.max(1, Math.floor(Number(times)) || 1),
        parts,
        notes,
        idea,
        year,
        month,
        days,
        timeNote,
        estimatedBudget: budget ? Math.max(0, Number(budget)) || null : null,
      });
    } catch {
      setError("Couldn't save. Check your connection and try again.");
      setSaving(false);
    }
    // On success the parent closes the form, so there's nothing to reset.
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Field label="Programme title">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="input"
          placeholder="e.g. Youth Retreat"
          required
          autoFocus
        />
      </Field>

      <Field label="Suggested by" hint="Whoever came up with it. If you are typing in someone else's idea, put their name. Use commas for more than one person.">
        <NamePicker value={suggestedBy} onChange={setSuggestedBy} people={people} placeholder="Start typing a name" />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink">What kind is it?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {KINDS.map((k) => (
            <label
              key={k}
              className={[
                "flex cursor-pointer flex-col gap-0.5 rounded-lg border p-2.5 text-sm transition-colors",
                kind === k ? "border-rccg-green-500 bg-rccg-green-50" : "border-line bg-white hover:border-rccg-purple-300",
              ].join(" ")}
            >
              <span className="flex items-center gap-2 font-medium">
                <input type="radio" name="programme-kind" checked={kind === k} onChange={() => setKind(k)} className="accent-rccg-green-600" />
                {KIND_LABEL[k]}
              </span>
              <span className="text-xs text-muted">{KIND_HELP[k]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="Programme description" hint="What is it, and why should we do it? A few lines is plenty.">
        <textarea value={idea} onChange={(e) => setIdea(e.target.value)} rows={4} className="input" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Year">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="input">
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Suggested month">
          <select
            value={month ?? ""}
            onChange={(e) => setMonth(e.target.value ? Number(e.target.value) : null)}
            className="input"
          >
            <option value="">Not decided yet</option>
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Day(s) (optional)" hint={month ? "e.g. 30, or 17 & 18 for two days." : "Pick a month first."}>
          <input
            value={daysText}
            onChange={(e) => setDaysText(e.target.value)}
            disabled={!month}
            inputMode="numeric"
            placeholder="30"
            className="input"
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Programme focus / theme (optional)" hint="e.g. “Prayer and spiritual retreat” or “A Sound of Heaven”.">
          <input value={theme} onChange={(e) => setTheme(e.target.value)} className="input" />
        </Field>
        <Field label="Who is it for? (optional)" hint="e.g. youths, teenagers, children, the whole church.">
          <input value={audience} onChange={(e) => setAudience(e.target.value)} className="input" />
        </Field>
        <Field label="To be handled by (optional)" hint="Who will run it if it goes ahead, which may not be who suggested it.">
          <NamePicker value={handledBy} onChange={setHandledBy} people={people} placeholder="Start typing a name" />
        </Field>
        <Field label="Times a year" hint="How often it would hold, e.g. 3 for a prayer conference.">
          <input type="number" min={1} max={52} value={times} onChange={(e) => setTimes(e.target.value)} className="input" />
        </Field>
      </div>

      {others.length > 0 && (
        <div className="space-y-4 rounded-lg border border-line bg-mist/50 p-3">
          <Field
            label="Attached to a bigger programme (optional)"
            hint="For something that comes with another programme, like Professional Sunday with the career programme. It shows under that programme."
          >
            <select value={partOf} onChange={(e) => setPartOf(e.target.value)} disabled={hasAttached} className="input">
              <option value="">Not attached to anything</option>
              {attachChoices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </select>
            {hasAttached && <span className="mt-1 block text-xs text-muted">Other programmes are attached to this one, so it can&rsquo;t be attached to another.</span>}
          </Field>

          <fieldset>
            <legend className="mb-1 text-sm font-medium text-ink">Held together with (optional)</legend>
            <p className="mb-2 text-xs text-muted">Separate programmes that are meant to run side by side, like picnics with the heart-to-heart sessions.</p>
            <div className="flex flex-wrap gap-2">
              {togetherChoices.map((o) => {
                const on = togetherWith.includes(o.id);
                return (
                  <label
                    key={o.id}
                    className={[
                      "flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
                      on ? "border-rccg-green-500 bg-rccg-green-50 text-rccg-green-700" : "border-line bg-white hover:border-rccg-purple-300",
                    ].join(" ")}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setTogetherWith(on ? togetherWith.filter((id) => id !== o.id) : [...togetherWith, o.id])}
                      className="sr-only"
                    />
                    {on && <span aria-hidden="true">✓</span>}
                    {o.title}
                  </label>
                );
              })}
              {togetherChoices.length === 0 && <span className="text-xs text-muted">No other programmes yet.</span>}
            </div>
          </fieldset>
        </div>
      )}

      <Field label="Outline (optional)" hint="The parts of it, like each speaker and what they will cover, or each stage.">
        <div className="space-y-2">
          {parts.map((part, i) => (
            <div key={part.id} className="flex items-start gap-2">
              <span className="num mt-2 w-5 shrink-0 text-right text-xs text-muted">{i + 1}.</span>
              <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_2fr]">
                <input
                  value={part.title}
                  onChange={(e) => setParts(parts.map((x) => (x.id === part.id ? { ...x, title: e.target.value } : x)))}
                  placeholder="e.g. Business and entrepreneurship"
                  aria-label={`Part ${i + 1} title`}
                  className="input"
                />
                <input
                  value={part.details ?? ""}
                  onChange={(e) => setParts(parts.map((x) => (x.id === part.id ? { ...x, details: e.target.value } : x)))}
                  placeholder="What it covers (optional)"
                  aria-label={`Part ${i + 1} details`}
                  className="input"
                />
              </div>
              <button type="button" onClick={() => setParts(parts.filter((x) => x.id !== part.id))} className="btn-ghost-danger mt-0.5" aria-label={`Remove part ${i + 1}`}>
                Remove
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setParts([...parts, { id: crypto.randomUUID(), title: "" }])} className="btn-secondary btn-sm">
            + Add a part
          </button>
        </div>
      </Field>

      <Field label="Things to settle (optional)" hint="Concerns, who to invite, what it needs, what must be sorted before it can go ahead.">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="input" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Timeline (optional)" hint="Anything about timing, e.g. “2 days, late March”.">
          <input value={timeNote} onChange={(e) => setTimeNote(e.target.value)} className="input" />
        </Field>
        <Field label="Rough budget each time, ₦ (optional)">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="input"
          />
        </Field>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex gap-2">
        <button disabled={saving} className="btn-primary">
          {saving ? "Saving…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
