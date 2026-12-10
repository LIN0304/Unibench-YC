/**
 * "Buy us a coffee": a Stripe Payment Link (https://buy.stripe.com/…).
 *
 * Stripe hosts the whole checkout, so the site never sees card details,
 * holds no Stripe key and loads no third-party script; the link is a plain
 * link until the reader follows it. Set VITE_SUPPORT_URL at build time (the
 * Vercel project's environment, or .env.local for the dev server) to the
 * Payment Link Stripe gives you. Until it is set, or when it is anything but
 * an https://buy.stripe.com/ link, the site shows no support link at all.
 */
export function supportHref(raw: string | undefined | null): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "buy.stripe.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname.length < 2
  )
    return null;
  return url.href;
}

/** The configured Payment Link, or null when there is none to show. */
export const supportUrl = supportHref(
  import.meta.env.VITE_SUPPORT_URL as string | undefined,
);

/** Read by assistive technology after the visible words of a support link. */
export const supportNote = "Stripe, opens in a new tab";
