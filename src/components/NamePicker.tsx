"use client";

import { useId, useMemo, useState } from "react";

/**
 * A text box for one or more names, with the people on a list suggested as you type. Names are separated by
 * commas. Tapping a suggestion fills in the name being typed; anything not on the list can still be typed.
 */
export default function NamePicker({
  value,
  onChange,
  people,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  /** The names to suggest, e.g. "Sis Bunmi", with an optional small note like their role. */
  people: { name: string; note?: string }[];
  placeholder?: string;
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);

  // The name being typed is whatever follows the last comma.
  const parts = value.split(",");
  const typing = (parts[parts.length - 1] ?? "").trim().toLowerCase();
  const chosen = useMemo(() => new Set(parts.slice(0, -1).map((p) => p.trim().toLowerCase())), [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(
    () =>
      people
        .filter((p) => !chosen.has(p.name.toLowerCase()) && (!typing || p.name.toLowerCase().includes(typing)))
        .slice(0, 8),
    [people, chosen, typing]
  );

  function pick(name: string) {
    const before = parts.slice(0, -1).map((p) => p.trim()).filter(Boolean);
    onChange([...before, name].join(", ") + ", ");
  }

  const show = focused && matches.length > 0 && !(matches.length === 1 && matches[0].name.toLowerCase() === typing);

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder={placeholder}
        aria-autocomplete="list"
        aria-controls={`${id}-list`}
        className="input"
      />
      {show && (
        <ul
          id={`${id}-list`}
          className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-line bg-white py-1 shadow-lg"
        >
          {matches.map((p) => (
            <li key={p.name}>
              <button
                type="button"
                // onMouseDown so the pick lands before the input loses focus.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p.name);
                }}
                className="flex w-full items-baseline justify-between gap-3 px-3 py-1.5 text-left text-sm hover:bg-rccg-purple-50"
              >
                <span>{p.name}</span>
                {p.note && <span className="text-xs text-muted">{p.note}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
