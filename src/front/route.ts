import { viewIds } from "../lib/views";

type Place = Pick<Location, "pathname" | "search" | "hash">;
/**
 * A saved link, "#v=4&…" for a place in Pulse studio (the eight chapters
 * Frontier Pulse was before) or "?view=…" for a page of the
 * dashboard, opens what it always did, at "/" and at "/pulse".
 */
const isSaved = ({ search, hash }: Place) =>
  hash.startsWith("#v=4&") ||
  (viewIds as readonly string[]).includes(
    new URLSearchParams(search).get("view") ?? "",
  );
/** The front door stands at "/". */
export const isFront = (place: Place) =>
  place.pathname === "/" && !isSaved(place);
/** Frontier Pulse, the film, stands at "/pulse"; its studio at /pulse/studio. */
export const isFilm = (place: Place) =>
  /^\/pulse\/?$/.test(place.pathname) && !isSaved(place);
