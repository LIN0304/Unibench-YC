import { viewIds } from "../lib/views";

/**
 * The front door stands at "/". Frontier Pulse has its own address now
 * (/pulse), and the links people saved before that, "/#v=4&…" for a place in
 * the story and "/?view=…" for a page of the dashboard, still open what they
 * always did.
 */
export const isFront = ({
  pathname,
  search,
  hash,
}: Pick<Location, "pathname" | "search" | "hash">) =>
  pathname === "/" &&
  !hash.startsWith("#v=4&") &&
  !(viewIds as readonly string[]).includes(
    new URLSearchParams(search).get("view") ?? "",
  );
