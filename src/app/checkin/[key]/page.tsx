"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { cancelMark, checkInNewPerson, checkInYouth, subscribeCheckIn, subscribeMarks } from "@/lib/checkIn";
import { formatDate } from "@/lib/format";
import { formatPersonName } from "@/lib/formatName";
import Logo from "@/components/Logo";
import { Badge, Loading, Notice } from "@/components/ui";
import type { CheckIn, CheckInMark, CheckInRosterEntry } from "@/types";

// The usher page. It needs no sign-in: the long random key in the address is the private link, like the
// big screen and the OBS overlay. Ushers tick people off as they arrive, and add anyone who isn't on the
// list as a guest (name, plus phone and church if they have them) or as a youth. It only writes "marks";
// the event page turns them into the real attendance. Built for a phone held in one hand.
export default function CheckInPage() {
  const { key } = useParams<{ key: string }>();
  const [checkIn, setCheckIn] = useState<CheckIn | null>(null);
  const [marks, setMarks] = useState<CheckInMark[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [kind, setKind] = useState<"guest" | "youth">("guest"); // someone not on the list is usually a visitor
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [church, setChurch] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const stopCheckIn = subscribeCheckIn(
      key,
      (c) => {
        setCheckIn(c);
        setFailed(!c); // a link that was turned off, or a wrong address
        setLoading(false);
      },
      () => {
        setFailed(true);
        setLoading(false);
      }
    );
    const stopMarks = subscribeMarks(key, (list) => setMarks(list));
    return () => {
      stopCheckIn();
      stopMarks();
    };
  }, [key]);

  const live = useMemo(() => marks.filter((m) => !m.cancelled), [marks]);
  const checkedIds = useMemo(() => new Set(live.filter((m) => m.kind === "youth").map((m) => m.id)), [live]);
  const added = useMemo(
    () => live.filter((m) => m.kind !== "youth").sort((a, b) => b.markedAt.localeCompare(a.markedAt)),
    [live]
  );

  async function toggle(person: CheckInRosterEntry) {
    setBusyId(person.id);
    setError(null);
    try {
      const mark = live.find((m) => m.id === person.id);
      if (mark) await cancelMark(key, mark);
      else await checkInYouth(key, person);
    } catch (err) {
      console.error(err);
      setError("That didn't save. Check your connection and tap again.");
    } finally {
      setBusyId(null);
    }
  }

  async function undoAdded(mark: CheckInMark) {
    if (!window.confirm(`Take ${mark.name} off the list?`)) return;
    setBusyId(mark.id);
    setError(null);
    try {
      await cancelMark(key, mark);
    } catch (err) {
      console.error(err);
      setError("That didn't save. Check your connection and tap again.");
    } finally {
      setBusyId(null);
    }
  }

  function openAdd() {
    setName(search.trim()); // whatever they were searching for, since it wasn't found
    setShowAdd(true);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setAdding(true);
    setError(null);
    try {
      await checkInNewPerson(key, { kind, name, phone, church });
      setName("");
      setPhone("");
      setChurch("");
      setSearch("");
      setShowAdd(false);
    } catch (err) {
      console.error(err);
      setError("Couldn't add them. Check your connection and try again.");
    } finally {
      setAdding(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-mist px-4">
        <Loading />
      </div>
    );
  }
  if (failed || !checkIn) {
    return (
      <div className="min-h-screen bg-mist p-4">
        <Notice tone="error">
          This check-in link isn&apos;t working. It may have been turned off, or the address is wrong. Ask the exco who sent it for a new one.
        </Notice>
      </div>
    );
  }

  const term = search.trim().toLowerCase();
  const roster = term ? checkIn.roster.filter((y) => y.name.toLowerCase().includes(term)) : checkIn.roster;
  const youthsIn = checkIn.roster.filter((y) => checkedIds.has(y.id)).length;
  const guestsIn = added.filter((m) => m.kind === "guest").length;
  const newYouthsIn = added.filter((m) => m.kind === "newYouth").length;

  return (
    <div className="min-h-screen bg-mist pb-16">
      <header className="bg-rccg-purple-700 px-4 pb-4 pt-4 text-white">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <Logo size={34} chip />
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-rccg-purple-200">Attendance check-in</p>
            <h1 className="truncate font-display text-lg font-bold leading-tight">{checkIn.title}</h1>
            <p className="truncate text-xs text-rccg-purple-200">{[formatDate(checkIn.date), checkIn.venue].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Youths in", `${youthsIn + newYouthsIn}`],
            ["Guests", `${guestsIn}`],
            ["Not yet", `${checkIn.roster.length - youthsIn}`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line bg-white px-2 py-2.5">
              <p className="num font-display text-2xl font-bold text-rccg-purple-700">{value}</p>
              <p className="text-xs text-muted">{label}</p>
            </div>
          ))}
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search for a name…"
          aria-label="Search for a name"
          className="input py-3 text-base"
          type="search"
          autoComplete="off"
        />

        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
          {roster.map((y) => {
            const isIn = checkedIds.has(y.id);
            return (
              <li key={y.id} className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${isIn ? "bg-rccg-green-50" : ""}`}>
                <span className="min-w-0 truncate text-[15px] font-medium">{formatPersonName(y.name, y.gender)}</span>
                <button
                  onClick={() => toggle(y)}
                  disabled={busyId === y.id}
                  aria-pressed={isIn}
                  className={
                    isIn
                      ? "shrink-0 rounded-full bg-rccg-green-600 px-4 py-2 text-sm font-semibold text-white"
                      : "shrink-0 rounded-full border border-rccg-purple-300 bg-white px-4 py-2 text-sm font-semibold text-rccg-purple-700"
                  }
                >
                  {busyId === y.id ? "…" : isIn ? "✓ Here" : "Check in"}
                </button>
              </li>
            );
          })}
          {roster.length === 0 && (
            <li className="px-3.5 py-5 text-center text-sm text-muted">
              {term ? `No one matches “${search.trim()}”.` : "No names on the list yet."}
            </li>
          )}
        </ul>

        {showAdd ? (
          <form onSubmit={handleAdd} className="space-y-3 rounded-xl border border-line bg-white p-3.5">
            <p className="text-sm font-semibold text-rccg-purple-800">Add someone not on the list</p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              aria-label="Full name"
              className="input py-3 text-base"
              autoFocus
            />
            <div role="radiogroup" aria-label="Is this person a guest or a youth?" className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["guest", "Guest", "A visitor. Listed for this event only."],
                  ["youth", "Youth", "Joins the youth list."],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={[
                    "flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm",
                    kind === value ? "border-rccg-purple-500 ring-1 ring-rccg-purple-500" : "border-line",
                  ].join(" ")}
                >
                  <input
                    type="radio"
                    name="checkin-kind"
                    value={value}
                    checked={kind === value}
                    onChange={() => setKind(value)}
                    className="mt-1 accent-[#52409E]"
                  />
                  <span>
                    <span className="font-semibold text-ink">{label}</span>
                    <span className="block text-xs text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            {kind === "guest" && (
              <div className="space-y-2">
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone number (optional)"
                  aria-label="Phone number (optional)"
                  inputMode="tel"
                  className="input py-3 text-base"
                />
                <input
                  value={church}
                  onChange={(e) => setChurch(e.target.value)}
                  placeholder="Church (optional)"
                  aria-label="Church (optional)"
                  className="input py-3 text-base"
                />
              </div>
            )}
            <div className="flex gap-2">
              <button type="submit" disabled={adding || !name.trim()} className="btn-primary flex-1">
                {adding ? "Adding…" : kind === "guest" ? "Add guest" : "Add youth"}
              </button>
              <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary">
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button onClick={openAdd} className="btn-secondary w-full py-3">
            {term && roster.length === 0 ? `Add “${search.trim()}”` : "Someone not on the list? Add them"}
          </button>
        )}

        {added.length > 0 && (
          <section>
            <p className="mb-1.5 text-sm font-semibold text-ink">
              Added today <span className="font-normal text-muted">({added.length})</span>
            </p>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
              {added.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-[15px] font-medium">
                      <span className="truncate">{m.name}</span>
                      <Badge tone={m.kind === "guest" ? "purple" : "green"}>{m.kind === "guest" ? "Guest" : "New youth"}</Badge>
                    </span>
                    {(m.church || m.phone) && <span className="block truncate text-xs text-muted">{[m.church, m.phone].filter(Boolean).join(" · ")}</span>}
                  </span>
                  <button onClick={() => undoAdded(m)} disabled={busyId === m.id} className="btn-ghost-danger btn-sm shrink-0">
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
