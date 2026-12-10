import { describe, expect, it } from "vitest";
import { supportHref } from "../src/lib/support";

describe("supportHref", () => {
  it("accepts a Stripe Payment Link, live or test mode", () => {
    expect(supportHref("https://buy.stripe.com/7sI5lQ0zZ1aB2cd3ef")).toBe(
      "https://buy.stripe.com/7sI5lQ0zZ1aB2cd3ef",
    );
    expect(supportHref("  https://buy.stripe.com/test_00g5kE  ")).toBe(
      "https://buy.stripe.com/test_00g5kE",
    );
    expect(
      supportHref("https://buy.stripe.com/7sI5lQ?prefilled_email=a%40b.c"),
    ).toBe("https://buy.stripe.com/7sI5lQ?prefilled_email=a%40b.c");
  });

  it("shows nothing when no link is configured", () => {
    for (const raw of [undefined, null, "", "   "])
      expect(supportHref(raw), String(raw)).toBeNull();
  });

  it("refuses anything that is not an https://buy.stripe.com/ link", () => {
    for (const raw of [
      "http://buy.stripe.com/7sI5lQ",
      "https://buy.stripe.com/",
      "https://buy.stripe.com",
      "https://stripe.com/7sI5lQ",
      "https://checkout.stripe.com/c/pay/cs_live_abc",
      "https://buy.stripe.com.example.com/7sI5lQ",
      "https://example.com/?u=https://buy.stripe.com/7sI5lQ",
      "https://user:pass@buy.stripe.com/7sI5lQ",
      "https://buy.stripe.com:8443/7sI5lQ",
      "javascript:alert(1)//buy.stripe.com/x",
      "data:text/html,<a href=https://buy.stripe.com/x>",
      "buy.stripe.com/7sI5lQ",
      "not a url",
    ])
      expect(supportHref(raw), raw).toBeNull();
  });
});
