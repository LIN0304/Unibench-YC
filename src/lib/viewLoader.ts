/**
 * Loads a view's code once and remembers it, so the shell can render a view
 * whose chunk has already arrived synchronously (inside a View Transition,
 * with its shared page title) and fall back to Suspense only before then.
 *
 * - `load()` starts the request on the first call; later calls share it.
 * - `current()` is the loaded value, or undefined until it has arrived.
 * - A failed request is forgotten, so the next `load()` asks again (a
 *   dropped connection or a redeploy should not leave a view broken for the
 *   rest of the visit).
 */
export type ViewLoader<T> = {
  load: () => Promise<T>;
  current: () => T | undefined;
};

export function viewLoader<T>(request: () => Promise<T>): ViewLoader<T> {
  let value: T | undefined;
  let pending: Promise<T> | undefined;
  return {
    load: () =>
      (pending ??= request().then(
        (loaded) => {
          value = loaded;
          return loaded;
        },
        (error: unknown) => {
          pending = undefined;
          throw error;
        },
      )),
    current: () => value,
  };
}

/**
 * Warms every loader one after another once the browser is idle, so the
 * first visit to a view usually renders from cache. One request at a time
 * keeps the warm-up out of the way of anything the reader asks for; a
 * reader who has asked to save data warms nothing (views still load when
 * opened). Returns a cancel function.
 */
export function warmWhenIdle(
  loaders: readonly ViewLoader<unknown>[],
  env: {
    saveData?: boolean;
    idle?: (run: () => void) => () => void;
  } = {},
): () => void {
  if (env.saveData) return () => undefined;
  const idle = env.idle ?? browserIdle;
  let cancelled = false;
  let cancelStep: () => void = () => undefined;
  const step = (index: number) => {
    if (cancelled || index >= loaders.length) return;
    cancelStep = idle(() => {
      if (cancelled) return;
      // A failed warm-up is not an error: the view retries when opened.
      void loaders[index]
        .load()
        .catch(() => undefined)
        .then(() => step(index + 1));
    });
  };
  step(0);
  return () => {
    cancelled = true;
    cancelStep();
  };
}

function browserIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 1200);
  return () => window.clearTimeout(id);
}
