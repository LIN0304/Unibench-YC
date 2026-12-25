/*
 * GET /api/card?screen=models:all:0: one screen of the Telegram bot as a
 * picture, in the site's style. The screens are in
 * supabase/functions/_shared/bot-screens.js, the drawing in _lib/draw.js.
 *
 * Public, like the data in it. It draws only what an address names in the
 * live lists, never words sent to it.
 */
import {
  needsTests,
  screen,
} from "../supabase/functions/_shared/bot-screens.js";
import { loadFeed } from "../supabase/functions/_shared/model-feed.js";
import { picture } from "./_lib/draw.js";
import { loadTests } from "./_lib/epoch.js";

const feeds = {};
const results = {};

export async function GET(request) {
  const address = new URL(request.url).searchParams.get("screen") ?? "";
  if (address.length > 200) return new Response("Not found", { status: 404 });
  try {
    const [feed, tests] = await Promise.all([
      loadFeed({ memory: feeds }),
      // The sites' screen says so itself when the results do not answer.
      needsTests(address)
        ? loadTests({ memory: results }).catch(() => null)
        : null,
    ]);
    const made = screen(address, { feed, tests });
    if (!made?.art) return new Response("Not found", { status: 404 });
    const at = new Date(feed.checkedAt);
    const stamp = `${at.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })}, ${at.toISOString().slice(11, 16)} UTC`;
    return new Response(picture(made, stamp), {
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=0, s-maxage=60",
      },
    });
  } catch (error) {
    console.error("card:", error?.message);
    return new Response("The picture could not be made", {
      status: 502,
      headers: { "cache-control": "no-store" },
    });
  }
}
