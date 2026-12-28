"use client";

import { ConfirmDialog } from "@/components/Modal";
import { useState } from "react";
import Link from "next/link";
import { KIND_LABEL, MONTH_NAMES, STATUS_LABEL, daysLabel, firstDateOf, suggestedByOf, timesOf, type ProgrammeInput } from "@/lib/programmes";
import { formatDate, naira } from "@/lib/format";
import ProgrammeForm from "./ProgrammeForm";
import { Badge, Field, Notice, type Tone } from "./ui";
import type { Programme, ProgrammeKind, ProgrammeStatus } from "@/types";

const KIND_TONE: Record<ProgrammeKind, Tone> = { major: "purple", side: "gray", fellowship: "green" };

// A coloured edge so the kinds can be told apart at a glance.
const KIND_EDGE: Record<ProgrammeKind | "none", string> = {
  major: "border-l-rccg-purple-600",
  side: "border-l-rccg-green-500",
  fellowship: "border-l-amber-400",
  none: "border-l-line",
};

const STATUS_TONE: Record<ProgrammeStatus, Tone> = {
  suggested: "amber",
  approved: "green",
  declined: "gray",
};

interface Props {
  programme: Programme;
  years: number[];
  people?: { name: string; note?: string }[]; // the excos, for the edit form
  others?: { id: string; title: string; partOf?: string }[]; // the year's programmes, for linking in the edit form
  attachedTo?: Programme; // the bigger programme this is attached to
  hideAttachedTo?: boolean; // it is already shown under that programme
  together?: Programme[]; // programmes it is held together with
  canManage: boolean; // can approve/decline/edit anything/create events
  isMine: boolean; // they suggested it
  showMonth?: boolean; // show the month in the summary line (status and kind views)
  showKind?: boolean; // show the kind in the summary line (when the list is not already grouped by kind)
  onSetStatus: (status: ProgrammeStatus) => Promise<void>;
  onSave: (input: ProgrammeInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onCreateEvent: (details: { title: string; date: string; theme: string }) => Promise<void>;
}

export default function ProgrammeCard({
  programme: p,
  years,
  people,
  others,
  attachedTo,
  hideAttachedTo,
  together = [],
  canManage,
  isMine,
  showMonth,
  showKind,
  onSetStatus,
  onSave,
  onDelete,
  onCreateEvent,
}: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"view" | "edit" | "event">("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Event form defaults: the fixed day if there is one, else the suggested month's 1st (the team picks the real day).
  const [evTitle, setEvTitle] = useState(p.title);
  const [evDate, setEvDate] = useState(firstDateOf(p) ?? `${p.year}-${String(p.month ?? 1).padStart(2, "0")}-01`);
  const [evTheme, setEvTheme] = useState(p.theme ?? "");

  // A suggester can tweak or withdraw their own idea until it's decided.
  const canEdit = canManage || (isMine && p.status === "suggested");
  const canDelete = !p.eventId && (canManage || (isMine && p.status === "suggested"));

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setDeleteError(null);
    try {
      await onDelete();
      setConfirmingDelete(false);
    } catch {
      setDeleteError("Couldn't delete this. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const summary = [
    // A fixed date already names the month; otherwise show the month when the view isn't grouped by it.
    daysLabel(p) || (showMonth ? (p.month ? MONTH_NAMES[p.month - 1] : "Month not decided") : null),
    showKind && p.kind ? KIND_LABEL[p.kind] : null,
    timesOf(p) > 1 ? `${timesOf(p)} times a year` : null,
    p.timeNote,
    p.estimatedBudget ? `${naira(p.estimatedBudget)}${timesOf(p) > 1 ? " each time" : ""}` : null,
  ].filter(Boolean);

  return (
    <div className={`card !p-0 overflow-hidden border-l-4 ${KIND_EDGE[p.kind ?? "none"]}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-3.5 text-left hover:bg-rccg-purple-50/50"
      >
        <div className="min-w-0">
          <p className="font-semibold text-rccg-purple-800">{p.title}</p>
          {summary.length > 0 && <p className="mt-0.5 text-xs text-muted">{summary.join(" · ")}</p>}
          {((attachedTo && !hideAttachedTo) || together.length > 0) && (
            <p className="mt-1 flex flex-wrap gap-1">
              {attachedTo && !hideAttachedTo && (
                <span className="rounded-full bg-rccg-purple-50 px-2 py-0.5 text-[11px] text-rccg-purple-700">Attached to {attachedTo.title}</span>
              )}
              {together.map((t) => (
                <span key={t.id} className="rounded-full bg-rccg-green-50 px-2 py-0.5 text-[11px] text-rccg-green-700">
                  Together with {t.title}
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge tone={STATUS_TONE[p.status]} dot>
            {STATUS_LABEL[p.status]}
          </Badge>
          {p.eventId && <Badge tone="purple">Event created</Badge>}
        </div>
      </button>

      {open && (
        <div className="space-y-3 border-t border-line p-3.5">
          {mode === "edit" ? (
            <ProgrammeForm
              initial={p}
              defaultYear={p.year}
              years={years}
              people={people}
              others={others}
              submitLabel="Save changes"
              onSubmit={async (input) => {
                await onSave(input);
                setMode("view");
              }}
              onCancel={() => setMode("view")}
            />
          ) : mode === "event" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await onCreateEvent({ title: evTitle, date: evDate, theme: evTheme });
                  setMode("view");
                });
              }}
              className="space-y-3"
            >
              <p className="text-sm font-semibold text-rccg-purple-800">Create an event from this programme</p>
              <p className="text-xs text-muted">
                The idea becomes the event's planning notes{p.estimatedBudget ? ", and the rough budget becomes a budget line" : ""}.
              </p>
              <Field label="Event title">
                <input value={evTitle} onChange={(e) => setEvTitle(e.target.value)} className="input" required />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Date">
                  <input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} className="input" required />
                </Field>
                <Field label="Theme (optional)">
                  <input value={evTheme} onChange={(e) => setEvTheme(e.target.value)} className="input" />
                </Field>
              </div>
              <div className="flex gap-2">
                <button disabled={busy} className="btn-primary btn-sm">
                  {busy ? "Creating…" : "Create event"}
                </button>
                <button type="button" onClick={() => setMode("view")} className="btn-secondary btn-sm">
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              {p.kind && (
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={KIND_TONE[p.kind]}>{KIND_LABEL[p.kind]}</Badge>
                  {timesOf(p) > 1 && <Badge tone="gray">{timesOf(p)} times a year</Badge>}
                </div>
              )}

              {p.theme && (
                <p className="text-sm">
                  <span className="text-muted">Theme: </span>
                  <span className="font-display font-semibold text-rccg-purple-800">{p.theme}</span>
                </p>
              )}

              {p.idea ? (
                <p className="whitespace-pre-wrap text-sm text-ink">{p.idea}</p>
              ) : (
                <p className="text-sm italic text-muted">No description yet.</p>
              )}

              {(p.audience || p.handledBy) && (
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                  {p.audience && (
                    <div>
                      <dt className="text-xs text-muted">For</dt>
                      <dd>{p.audience}</dd>
                    </div>
                  )}
                  {p.handledBy && (
                    <div>
                      <dt className="text-xs text-muted">To be handled by</dt>
                      <dd>{p.handledBy}</dd>
                    </div>
                  )}
                </dl>
              )}

              {p.parts && p.parts.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Outline</p>
                  <ol className="space-y-1 text-sm">
                    {p.parts.map((part, i) => (
                      <li key={part.id} className="flex gap-2">
                        <span className="num w-4 shrink-0 text-right text-muted">{i + 1}.</span>
                        <span>
                          <span className="font-medium">{part.title}</span>
                          {part.details && <span className="text-muted"> · {part.details}</span>}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {p.notes && (
                <div className="rounded-lg bg-mist px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">Things to settle</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{p.notes}</p>
                </div>
              )}

              <p className="text-xs text-muted">
                Suggested by {suggestedByOf(p)}
                {p.suggestedBy && p.suggestedBy.trim() !== p.createdByName ? ` · added by ${p.createdByName}` : ""} · {formatDate(p.createdAt)}
                {p.decidedByName && p.decidedAt
                  ? ` · ${STATUS_LABEL[p.status]} by ${p.decidedByName} on ${formatDate(p.decidedAt)}`
                  : ""}
              </p>

              {error && <Notice tone="error">{error}</Notice>}

              <div className="flex flex-wrap items-center gap-2">
                {p.eventId && (
                  <Link href={`/events/${p.eventId}`} className="btn-primary btn-sm">
                    Open event
                  </Link>
                )}
                {canManage && p.status === "suggested" && (
                  <>
                    <button disabled={busy} onClick={() => run(() => onSetStatus("approved"))} className="btn-primary btn-sm">
                      Approve
                    </button>
                    <button disabled={busy} onClick={() => run(() => onSetStatus("declined"))} className="btn-secondary btn-sm">
                      Decline
                    </button>
                  </>
                )}
                {canManage && p.status === "approved" && !p.eventId && (
                  <>
                    <button disabled={busy} onClick={() => setMode("event")} className="btn-primary btn-sm">
                      Create event
                    </button>
                    <button disabled={busy} onClick={() => run(() => onSetStatus("suggested"))} className="btn-secondary btn-sm">
                      Move back to suggested
                    </button>
                  </>
                )}
                {canManage && p.status === "declined" && (
                  <button disabled={busy} onClick={() => run(() => onSetStatus("suggested"))} className="btn-secondary btn-sm">
                    Reopen
                  </button>
                )}
                {canEdit && (
                  <button disabled={busy} onClick={() => setMode("edit")} className="btn-ghost">
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmingDelete(true);
                    }}
                    className="btn-ghost-danger"
                  >
                    Delete
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {confirmingDelete && (
        <ConfirmDialog
          open
          title="Delete this programme?"
          subject={{ name: p.title }}
          tone="danger"
          confirmLabel="Delete"
          busyLabel="Deleting…"
          busy={busy}
          error={deleteError}
          description="This can't be undone."
          onConfirm={confirmDelete}
          onCancel={() => !busy && setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}
