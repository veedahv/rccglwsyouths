"use client";

import { useState } from "react";
import { formatPersonName } from "@/lib/formatName";
import { formatTime, parseLooseTime } from "@/lib/format";
import Modal, { ConfirmDialog } from "@/components/Modal";
import { Field, Notice } from "@/components/ui";
import { AGENDA_CATEGORIES, AGENDA_CATEGORY_ORDER } from "@/lib/agendaCategories";
import type { AgendaCategory, AgendaItem, ExcoMember } from "@/types";

interface Props {
  agenda: AgendaItem[];
  excos: ExcoMember[];
  canEdit: boolean;
  // The caller persists it (updateEventAgenda). `change` says what happened, so it can keep the
  // "on now" marker on the same item when items move or go.
  onChange: (agenda: AgendaItem[], change?: AgendaChange) => void;
}

export type AgendaChange = { type: "move"; from: number; to: number } | { type: "remove"; index: number };

/** Where the "on now" marker ends up after a move or removal, so it stays on the same item. */
export function remapNowIndex(now: number, change: AgendaChange): number {
  if (now < 0) return now;
  if (change.type === "remove") return now === change.index ? -1 : now > change.index ? now - 1 : now;
  const { from, to } = change;
  if (now === from) return to;
  if (from < now && now <= to) return now - 1;
  if (to <= now && now < from) return now + 1;
  return now;
}

/**
 * The event's running order. Reads as a clean list (time on the left);
 * adding and editing happen in a dialog.
 */
