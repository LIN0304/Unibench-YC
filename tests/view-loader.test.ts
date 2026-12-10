import { describe, expect, it, vi } from "vitest";
import { viewLoader, warmWhenIdle } from "../src/lib/viewLoader";

describe("viewLoader", () => {
  it("requests once, shares the request and remembers the value", async () => {
    const request = vi.fn(async () => "view");
    const loader = viewLoader(request);
    expect(loader.current()).toBeUndefined();
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    expect(a).toBe("view");
    expect(b).toBe("view");
    expect(loader.current()).toBe("view");
    await loader.load();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("forgets a failed request so the next load asks again", async () => {
    const request = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("view");
    const loader = viewLoader(request);
    await expect(loader.load()).rejects.toThrow("offline");
    expect(loader.current()).toBeUndefined();
    await expect(loader.load()).resolves.toBe("view");
    expect(loader.current()).toBe("view");
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("warmWhenIdle", () => {
  // Runs each idle callback on the next microtask, recording the queue.
  const manualIdle = () => {
    const queue: (() => void)[] = [];
    return {
      idle: (run: () => void) => {
        queue.push(run);
        return () => queue.splice(queue.indexOf(run), 1);
      },
      flush: async () => {
        while (queue.length) {
          queue.shift()!();
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      },
      queue,
    };
  };

  it("warms loaders one at a time, in order, past a failure", async () => {
    const order: string[] = [];
    const make = (name: string, fail = false) =>
      viewLoader(async () => {
        order.push(name);
        if (fail) throw new Error(name);
        return name;
      });
    const loaders = [make("a"), make("b", true), make("c")];
    const clock = manualIdle();
    warmWhenIdle(loaders, { idle: clock.idle });
    expect(clock.queue).toHaveLength(1);
    await clock.flush();
    expect(order).toEqual(["a", "b", "c"]);
    expect(loaders.map((loader) => loader.current())).toEqual([
      "a",
      undefined,
      "c",
    ]);
  });

  it("warms nothing when the reader saves data", () => {
    const request = vi.fn(async () => "view");
    const clock = manualIdle();
    warmWhenIdle([viewLoader(request)], { saveData: true, idle: clock.idle });
    expect(clock.queue).toHaveLength(0);
    expect(request).not.toHaveBeenCalled();
  });

  it("stops when cancelled", async () => {
    const request = vi.fn(async () => "view");
    const clock = manualIdle();
    const cancel = warmWhenIdle([viewLoader(request)], { idle: clock.idle });
    cancel();
    await clock.flush();
    expect(request).not.toHaveBeenCalled();
  });
});
