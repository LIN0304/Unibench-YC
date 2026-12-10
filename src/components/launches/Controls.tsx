import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Toggles } from "./ledgerModel";

export interface Chip {
  id: string;
  label: string;
  pressed: boolean;
  onPress: () => void;
}

/**
 * A row of chips is one Tab stop (C-18): the arrows, Home and End move
 * between its buttons, Tab leaves it. A pressed chip is the cursor: strong
 * text over the dashed cream underline (.cs-tab, aria-pressed), never a
 * colour alone.
 */
export function ChipToolbar({
  label,
  chips,
  className = "",
}: {
  label: string;
  chips: Chip[];
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      chips.findIndex((chip) => chip.pressed),
    ),
  );
  const current = Math.min(active, chips.length - 1);
  const focusAt = (index: number) => {
    const next = (index + chips.length) % chips.length;
    setActive(next);
    ref.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = {
      ArrowRight: current + 1,
      ArrowDown: current + 1,
      ArrowLeft: current - 1,
      ArrowUp: current - 1,
      Home: 0,
      End: chips.length - 1,
    };
    if (!(event.key in step)) return;
    event.preventDefault();
    focusAt(step[event.key]);
  };
  return (
    <div className={`rl-chips ${className}`.trim()}>
      <span className="cs-label" id={id}>
        {label}
      </span>
      <div role="toolbar" aria-labelledby={id} ref={ref} onKeyDown={onKeyDown}>
        {chips.map((chip, index) => (
          <button
            key={chip.id}
            type="button"
            className="cs-tab rl-chip"
            aria-pressed={chip.pressed}
            tabIndex={index === current ? 0 : -1}
            onFocus={() => setActive(index)}
            onClick={chip.onPress}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A labelled native select: 40px tall, 14px (16px on phones, .cs-input).
 * The label stands beside the select (for/id), never around it, so the
 * select's name is the label alone, not the label plus its options.
 */
export function Pick({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="rl-pick">
      <label className="cs-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="cs-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Chapter 02's controls; they set what the timeline, the charts and the
 * table count: the unit (models or announcements), which other units are in
 * (previews; snapshots and variants), unverified dates, one provider, and
 * the years the timeline spans.
 */
export function Controls({
  toggles,
  onToggles,
  provider,
  providers,
  onProvider,
  years,
  span,
  onYears,
}: {
  toggles: Toggles;
  onToggles: (next: Toggles) => void;
  provider: string | null;
  providers: string[];
  onProvider: (provider: string | null) => void;
  years: number[];
  span: [number, number];
  onYears: (span: [number, number]) => void;
}) {
  const set = (patch: Partial<Toggles>) => onToggles({ ...toggles, ...patch });
  const yearOptions = years.map((year) => ({
    value: String(year),
    label: String(year),
  }));
  return (
    <div className="rl-controls">
      <ChipToolbar
        label="Count"
        chips={[
          {
            id: "models",
            label: "Models",
            pressed: toggles.unit === "models",
            onPress: () => set({ unit: "models" }),
          },
          {
            id: "announcements",
            label: "Announcements",
            pressed: toggles.unit === "announcements",
            onPress: () => set({ unit: "announcements" }),
          },
        ]}
      />
      <ChipToolbar
        label="Include"
        chips={[
          {
            id: "previews",
            label: "Previews",
            pressed: toggles.previews,
            onPress: () => set({ previews: !toggles.previews }),
          },
          {
            id: "snapshots",
            label: "Snapshots and variants",
            pressed: toggles.snapshots,
            onPress: () => set({ snapshots: !toggles.snapshots }),
          },
          {
            id: "unverified",
            label: "Unverified dates",
            pressed: toggles.unverified,
            onPress: () => set({ unverified: !toggles.unverified }),
          },
        ]}
      />
      <Pick
        label="Provider"
        value={provider ?? ""}
        options={[
          { value: "", label: "All providers" },
          ...providers.map((p) => ({ value: p, label: p })),
        ]}
        onChange={(value) => onProvider(value || null)}
      />
      <Pick
        label="From"
        value={String(span[0])}
        options={yearOptions}
        onChange={(value) =>
          onYears([Number(value), Math.max(Number(value), span[1])])
        }
      />
      <Pick
        label="To"
        value={String(span[1])}
        options={yearOptions}
        onChange={(value) =>
          onYears([Math.min(span[0], Number(value)), Number(value)])
        }
      />
    </div>
  );
}