export default function AgendaEditor({ agenda, excos, canEdit, onChange }: Props) {
  // The index of the item being edited, or "new". Agenda items have no ids.
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);

  function ownerLabel(a: AgendaItem) {
    return a.externalOwner?.trim() || ownerName(a.owner);
  }

  function ownerName(id?: string) {
    const exco = excos.find((m) => m.id === id);
    return exco ? formatPersonName(exco.name, exco.gender) : undefined;
  }

  function save(item: AgendaItem) {
    if (editing === "new") onChange([...agenda, item]);
    else if (editing !== null) onChange(agenda.map((a, i) => (i === editing ? item : a)));
    setEditing(null);
  }

  function remove() {
    if (deleting === null) return;
    onChange(agenda.filter((_, i) => i !== deleting), { type: "remove", index: deleting });
    setDeleting(null);
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= agenda.length) return;
    const next = [...agenda];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next, { type: "move", from, to });
  }

  return (
    <div>
      {agenda.length === 0 ? (
        <p className="mb-3 text-sm text-muted">No agenda items yet.</p>
      ) : (
        <ol className="mb-3 divide-y divide-line/70 text-sm">
          {agenda.map((a, i) => (
            <li key={i} className="flex items-start gap-3 py-2.5 first:pt-0">
              <span className="w-16 shrink-0 pt-0.5 text-xs font-semibold text-rccg-purple-600">{formatTime(a.time) || "—"}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">
                  {a.item}
                  {a.category && (
                    <span className="ml-2 rounded-full bg-rccg-purple-50 px-2 py-0.5 align-middle text-[11px] font-semibold text-rccg-purple-700">
                      {AGENDA_CATEGORIES[a.category].label}
                    </span>
                  )}
                </p>
                {a.title && <p className="text-sm text-ink/80">{a.title}</p>}
                {a.description && <p className="line-clamp-2 whitespace-pre-line text-xs text-muted">{a.description}</p>}
                {(a.owner || a.externalOwner) && <p className="text-xs text-muted">{ownerLabel(a) ?? "Unknown"}</p>}
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} className="btn-ghost" aria-label={`Move ${a.item} up`} title="Move up">
                    ↑
                  </button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={i === agenda.length - 1} className="btn-ghost" aria-label={`Move ${a.item} down`} title="Move down">
                    ↓
                  </button>
                  <button type="button" onClick={() => setEditing(i)} className="btn-ghost" aria-label={`Edit ${a.item}`}>
                    Edit
                  </button>
                  <button type="button" onClick={() => setDeleting(i)} className="btn-ghost-danger" aria-label={`Remove ${a.item}`} title="Remove">
                    ✕
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {canEdit && (
        <button type="button" onClick={() => setEditing("new")} className="btn-secondary btn-sm w-full border-dashed">
          + Add agenda item
        </button>
      )}

      {editing !== null && (
        <AgendaModal
          key={editing}
          initial={editing === "new" ? null : agenda[editing]}
          excos={excos}
          onSave={save}
          onClose={() => setEditing(null)}
          onRemove={() => {
            if (editing !== "new") setDeleting(editing);
            setEditing(null);
          }}
        />
      )}

      {deleting !== null && agenda[deleting] && (
        <ConfirmDialog
          open
          title="Remove this agenda item?"
          subject={{ name: agenda[deleting].item, detail: formatTime(agenda[deleting].time) }}
          tone="danger"
          confirmLabel="Remove"
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function AgendaModal({
  initial,
  excos,
  onSave,
  onClose,
  onRemove,
}: {
  initial: AgendaItem | null;
  excos: ExcoMember[];
  onSave: (item: AgendaItem) => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  const [item, setItem] = useState(initial?.item ?? "");
  const [time, setTime] = useState(parseLooseTime(initial?.time));
  const OTHER = "__other";
  const [owner, setOwner] = useState(initial?.externalOwner ? OTHER : initial?.owner ?? "");
  const [externalOwner, setExternalOwner] = useState(initial?.externalOwner ?? "");
  const [category, setCategory] = useState<AgendaCategory | "">(initial?.category ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!item.trim()) return setError("Enter the agenda item.");
    // Firestore rejects `undefined`, so optional fields are only included when set. A title is
    // only kept for kinds that have one (the word), so switching kind doesn't leave stray text.
    const def = category ? AGENDA_CATEGORIES[category] : undefined;
    onSave({
      item: item.trim(),
      ...(time ? { time } : {}),
      ...(owner === OTHER ? (externalOwner.trim() ? { externalOwner: externalOwner.trim() } : {}) : owner ? { owner } : {}),
      ...(category ? { category } : {}),
      ...(def?.titleLabel && title.trim() ? { title: title.trim() } : {}),
      ...(category && description.trim() ? { description: description.trim() } : {}),
    });
  }

  return (
    <Modal
      open
      title={initial ? "Edit agenda item" : "Add agenda item"}
      onClose={onClose}
      footer={
        <>
          {initial && (
            <button type="button" onClick={onRemove} className="btn-ghost-danger mr-auto">
              Remove
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" form="agenda-form" className="btn-primary">
            {initial ? "Save changes" : "Add item"}
          </button>
        </>
      }
    >
      <form id="agenda-form" onSubmit={submit} className="space-y-4">
        <div>
          <span className="label">Type of item (optional)</span>
          <div className="flex flex-wrap gap-1.5">
            {AGENDA_CATEGORY_ORDER.map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={category === key}
                onClick={() => setCategory(category === key ? "" : key)}
                className={[
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  category === key ? "border-rccg-green-600 bg-rccg-green-600 text-white" : "border-line bg-white text-ink hover:border-rccg-purple-300",
                ].join(" ")}
              >
                {AGENDA_CATEGORIES[key].label}
              </button>
            ))}
          </div>
          <p className="hint mt-1">Gives the item its own look on the big screen.</p>
        </div>
        <Field label="Agenda item">
          <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. Welcome and opening prayer" className="input" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Time (optional)">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input" />
          </Field>
          <Field label="Owner (optional)">
            <select value={owner} onChange={(e) => setOwner(e.target.value)} className="input">
              <option value="">No owner</option>
              <option value={OTHER}>Someone outside the exco…</option>
              {excos.map((m) => (
                <option key={m.id} value={m.id}>
                  {formatPersonName(m.name, m.gender)}
                </option>
              ))}
            </select>
            {owner === OTHER && (
              <input
                value={externalOwner}
                onChange={(e) => setExternalOwner(e.target.value)}
                placeholder="Pastor Ade (Youth Pastor)"
                aria-label="Name of the person outside the exco"
                className="input mt-2"
              />
            )}
          </Field>
        </div>
        {category && AGENDA_CATEGORIES[category].titleLabel && (
          <Field label={AGENDA_CATEGORIES[category].titleLabel!}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={AGENDA_CATEGORIES[category].titlePlaceholder} className="input" />
          </Field>
        )}
        {category && (
          <Field label={AGENDA_CATEGORIES[category].descriptionLabel}>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={AGENDA_CATEGORIES[category].descriptionRows}
              placeholder={AGENDA_CATEGORIES[category].descriptionPlaceholder}
              className="input"
            />
          </Field>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
