"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  listProgrammes,
  createProgramme,
  createProgrammes,
  parseProgrammeBulk,
  BULK_EXAMPLE,
  BULK_FORMAT,
  updateProgramme,
  setProgrammeStatus,
  deleteProgramme,
  deleteAllProgrammes,
  createEventFromProgramme,
  KIND_LABEL,
  MONTH_NAMES,
  STATUS_LABEL,
  yearBudgetOf,
  daysLabel,
  groupAttached,
  togetherOf,
  timesOf,
  monthOf,
  suggestedByOf,
  type ProgrammeGroup,
  type ProgrammeInput,
} from "@/lib/programmes";
import { listEvents } from "@/lib/events";
import { listExcos } from "@/lib/excos";
import { downloadPlannerCsv, downloadProposalPdf, plannerUpdateText, type ProposalOptions } from "@/lib/plannerExport";
import { useAuth } from "@/lib/useAuth";
import { capitalizeName, formatDate, naira } from "@/lib/format";
import { formatPersonName } from "@/lib/formatName";
import RequireAuth from "@/components/RequireAuth";
import ProgrammeForm from "@/components/ProgrammeForm";
import ProgrammeCard from "@/components/ProgrammeCard";
import YearReviewCard from "@/components/YearReviewCard";
import { Page, PageHeader, Card, Stat, Loading, EmptyState, Notice, Badge } from "@/components/ui";
import type { ChurchEvent, Programme, ProgrammeKind, ProgrammeStatus } from "@/types";

type View = "months" | "table" | "kind" | "people" | "status";

const KIND_ORDER: ProgrammeKind[] = ["major", "side", "fellowship"];

const STATUS_ORDER: ProgrammeStatus[] = ["suggested", "approved", "declined"];

// This time of year the team is planning for the year ahead, so open on
// next year from October; otherwise on the current one.
function defaultPlannerYear(): number {
  const now = new Date();
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}

