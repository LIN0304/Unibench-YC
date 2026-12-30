/*
 * Which models a visitor sees without asking: the ones anyone can use, from
 * the day they came out until their sixtieth day. An older model is shown
 * once the visitor adds it, and it stays added on this device. A model its
 * maker has announced but not opened is named in one strip (HeldStrip.tsx)
 * and stands nowhere else.
 */
import { useSyncExternalStore } from "react";
import file from "../../data/availability/held.json";

export { PUBLIC_DAYS, today, windowOn } from "./sixtyDays";

export interface HeldModel {
  name: string;
  maker: string;
  ids: string[];
  date: string;
  /** Who can use it for now. */
  access: string;
  source: string;
}
export const held: HeldModel[] = file.held;
export const heldCheckedAt = file.checkedAt;

/** "GPT-5.5-Cyber", "gpt-5-5-cyber" and "openai/gpt-5.5-cyber" are one. */
export const plainName = (name: string) =>
  name
    .toLowerCase()
    .replace(/^[^/]*\//, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-z0-9]+/g, "");
/** What a model is remembered by. Its bracketed note counts: "GPT-4o (May 2024)". */
export const modelKey = (name: string) => plainName(name.replace(/[()]/g, " "));
const closed = new Set(
  held.flatMap(({ name, ids }) => [name, ...ids]).map(plainName),
);
/** Announced, but not open to everyone. */
export const isHeld = (...names: (string | undefined)[]) =>
  names.some((name) => name && closed.has(plainName(name)));

/* ---- The models a visitor added ------------------------------------------ */
const KEY = "unibench-my-models";
const NONE: readonly string[] = [];
let mine: readonly string[] | null = null;
const listeners = new Set<() => void>();
function read(): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((key): key is string => typeof key === "string")
      : NONE;
  } catch {
    return NONE;
  }
}
const now = () => (mine ??= read());
export function setMyModels(keys: Iterable<string>) {
  mine = [...new Set(keys)];
  try {
    localStorage.setItem(KEY, JSON.stringify(mine));
  } catch {
    /* Private browsing: they stay for as long as the page does. */
  }
  for (const listener of listeners) listener();
}
export const toggleMyModel = (key: string) =>
  setMyModels(
    now().includes(key) ? now().filter((one) => one !== key) : [...now(), key],
  );
function subscribe(listener: () => void) {
  const other = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    mine = read();
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", other);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", other);
  };
}
/** The keys (modelKey) of the added models. */
export const useMyModels = () =>
  useSyncExternalStore(subscribe, now, () => NONE);
