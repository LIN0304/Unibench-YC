import type { ReactNode } from "react";
import type { Draw } from "./figures";
import type { Way } from "./flight";

/** Where a label, a square or a link on a simple page leads. */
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

/** One square: one real record. */
export interface Cell {
  name: string;
  note: string;
  color: string;
  /** An outline stands for a gap: something the source leaves out. */
  hollow?: boolean;
  /** A sign on the square itself, so its colour is not the only word on it. */
  sign?: "checked" | "cracked";
  go?: StoryGo;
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
  /** How the squares travel into this step; "fly" when left out. */
  via?: Way;
  link?: StoryLink;
  /** A control the picture answers to, under the words. */
  control?: ReactNode;
}

export interface Story {
  cells: Cell[];
  steps: StoryStep[];
  /** What the squares were read from, and when. */
  asOf: string;
  /** What the full page adds, in a few words. */
  everything: string;
  next: { label: string; line: string; go: StoryGo }[];
}