function PlannerInner() {
  const { user, exco, hasPermission } = useAuth();
  const canManage = hasPermission("canEditEvents");

  const [year, setYear] = useState(defaultPlannerYear);
  const [view, setView] = useState<View>("months");
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [events, setEvents] = useState<ChurchEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [showForm, setShowForm] = useState(false);
  // Finding things: a search and two filters apply to every view.
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | ProgrammeKind>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ProgrammeStatus>("all");
  const [panel, setPanel] = useState<"bulk" | "download" | "clear" | null>(null);
  // The excos, to suggest names in "Suggested by" and "To be handled by".
  const [people, setPeople] = useState<{ name: string; note?: string }[]>([]);
  // Exco members who can sign the proposal letter, with the role they are known by (e.g. Youth Minister).
  const [signable, setSignable] = useState<{ name: string; title?: string }[]>([]);
  const [signers, setSigners] = useState<{ name: string; title?: string }[]>([]);
  const [bulkText, setBulkText] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  // Two kinds of download: a proposal for the pastors to approve (a PDF), and a short update for the exco group chat.
  // Who suggested what is off for the proposal and on for the group, but either can be changed.
  const [dlKind, setDlKind] = useState<"proposal" | "update">("proposal");
  const [dl, setDl] = useState<Omit<ProposalOptions, "year">>({ includeSuggestedBy: false, includeDetails: false, includeDeclined: false, approvalBoxes: true });
  const [dlBusy, setDlBusy] = useState(false);
  const [dlError, setDlError] = useState<string | null>(null);
  const [updateEdited, setUpdateEdited] = useState<string | null>(null); // the message after the person edited it
  const [copied, setCopied] = useState(false);

  function chooseKind(kind: "proposal" | "update") {
    setDlKind(kind);
    setUpdateEdited(null);
    setDl(kind === "proposal"
      ? { includeSuggestedBy: false, includeDetails: false, includeDeclined: false, approvalBoxes: true }
      : { includeSuggestedBy: true, includeDetails: false, includeDeclined: false, approvalBoxes: false });
  }

  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const list = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2];
    return list.includes(year) ? list : [...list, year].sort((a, b) => a - b);
  }, [thisYear, year]);

  async function refresh() {
    setLoadError(false);
    try {
      const [progs, evs] = await Promise.all([listProgrammes(year), listEvents()]);
      setProgrammes(progs);
      setEvents(evs);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  useEffect(() => {
    listExcos({ activeOnly: true })
      .then((list) => {
        setSignable(list.map((e) => ({ name: capitalizeName(e.name), title: e.title ? capitalizeName(e.title) : undefined })).sort((a, b) => a.name.localeCompare(b.name)));
        setPeople(
          list
            .map((e) => ({ name: formatPersonName(capitalizeName(e.name), e.gender), note: e.title || e.unit || undefined }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch(() => {
        // Names can still be typed without the list.
      });
  }, []);

  const bulk = useMemo(() => parseProgrammeBulk(bulkText, year, programmes.map((p) => p.title)), [bulkText, year, programmes]);

  const [clearBusy, setClearBusy] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  async function handleClear() {
    setClearBusy(true);
    setClearError(null);
    try {
      await deleteAllProgrammes(year);
      setPanel(null);
      await refresh();
    } catch {
      setClearError("Couldn't clear them. Check your connection and try again.");
    } finally {
      setClearBusy(false);
    }
  }

  async function handleBulk() {
    if (!user || bulk.items.length === 0) return;
    setBulkBusy(true);
    setBulkError(null);
    try {
      await createProgrammes(bulk.items, { uid: user.uid, name: myName }, programmes);
      setBulkText("");
      setPanel(null);
      await refresh();
    } catch {
      setBulkError("Couldn't add them. Check your connection and try again.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDownload(format: "pdf" | "csv") {
    setDlBusy(true);
    setDlError(null);
    try {
      const options = { year, ...dl, signedBy: signers };
      if (format === "pdf") await downloadProposalPdf(programmes, options);
      else downloadPlannerCsv(programmes, options);
    } catch {
      setDlError("Couldn't make the file. Try again.");
    } finally {
      setDlBusy(false);
    }
  }

  // The group message follows the ticks until the person edits the text, then their text is kept.
  const updateText = useMemo(() => plannerUpdateText(programmes, { year, ...dl }), [programmes, year, dl]);
  const message = updateEdited ?? updateText;

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setDlError("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  const myName = exco ? formatPersonName(exco.name, exco.gender) : "";

  async function handleCreate(input: ProgrammeInput) {
    if (!user) return;
    await createProgramme(input, { uid: user.uid, name: myName });
    // If it was filed under another year, jump there so it doesn't seem to vanish.
    if (input.year !== year) setYear(input.year);
    else await refresh();
    setShowForm(false);
  }

  // Events already on the calendar that didn't come from a programme —
  // shown muted in the month view so the year reads as one picture.
  const linkedEventIds = new Set(programmes.map((p) => p.eventId).filter(Boolean));
  const otherEvents = events.filter(
    (e) => e.date.startsWith(`${year}-`) && !e.programmeId && !linkedEventIds.has(e.id)
  );

  const counts = {
    suggested: programmes.filter((p) => p.status === "suggested").length,
    approved: programmes.filter((p) => p.status === "approved").length,
    declined: programmes.filter((p) => p.status === "declined").length,
    eventsCreated: programmes.filter((p) => p.eventId).length,
    major: programmes.filter((p) => p.kind === "major").length,
    side: programmes.filter((p) => p.kind === "side").length,
    fellowship: programmes.filter((p) => p.kind === "fellowship").length,
  };
  // A programme that holds several times a year costs its budget each time.
  const approvedBudget = programmes.filter((p) => p.status === "approved").reduce((sum, p) => sum + yearBudgetOf(p), 0);
  const planBudget = programmes.filter((p) => p.status !== "declined").reduce((sum, p) => sum + yearBudgetOf(p), 0);

  // What the search and filters leave showing.
  const needle = search.trim().toLowerCase();
  const filtersOn = !!needle || kindFilter !== "all" || statusFilter !== "all";
  const shown = programmes.filter((p) => {
    if (kindFilter !== "all" && p.kind !== kindFilter) return false;
    if (statusFilter !== "all" && p.status !== statusFilter) return false;
    if (!needle) return true;
    return [p.title, p.idea, p.theme, p.audience, p.handledBy, suggestedByOf(p), p.notes, ...(p.parts ?? []).map((x) => x.title)]
      .filter(Boolean)
      .some((t) => t!.toLowerCase().includes(needle));
  });
  const others = programmes.map((p) => ({ id: p.id, title: p.title, partOf: p.partOf }));

  function renderCard(p: Programme, showMonth: boolean, showKind = true, nested = false) {
    return (
      <ProgrammeCard
        key={p.id}
        programme={p}
        years={years}
        people={people}
        others={others}
        attachedTo={p.partOf ? programmes.find((o) => o.id === p.partOf) : undefined}
        hideAttachedTo={nested}
        together={togetherOf(p, programmes)}
        canManage={canManage}
        isMine={p.createdBy === user?.uid}
        showMonth={showMonth}
        showKind={showKind}
        onSetStatus={async (status) => {
          await setProgrammeStatus(p.id, status, myName);
          await refresh();
        }}
        onSave={async (input) => {
          await updateProgramme(p.id, input);
          if (input.year !== year) setYear(input.year);
          else await refresh();
        }}
        onDelete={async () => {
          await deleteProgramme(p.id);
          await refresh();
        }}
        onCreateEvent={async (details) => {
          if (!user) return;
          await createEventFromProgramme(p, details, user.uid);
          await refresh();
        }}
      />
    );
  }

  // A programme with the ones attached to it tucked underneath.
  function renderGroup(g: ProgrammeGroup, showMonth: boolean, showKind = true) {
    return (
      <div key={g.programme.id} className="space-y-2">
        {renderCard(g.programme, showMonth, showKind)}
        {g.attached.length > 0 && (
          <div className="ml-3 space-y-2 border-l-2 border-rccg-purple-200 pl-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Comes with it</p>
            {g.attached.map((c) => renderCard(c, showMonth, showKind, true))}
          </div>
        )}
      </div>
    );
  }

  const groupGrid = (list: Programme[], showMonth: boolean, showKind = true) => (
    <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{groupAttached(list).map((g) => renderGroup(g, showMonth, showKind))}</div>
  );

  const viewTab = (v: View, label: string) => (
    <button
      type="button"
      role="tab"
      onClick={() => setView(v)}
      aria-selected={view === v}
      className={[
        "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
        view === v ? "border-rccg-purple-600 text-rccg-purple-800" : "border-transparent text-muted hover:text-ink",
      ].join(" ")}
    >
      {label}
    </button>
  );

  // The people view: who is to handle what, with the ones nobody has taken yet last.
  const byPerson = useMemo(() => {
    const map = new Map<string, Programme[]>();
    for (const p of shown) {
      const names = (p.handledBy ?? "").split(",").map((n) => n.trim()).filter(Boolean);
      for (const n of names.length ? names : [""]) map.set(n, [...(map.get(n) ?? []), p]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  }, [shown]);

  return (
    <Page>
      <PageHeader
        title="Yearly planner"
        description="Collect ideas for the year's programmes, with who suggested each, what it involves and how often. Agree which to go ahead with, then turn approved ones into events."
        actions={
          <>
            <label className="sr-only" htmlFor="planner-year">
              Year
            </label>
            <select
              id="planner-year"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="input !w-auto"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button onClick={() => setPanel((p) => (p === "download" ? null : "download"))} className="btn-secondary" aria-expanded={panel === "download"}>
              Download
            </button>
            <button onClick={() => setPanel((p) => (p === "bulk" ? null : "bulk"))} className="btn-secondary" aria-expanded={panel === "bulk"}>
              Bulk add
            </button>
            {canManage && programmes.length > 0 && (
              <button onClick={() => setPanel((p) => (p === "clear" ? null : "clear"))} className="btn-secondary" aria-expanded={panel === "clear"}>
                Clear all
              </button>
            )}
            <button onClick={() => setShowForm((s) => !s)} className={showForm ? "btn-secondary" : "btn-primary"}>
              {showForm ? "Cancel" : "Suggest a programme"}
            </button>
          </>
        }
      />

      <YearReviewCard />

      {panel === "download" && (
        <Card title={`Share the ${year} plan`} description="Choose who it is for." className="mb-6">
          <div className="mb-4 grid gap-2 sm:grid-cols-2">
            {(
              [
                { value: "proposal", title: "Proposal for the Pastors", description: "A document for the Senior Pastor and the Youth Pastor to approve: the year at a glance, each programme, tick boxes and signatures." },
                { value: "update", title: "Update for the exco group", description: "A short message to paste into the exco group chat, so everyone can see where the plan stands." },
              ] as const
            ).map((k) => (
              <label
                key={k.value}
                className={[
                  "flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 text-sm transition-colors",
                  dlKind === k.value ? "border-rccg-green-500 bg-rccg-green-50" : "border-line bg-white hover:border-rccg-purple-300",
                ].join(" ")}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" name="dl-kind" checked={dlKind === k.value} onChange={() => chooseKind(k.value)} className="accent-rccg-green-600" />
                  {k.title}
                </span>
                <span className="text-xs text-muted">{k.description}</span>
              </label>
            ))}
          </div>

          <div className="space-y-2 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={dl.includeSuggestedBy}
                onChange={(e) => {
                  setDl({ ...dl, includeSuggestedBy: e.target.checked });
                  setUpdateEdited(null);
                }}
                className="h-4 w-4 accent-rccg-green-600"
              />
              Show who suggested each programme
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={dl.includeDetails}
                onChange={(e) => {
                  setDl({ ...dl, includeDetails: e.target.checked });
                  setUpdateEdited(null);
                }}
                className="h-4 w-4 accent-rccg-green-600"
              />
              {dlKind === "proposal" ? "Include the programme details (description, outline, things to settle). Only if the pastors ask, as it makes the document much longer" : "Include a line about each idea"}
            </label>
            {dlKind === "proposal" && (
              <div className="rounded-lg border border-line p-3">
                <label htmlFor="signer-select" className="mb-1 block text-sm font-medium text-ink">
                  Who is signing the letter?
                </label>
                <select
                  id="signer-select"
                  value=""
                  onChange={(e) => {
                    const pick = signable.find((s) => s.name === e.target.value);
                    if (pick) setSigners((cur) => [...cur, pick]);
                  }}
                  className="input"
                >
                  <option value="">{signers.length ? "Add another signer…" : "Choose from the exco…"}</option>
                  {signable
                    .filter((s) => !signers.some((x) => x.name === s.name))
                    .map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name}
                        {s.title ? ` (${s.title})` : ""}
                      </option>
                    ))}
                </select>
                {signers.length > 0 ? (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {signers.map((s) => (
                      <li key={s.name} className="flex items-center gap-1 rounded-full bg-rccg-purple-50 px-3 py-1 text-xs text-rccg-purple-800">
                        {s.name}
                        {s.title ? ` (${s.title})` : ""}
                        <button onClick={() => setSigners((cur) => cur.filter((x) => x.name !== s.name))} className="ml-1 font-bold" aria-label={`Remove ${s.name}`}>
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-muted">If nobody is chosen, the letter is signed &ldquo;The Youth Executive Committee&rdquo;.</p>
                )}
              </div>
            )}
            {dlKind === "proposal" && (
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={dl.approvalBoxes}
                  onChange={(e) => setDl({ ...dl, approvalBoxes: e.target.checked })}
                  className="h-4 w-4 accent-rccg-green-600"
                />
                Add the decision box and signature lines at the end
              </label>
            )}
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={dl.includeDeclined}
                onChange={(e) => {
                  setDl({ ...dl, includeDeclined: e.target.checked });
                  setUpdateEdited(null);
                }}
                className="h-4 w-4 accent-rccg-green-600"
              />
              Include declined programmes
            </label>
          </div>

          {dlKind === "update" && (
            <div className="mt-4">
              <label htmlFor="update-text" className="mb-1 block text-sm font-medium text-ink">
                The message <span className="font-normal text-muted">(you can edit it before copying)</span>
              </label>
              <textarea
                id="update-text"
                value={message}
                onChange={(e) => setUpdateEdited(e.target.value)}
                rows={14}
                className="input font-mono text-xs"
              />
            </div>
          )}

          {dlError && <Notice tone="error">{dlError}</Notice>}
          <div className="mt-4 flex flex-wrap gap-2">
            {dlKind === "proposal" ? (
              <>
                <button disabled={dlBusy || programmes.length === 0} onClick={() => handleDownload("pdf")} className="btn-primary">
                  {dlBusy ? "Making it…" : "Download the proposal (PDF)"}
                </button>
                <button disabled={dlBusy || programmes.length === 0} onClick={() => handleDownload("csv")} className="btn-secondary">
                  Spreadsheet instead
                </button>
              </>
            ) : (
              <>
                <button disabled={programmes.length === 0} onClick={copyMessage} className="btn-primary">
                  {copied ? "Copied" : "Copy the message"}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary"
                  aria-disabled={programmes.length === 0}
                >
                  Open in WhatsApp
                </a>
              </>
            )}
          </div>
          {programmes.length === 0 && <p className="mt-2 text-xs text-muted">Nothing is planned for {year} yet.</p>}
        </Card>
      )}

      {panel === "clear" && (
        <Card title={`Clear the ${year} plan?`} description={`This deletes all ${programmes.length} programme${programmes.length === 1 ? "" : "s"} planned for ${year}, with their approvals and notes. It can't be undone. Events already made from approved programmes are not touched.`} className="mb-6">
          {clearError && <Notice tone="error">{clearError}</Notice>}
          <div className="mt-3 flex gap-2">
            <button disabled={clearBusy} onClick={handleClear} className="btn-danger">
              {clearBusy ? "Clearing…" : `Yes, delete all ${programmes.length}`}
            </button>
            <button disabled={clearBusy} onClick={() => setPanel(null)} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Card>
      )}

      {panel === "bulk" && (
        <Card
          title="Add many programmes at once"
          description={`Paste one programme per line. They are added for ${year} as suggestions, and you can edit each afterwards.`}
          className="mb-6"
        >
          <p className="mb-2 text-xs text-muted">
            Format: <code>{BULK_FORMAT}</code>. Only the title is needed. Kind is major, side or fellowship. The &ldquo;idea&rdquo; field is the programme description. After the links come the day(s) in that month, like <code>30</code> or <code>17 &amp; 18</code>, and the programme focus. Separate the outline&rsquo;s parts with
            semicolons, and write each as <code>Title: what it covers</code>. &ldquo;Attached to&rdquo; and &ldquo;held together with&rdquo; are the titles of other programmes (several, for together with, separated by semicolons).
          </p>
          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={8}
            className="input font-mono text-xs"
            placeholder={BULK_EXAMPLE}
            aria-label="Programmes to add"
          />
          {bulkText.trim() && (
            <div className="mt-3 space-y-2 text-sm">
              <p>
                <span className="font-semibold">{bulk.items.length}</span> programme{bulk.items.length === 1 ? "" : "s"} ready to add
                {bulk.problems.length > 0 && <span className="text-red-600">, {bulk.problems.length} line{bulk.problems.length === 1 ? "" : "s"} to fix</span>}.
              </p>
              {bulk.problems.map((pr, i) => (
                <p key={`${pr.line}-${i}`} className="text-xs text-red-600">
                  {pr.line ? `Line ${pr.line}: ` : ""}{pr.reason}
                </p>
              ))}
              {bulk.items.length > 0 && (
                <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs text-muted">
                  {bulk.items.map((it, i) => (
                    <li key={i}>
                      <span className="text-ink">{it.title}</span>
                      {it.month ? ` · ${it.days.length ? daysLabel({ year, month: it.month, days: it.days }) : MONTH_NAMES[it.month - 1]}` : ""}
                      {it.timesPerYear > 1 ? ` · ${it.timesPerYear} times a year` : ""}
                      {it.suggestedBy ? ` · suggested by ${it.suggestedBy}` : ""}
                      {it.handledBy ? ` · handled by ${it.handledBy}` : ""}
                      {it.attachTitle ? ` · attached to ${it.attachTitle}` : ""}
                      {it.togetherTitles.length ? ` · together with ${it.togetherTitles.join(", ")}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {bulkError && <Notice tone="error">{bulkError}</Notice>}
          <div className="mt-4 flex gap-2">
            <button disabled={bulkBusy || bulk.items.length === 0} onClick={handleBulk} className="btn-primary">
              {bulkBusy ? "Adding…" : `Add ${bulk.items.length || ""} programme${bulk.items.length === 1 ? "" : "s"}`.replace("  ", " ")}
            </button>
            <button onClick={() => setPanel(null)} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Card>
      )}

      {showForm && (
        <Card title="Suggest a programme" description="Rough is fine. Everyone can add ideas; approving is up to those who manage events. Putting in someone else's idea? Change “Suggested by” to their name." className="mb-6">
          <ProgrammeForm
            defaultYear={year}
            defaultSuggestedBy={myName}
            people={people}
            others={others}
            years={years}
            submitLabel="Add suggestion"
            onSubmit={handleCreate}
            onCancel={() => setShowForm(false)}
          />
        </Card>
      )}

      {loading ? (
        <Loading />
      ) : loadError ? (
        <Notice tone="error">Couldn't load the planner. Check your connection and refresh.</Notice>
      ) : (
        <>
          {/* The state of the plan: how many are decided, and what it costs. */}
          <div className="card mb-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm">
                <span className="font-display text-2xl font-bold text-rccg-purple-800">{programmes.length}</span>{" "}
                <span className="text-muted">
                  programme{programmes.length === 1 ? "" : "s"} for {year}
                  {programmes.length > 0 && (
                    <>
                      {" · "}
                      {counts.major} major, {counts.side} side, {counts.fellowship} fellowship
                    </>
                  )}
                </span>
              </p>
              <p className="text-xs text-muted">
                {counts.approved} approved · {counts.suggested} waiting · {counts.declined} declined
              </p>
            </div>
            {programmes.length > 0 && (
              <div
                className="flex h-2.5 overflow-hidden rounded-full bg-mist"
                role="img"
                aria-label={`${counts.approved} approved, ${counts.suggested} waiting for a decision, ${counts.declined} declined`}
              >
                <div className="bg-rccg-green-500" style={{ width: `${(counts.approved / programmes.length) * 100}%` }} />
                <div className="bg-amber-300" style={{ width: `${(counts.suggested / programmes.length) * 100}%` }} />
                <div className="bg-gray-300" style={{ width: `${(counts.declined / programmes.length) * 100}%` }} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
              <Stat label="Approved budget" value={approvedBudget ? naira(approvedBudget) : "—"} hint="for the year, from estimates" tone="green" />
              <Stat label="Whole plan" value={planBudget ? naira(planBudget) : "—"} hint="everything not declined" />
              <Stat label="Waiting" value={counts.suggested} hint="for a decision" />
              <Stat label="Events created" value={counts.eventsCreated} tone="purple" />
            </div>
          </div>

          {/* Find things. */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[12rem] flex-1">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true">
                ⌕
              </span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, person, theme or idea"
                aria-label="Search the plan"
                className="input !pl-8"
              />
            </div>
            <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as "all" | ProgrammeKind)} aria-label="Filter by kind" className="input !w-auto">
              <option value="all">All kinds</option>
              {KIND_ORDER.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | ProgrammeStatus)} aria-label="Filter by status" className="input !w-auto">
              <option value="all">Any status</option>
              {STATUS_ORDER.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABEL[st]}
                </option>
              ))}
            </select>
            {filtersOn && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setKindFilter("all");
                  setStatusFilter("all");
                }}
                className="btn-ghost btn-sm"
              >
                Clear ({shown.length} of {programmes.length})
              </button>
            )}
          </div>

          <div role="tablist" aria-label="How to group the plan" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
            {viewTab("months", "By month")}
            {viewTab("table", "Table")}
            {viewTab("kind", "By kind")}
            {viewTab("people", "By person")}
            {viewTab("status", "By status")}
          </div>

          {programmes.length === 0 && otherEvents.length === 0 ? (
            <EmptyState
              title={`Nothing planned for ${year} yet`}
              description="Add the first idea with “Suggest a programme”, or paste many at once with “Bulk add”. A month and a rough budget help, but only the title is needed."
            />
          ) : view === "months" ? (
            <MonthsView
              year={year}
              programmes={shown}
              all={programmes}
              otherEvents={filtersOn ? [] : otherEvents}
              renderGroup={(g) => renderGroup(g, false)}
            />
          ) : view === "table" ? (
            <TableView programmes={shown} all={programmes} renderCard={(p) => renderCard(p, false)} />
          ) : view === "kind" ? (
            <div className="space-y-8">
              {[...KIND_ORDER, "none" as const].map((kind) => {
                const list = shown.filter((p) => (p.kind ?? "none") === kind);
                if (list.length === 0 && (kind === "none" || filtersOn)) return null;
                return (
                  <section key={kind}>
                    <h2 className="mb-3 text-base font-semibold text-rccg-purple-800">
                      {kind === "none" ? "No kind picked" : KIND_LABEL[kind]} <span className="font-normal text-muted">({list.length})</span>
                    </h2>
                    {list.length === 0 ? <p className="text-sm text-muted">None.</p> : groupGrid(list, true, false)}
                  </section>
                );
              })}
            </div>
          ) : view === "people" ? (
            <div className="space-y-8">
              {byPerson.length === 0 && <p className="text-sm text-muted">No programmes match.</p>}
              {byPerson.map(([name, list]) => (
                <section key={name || "nobody"}>
                  <h2 className="mb-3 text-base font-semibold text-rccg-purple-800">
                    {name || "Nobody has taken these yet"} <span className="font-normal text-muted">({list.length})</span>
                  </h2>
                  {groupGrid(list, true)}
                </section>
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {STATUS_ORDER.map((status) => {
                const list = shown.filter((p) => p.status === status);
                if (list.length === 0 && filtersOn) return null;
                return (
                  <section key={status}>
                    <h2 className="mb-3 text-base font-semibold text-rccg-purple-800">
                      {STATUS_LABEL[status]} <span className="font-normal text-muted">({list.length})</span>
                    </h2>
                    {list.length === 0 ? (
                      <p className="text-sm text-muted">None.</p>
                    ) : (
                      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map((p) => renderCard(p, true))}</div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

const STATUS_BADGE: Record<ProgrammeStatus, "amber" | "green" | "gray"> = { suggested: "amber", approved: "green", declined: "gray" };

// The whole plan as one table, in date order. A programme with no month or no day is still a row; it says so.
function TableView({
  programmes,
  all,
  renderCard,
}: {
  programmes: Programme[];
  all: Programme[];
  renderCard: (p: Programme) => React.ReactNode;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = [...programmes].sort(
    (a, b) =>
      (monthOf(a, all) ?? 99) - (monthOf(b, all) ?? 99) ||
      (a.days?.[0] ?? 99) - (b.days?.[0] ?? 99) ||
      a.createdAt.localeCompare(b.createdAt)
  );
  if (rows.length === 0) return <p className="text-sm text-muted">No programmes match.</p>;
  const total = rows.filter((p) => p.status !== "declined").reduce((sum, p) => sum + yearBudgetOf(p), 0);

  return (
    <div className="card overflow-x-auto !p-0">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <thead className="bg-rccg-purple-50 text-xs uppercase tracking-wide text-rccg-purple-800">
          <tr>
            <th className="px-3 py-2 font-semibold">Month</th>
            <th className="px-3 py-2 font-semibold">Date</th>
            <th className="px-3 py-2 font-semibold">Programme</th>
            <th className="px-3 py-2 font-semibold">Kind</th>
            <th className="px-3 py-2 font-semibold">Handled by</th>
            <th className="px-3 py-2 text-right font-semibold">Budget / year</th>
            <th className="px-3 py-2 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => {
            const month = monthOf(p, all);
            const prev = i > 0 ? monthOf(rows[i - 1], all) : undefined;
            const parent = p.partOf ? all.find((o) => o.id === p.partOf) : undefined;
            const open = openId === p.id;
            const budget = yearBudgetOf(p);
            return (
              <Fragment key={p.id}>
                <tr
                  onClick={() => setOpenId(open ? null : p.id)}
                  className={`cursor-pointer border-t border-line hover:bg-rccg-purple-50/50 ${i > 0 && month !== prev ? "border-t-2 border-t-rccg-purple-200" : ""}`}
                  aria-expanded={open}
                >
                  <td className="px-3 py-2 font-medium text-rccg-purple-800">{i === 0 || month !== prev ? (month ? MONTH_NAMES[month - 1] : "Not decided") : ""}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {p.month && p.days?.length ? daysLabel(p).replace(/ [A-Z][a-z]{2}$/, "") : <span className="text-muted">{month ? (p.month ? "To be fixed" : "With " + (parent?.title ?? "its programme")) : "—"}</span>}
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-medium">{p.title}</span>
                    {timesOf(p) > 1 && <span className="text-muted"> · {timesOf(p)} times a year</span>}
                    {parent && <span className="block text-xs text-muted">Attached to {parent.title}</span>}
                  </td>
                  <td className="px-3 py-2 text-muted">{p.kind ? KIND_LABEL[p.kind] : "—"}</td>
                  <td className="px-3 py-2 text-muted">{p.handledBy || "—"}</td>
                  <td className="num px-3 py-2 text-right">{budget ? naira(budget) : <span className="text-muted">—</span>}</td>
                  <td className="px-3 py-2">
                    <Badge tone={STATUS_BADGE[p.status]} dot>
                      {STATUS_LABEL[p.status]}
                    </Badge>
                  </td>
                </tr>
                {open && (
                  <tr className="bg-mist/50">
                    <td colSpan={7} className="px-3 py-3">
                      {renderCard(p)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        {total > 0 && (
          <tfoot>
            <tr className="border-t-2 border-line bg-rccg-purple-50/60 font-semibold">
              <td colSpan={5} className="px-3 py-2 text-right text-xs uppercase tracking-wide text-rccg-purple-800">
                Rough total (not declined)
              </td>
              <td className="num px-3 py-2 text-right">{naira(total)}</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function MonthsView({
  year,
  programmes,
  all,
  otherEvents,
  renderGroup,
}: {
  year: number;
  programmes: Programme[];
  all: Programme[];
  otherEvents: ChurchEvent[];
  renderGroup: (g: ProgrammeGroup) => React.ReactNode;
}) {
  // An attached programme with no month of its own goes in its parent's month.
  const monthOfP = (p: Programme) => monthOf(p, all);
  const unplaced = programmes.filter((p) => !monthOfP(p));
  const currentMonth = new Date().getMonth() + 1;
  const isThisYear = year === new Date().getFullYear();
  const counts = MONTH_NAMES.map((_, i) => programmes.filter((p) => monthOfP(p) === i + 1).length);

  return (
    <div className="space-y-5">
      {/* The year in one line: how many programmes each month has. Tap a month to jump to it. */}
      <nav aria-label="Jump to a month" className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
        {MONTH_NAMES.map((name, i) => (
          <a
            key={name}
            href={`#month-${i + 1}`}
            className={[
              "flex flex-col items-center rounded-lg border px-1 py-1.5 text-center text-[11px] transition-colors",
              counts[i] > 0 ? "border-rccg-purple-200 bg-rccg-purple-50 text-rccg-purple-800 hover:border-rccg-purple-400" : "border-line bg-white text-muted hover:border-rccg-purple-200",
              isThisYear && i + 1 === currentMonth ? "ring-2 ring-rccg-green-500" : "",
            ].join(" ")}
          >
            <span className="font-medium">{name.slice(0, 3)}</span>
            <span className="num text-xs font-semibold">{counts[i] || "·"}</span>
          </a>
        ))}
      </nav>

      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {MONTH_NAMES.map((name, i) => {
          const month = i + 1;
          const list = programmes.filter((p) => monthOfP(p) === month);
          const evs = otherEvents
            .filter((e) => Number(e.date.slice(5, 7)) === month)
            .sort((a, b) => a.date.localeCompare(b.date));
          const isNow = isThisYear && month === currentMonth;
          return (
            <section
              key={name}
              id={`month-${month}`}
              className={`scroll-mt-24 rounded-xl border p-3 ${isNow ? "border-rccg-green-500 bg-rccg-green-50/40" : "border-line bg-white/60"}`}
            >
              <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold text-rccg-purple-800">
                {name}
                {isNow && <span className="text-[11px] font-medium text-rccg-green-700">This month</span>}
              </h2>
              {list.length === 0 && evs.length === 0 ? (
                <p className="text-xs text-muted">Nothing yet.</p>
              ) : (
                <div className="space-y-2">
                  {groupAttached(list).map((g) => renderGroup(g))}
                  {evs.map((e) => (
                    <Link
                      key={e.id}
                      href={`/events/${e.id}`}
                      className="flex items-baseline justify-between gap-2 rounded-lg bg-mist px-3 py-2 text-xs text-muted hover:text-rccg-purple-700"
                    >
                      <span className="truncate font-medium">{e.title}</span>
                      <span className="shrink-0">{formatDate(e.date)}</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          );
        })}

        {unplaced.length > 0 && (
          <section className="rounded-xl border border-dashed border-rccg-purple-200 bg-white/60 p-3">
            <h2 className="mb-2 text-sm font-semibold text-rccg-purple-800">Month not decided</h2>
            <div className="space-y-2">{groupAttached(unplaced).map((g) => renderGroup(g))}</div>
          </section>
        )}
      </div>
    </div>
  );
}

export default function PlannerPage() {
  return (
    <RequireAuth>
      <PlannerInner />
    </RequireAuth>
  );
}
