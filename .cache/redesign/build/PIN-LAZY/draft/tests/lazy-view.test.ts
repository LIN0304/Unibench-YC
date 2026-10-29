import { describe, expect, it } from "vitest";
import { lazyView } from "../src/components/LazyView";

// lazyView is how App names a view's chunk (SPEC §3.1 Work 2). A visit
// renders without a fallback exactly when loaded() is true, so these pin
// when it flips and that a view keeps one component once it is in.
const View = () => null;
const Named = () => null;

describe("lazyView", () => {
  it("is not loaded until its chunk is in, then returns the same component", async () => {
    let calls = 0;
    const view = lazyView(async () => {
      calls += 1;
      return { default: View };
    });
    expect(view.loaded()).toBe(false);
    expect(view.module()).toBeNull();
    await view.preload();
    expect(view.loaded()).toBe(true);
    expect(view.module()).toBe(View);
    await view.preload();
    expect(view.module()).toBe(View);
    expect(calls).toBe(1);
  });

  it("joins a load already running instead of starting another", async () => {
    let calls = 0;
    let finish: (value: { default: typeof View }) => void = () => undefined;
    const view = lazyView(() => {
      calls += 1;
      return new Promise<{ default: typeof View }>((resolve) => {
        finish = resolve;
      });
    });
    const first = view.preload();
    const second = view.preload();
    expect(second).toBe(first);
    finish({ default: View });
    await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(view.loaded()).toBe(true);
  });

  it("reads a named export through pick", async () => {
    const view = lazyView(
      async () => ({ Named, Other: View }),
      (module) => module.Named,
    );
    await view.preload();
    expect(view.module()).toBe(Named);
  });

  it("rejects a failed load, stays unloaded, and tries again on the next preload", async () => {
    let calls = 0;
    const view = lazyView(async () => {
      calls += 1;
      if (calls === 1) throw new Error("offline");
      return { default: View };
    });
    await expect(view.preload()).rejects.toThrow("offline");
    expect(view.loaded()).toBe(false);
    expect(view.module()).toBeNull();
    await view.preload();
    expect(calls).toBe(2);
    expect(view.module()).toBe(View);
  });

  it("keeps the error when a retry fails and the error names no module URL", async () => {
    const view = lazyView(async (): Promise<{ default: typeof View }> => {
      throw new Error("Importing a module script failed.");
    });
    await expect(view.preload()).rejects.toThrow("module script failed");
    await expect(view.preload()).rejects.toThrow("module script failed");
    expect(view.loaded()).toBe(false);
  });

  it("fails rather than render nothing when the export is missing", async () => {
    const view = lazyView(
      async () => ({ Other: View }),
      (module: { Other: typeof View; Missing?: typeof View }) =>
        module.Missing as typeof View,
    );
    await expect(view.preload()).rejects.toThrow("no such export");
    expect(view.loaded()).toBe(false);
  });
});
