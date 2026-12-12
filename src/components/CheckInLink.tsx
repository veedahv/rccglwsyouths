"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { checkInUrl, closeCheckIn, createCheckIn, getCheckIn, refreshCheckIn, rosterOf } from "@/lib/checkIn";
import { Notice } from "@/components/ui";
import type { ChurchEvent, Youth } from "@/types";

interface Props {
  event: ChurchEvent;
  youths: Youth[]; // the active youths: the names the ushers search
  onChange: (key: string | undefined) => void; // the page keeps the event's checkInKey
}

/**
 * The usher link for this event: a page anyone with the link can open (no sign-in) to tick people off as
 * they arrive, and to add people who aren't on the list. What they mark comes into the attendance below
 * as it happens. Turning the link off stops it working at once.
 */
export default function CheckInLink({ event, youths, onChange }: Props) {
  const key = event.checkInKey;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const roster = useMemo(() => rosterOf(youths), [youths]);
  const copy = JSON.stringify([roster, event.title, event.date, event.venue ?? ""]);

  // Keeps the ushers' copy of the names current (someone added to the youth list, or a new title), but only
  // writes when something has actually changed.
  const sent = useRef("");
  useEffect(() => {
    if (!key || sent.current === copy) return;
    sent.current = copy;
    (async () => {
      const current = await getCheckIn(key);
      if (!current) return;
      const same = JSON.stringify([current.roster, current.title, current.date, current.venue ?? ""]) === copy;
      if (!same) await refreshCheckIn(key, event, roster);
    })().catch(() => {
      sent.current = ""; // try again on the next change
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, copy]);

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      onChange(await createCheckIn(event, roster));
    } catch (err) {
      console.error(err);
      setError("Couldn't create the link. Check your connection and try again. If it keeps failing, the new Firestore rules may not be deployed yet.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    if (!key) return;
    setBusy(true);
    setError(null);
    try {
      await closeCheckIn(event.id, key);
      onChange(undefined);
      setConfirmOff(false);
    } catch (err) {
      console.error(err);
      setError("Couldn't turn the link off. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(checkInUrl(key));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      inputRef.current?.select(); // the browser blocked copying: leave it selected for them
    }
  }

  return (
    <div className="mb-5 rounded-xl border border-line bg-mist/60 p-3.5">
      <p className="text-sm font-semibold text-rccg-purple-800">Usher check-in link</p>
      <p className="mt-0.5 text-xs text-muted">
        Send this to the ushers. They open it on their phones, with no sign-in, tick people off as they arrive and add anyone who isn&apos;t on the list.
        It all comes into the attendance below.
      </p>

      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}

      {!key ? (
        <button onClick={turnOn} disabled={busy} className="btn-primary btn-sm mt-3">
          {busy ? "Creating…" : "Create usher link"}
        </button>
      ) : (
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <input ref={inputRef} readOnly value={checkInUrl(key)} onFocus={(e) => e.target.select()} aria-label="Usher check-in link" className="input min-w-[12rem] flex-1 text-xs" />
            <button onClick={copyLink} className="btn-secondary btn-sm">
              {copied ? "Copied" : "Copy link"}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Attendance check-in for ${event.title}: ${checkInUrl(key)}`)}`}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary btn-sm"
            >
              Share on WhatsApp
            </a>
            <a href={checkInUrl(key)} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
              Open
            </a>
          </div>
          <p className="text-xs text-muted">
            Anyone with this link can mark attendance for this event, so only send it to the ushers. Turn it off when the event is done.
          </p>
          {confirmOff ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="flex-1">The link will stop working. Everyone already checked in stays in the attendance.</span>
              <button onClick={turnOff} disabled={busy} className="btn-danger btn-sm">
                {busy ? "Turning off…" : "Turn off"}
              </button>
              <button onClick={() => setConfirmOff(false)} className="btn-secondary btn-sm">
                Keep it
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmOff(true)} className="btn-ghost-danger btn-sm">
              Turn off link
            </button>
          )}
        </div>
      )}
    </div>
  );
}
