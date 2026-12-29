/*
 * The page header's export buttons stand before the page below them has
 * loaded. A press is an event, and it waits a few seconds for a page that is
 * still on its way, so no click is lost.
 */
const EVENT = "unibench:export";
const WAITS_MS = 8000;
let asked = { view: "", at: 0 };

export function askExport(view: string) {
  asked = { view, at: Date.now() };
  window.dispatchEvent(new CustomEvent(EVENT, { detail: view }));
}

/** Runs `answer` for each press meant for `view`; returns how to stop. */
export function onExportAsked(view: string, answer: () => void) {
  const run = () => {
    asked = { view: "", at: 0 };
    answer();
  };
  const heard = (event: Event) => {
    if ((event as CustomEvent<string>).detail === view) run();
  };
  if (asked.view === view && Date.now() - asked.at < WAITS_MS) run();
  window.addEventListener(EVENT, heard);
  return () => window.removeEventListener(EVENT, heard);
}
