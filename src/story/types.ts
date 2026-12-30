import type { ReactNode } from "react";
import type { Draw } from "./figures";

/** Where a label, a mark or a link on a simple page leads. */
export type StoryGo =
  /** The same page with everything on it, or another one's. */
  | { to: "everything"; view?: string; params?: Record<string, string> }
  | { to: "page"; view: string }
  | { to: "model"; id: string; result?: string }
  | { to: "report"; id: string; test?: string; model?: string }
  | { to: "post"; slug: string }
  | { to: "record"; id: string }
  | { to: "domain"; id: string }
  | { to: "hub"; name: string }
  | { to: "link"; url: string };

/** One mark: one real record. */
export interface Cell {
  name: string;
  note: string;
  color: string;
  /** An outline stands for a gap: something the source leaves out. */
  hollow?: boolean;
  /** A sign on the mark itself, so its colour is not the only word on it. */
  sign?: "checked" | "cracked";
  go?: StoryGo;
}

/** One colour of a picture, and what wears it. */
export interface Key {
  name: string;
  ink: string;
}

export interface StoryLink {
  label: string;
  go: StoryGo;
  /** The one thing to do on this page. */
  primary?: boolean;
}

export interface StoryStep {
  title: string;
  line: string;
  draw: Draw;
  /** What a mark stands for here, where that is not the page's own unit. */
  unit?: string;
  link?: StoryLink;
  /** A control the picture answers to; it stands on the picture itself. */
  control?: ReactNode;
}

export interface Story {
  cells: Cell[];
  /** What one mark stands for, in a word: "result"; "record" if left out. */
  unit?: string;
  /** What the marks' own colours say. */
  keys?: readonly Key[];
  steps: StoryStep[];
  /** What the marks were read from, and when. */
  asOf: string;
  /** What the full page adds, in a few words. */
  everything: string;
  next: { label: string; line: string; go: StoryGo }[];
}
