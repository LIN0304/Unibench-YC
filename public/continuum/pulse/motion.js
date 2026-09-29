/* Frontier Pulse · motion. Owner: U1 core-motion. Spec: .cache/pulse-design/PULSE-SPEC.md §4.
   The story's clock, in the dashboard's motion grammar (acknowledge 110,
   disclose 200, continuity 340, settle 560 ms; pulse/10-system.css): when
   the page is shown (the lift) and the one landing that plays then, the
   field's one morph verb, the lens morph's recede, the release of finished
   arrivals, and a pass-through chapter's settle. Motion that carries a value
   never overshoots; everything here lands on the same final picture that
   reduced motion shows at once. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const { app, $, $$, on, emit, motionOff } = kit;
  const body = document.body;
  const ms = (name, fallback) => parseFloat(kit.token(name)) || fallback;
  const standard = () => kit.token("--ease-standard") || "cubic-bezier(0.2, 0, 0, 1)";

  // One verb for "same cells, new arrangement" (§4.7): the Origins view
  // switch morphs like a lens change, and a scroll during a morph keeps its
  // start frame and clock, so only its live, scroll-linked target moves
  // (hooks S5 and H13). The reference snaps both under reduced motion.
  globalThis.__PULSE_MORPH__ = () => true;
  const MORPH_MS = 600;
  // The chapter handoff raises a panel 16 px, the dashboard's page raise
  // (hook S6; the reference travelled 70 px).
  globalThis.__PULSE_TRAVEL__ = 16;

  /* ---- The lift (§4.3) ---------------------------------------------------
     The readiness gate (setup, §2.7) shows the page complete at load. When
     motion is allowed, pj-boot (hook H1) keeps holding the story and the
     field for the landing; the chrome is already shown. The lift is:
     - standalone: at "modules", at the end of the load task (once every
       module has answered it), so the gate and pj-boot lift in one frame;
     - hosted (/ and the studio): on the host's "unibench:intro-lift", never
       before "modules" and at the latest 1,000 ms after it;
     - at once, with no landing, when motion is off (any source) or when the
       reader moves first: a chapter change (go(k) included) or any trusted
       input before the lift. The latest target wins. */
  const LANDING_MS = 1100; // every landing motion, counts included, ends by then
  // Without the host's word the frame lifts on its own, inside the second
  // after "modules": the timer is a little shorter, so a late one still is.
  const HOST_LIMIT_MS = 900;
  // Landing step 6: the sweep's wedge is shown from +800 ms, once the nodes
  // stand, over --motion-ack, so it is whole by +910 ms: a frame that began
  // before +1,000 ms but is sampled after it (a heavy one) reads the timeline
  // of its own start, and still reads the wedge whole.
  const SWEEP_AT = 800;
  const WIDE = matchMedia("(min-width: 761px)");
  const hero = $(".panel.hero");
  const initial = kit.current().act;
  let ready = false, lifted = false, hostSaid = false, moved = null, limit = 0, landingTimer = 0;
  // The early script (hook H1) notes a reader who acted before this module
  // ran; the attribute has done its work once read.
  const movedEarly = () => {
    if (!body.hasAttribute("data-pj-moved")) return;
    delete body.dataset.pjMoved;
    moved ??= "input";
  };

  // Where the gather starts: the centre of the "2,022" numeral, in layout
  // units. Read before the lift makes anything visible.
  function numeralCentre() {
    const total = app.index.data.observations.length;
    const numeral = $$(".hero-stats b").find((figure) => Number(figure.textContent.replace(/,/g, "")) === total);
    const box = numeral?.getBoundingClientRect();
    if (!box?.width || !innerWidth || !innerHeight) return null;
    return { x: (box.left + box.width / 2) / innerWidth, y: (box.top + box.height / 2) / innerHeight, total };
  }

  function lift(landing) {
    // The core's own fail-safe (integration.js) may have shown the story
    // already; it is lifted once.
    if (body.hasAttribute("data-pj-lifted")) lifted = true;
    if (lifted || !ready) return;
    lifted = true;
    clearTimeout(limit);
    movedEarly();
    // A chapter change the story has taken but not yet announced (go(k) in
    // this same task) counts as the reader moving first.
    const act = kit.current().act;
    if (act !== initial) moved = "chapter";
    // The story is already on screen if the early script's 4 s fail-safe
    // showed it before this lift (a very slow load): it then keeps what the
    // reader has seen, and its chapter settles at once, with no count.
    const held = body.classList.contains("pj-boot");
    const play = landing && !moved && !motionOff() && held;
    // At 761 px and wider, chapter 00 lands by gathering the field out of
    // its numeral, in the same task that makes the field visible.
    const centre = play && act === 0 && WIDE.matches ? numeralCentre() : null;
    body.classList.remove("pj-boot");
    body.dataset.pjLifted = String(Math.round(performance.now()));
    if (play) body.dataset.pjLanding = "";
    emit("lift", { act, landing: play });
    // The first chapter's arrival starts here, announced once. A reader who
    // changed chapter has that chapter's arrival already; one who acted
    // without leaving gets the chapter at once, as a pass-through.
    if (moved !== "chapter") kit.arriveFirst?.({ landing: play, quick: moved === "input" || (!held && !motionOff()) });
    // The landing's clock starts once the lift's own work is done, so the
    // first frame the reader sees is its first frame: the marks still on
    // the numeral, the figures at 10, the poster not yet wiped. The lift's
    // time is restated with it (ms since the time origin).
    const at = performance.now();
    body.dataset.pjLifted = String(Math.round(at));
    if (!play) return;
    // The gather starts on the field's first drawn frame (hook H1b), so the
    // first thing the reader sees of the field is always the marks on the
    // numeral, and it is complete by +600 ms however late that frame comes.
    if (centre) {
      const { x, y, total } = centre;
      app.morphFrom(Array.from({ length: total }, () => ({ x, y, z: 0, alpha: 0 })), at + MORPH_MS);
    }
    const settle = ms("--motion-settle", 560), disclose = ms("--motion-disclose", 200), ease = standard();
    // The field's contours and labels fade in with the gather; on phones,
    // or on a story opened at another chapter, the field is simply shown in
    // its final arrangement.
    if (centre) $("#semantic-canvas")?.animate([{ opacity: 0 }, {}], { duration: settle, easing: ease });
    else $("#world")?.animate([{ opacity: 0 }, {}], { duration: disclose, easing: ease });
    // The sweep has circled since the radar was built (so its pings keep
    // their phase); only its wedge's opacity arrives.
    if (act === 0) $(".pj-radar-sweep")?.animate([{ opacity: 0 }, {}], { delay: SWEEP_AT, duration: ms("--motion-ack", 110), easing: ease, fill: "backwards" });
    // Everything the lift started runs on the lift's clock, not on the first
    // frame after it (which the gather and the rise make a heavy one).
    for (const run of document.getAnimations())
      if (run.startTime === null && run.playState !== "idle" && Number.isFinite(run.effect?.getComputedTiming().endTime)) run.startTime = at;
    landingTimer = setTimeout(endLanding, LANDING_MS);
  }
  // The landing's designed end has passed: chapter 00 lets go of its
  // arrival first, so dropping the landing's own timing replays nothing.
  function endLanding({ letGo = true } = {}) {
    clearTimeout(landingTimer);
    if (!body.hasAttribute("data-pj-landing")) return;
    if (letGo) release(hero);
    delete body.dataset.pjLanding;
  }

  on("modules", () => {
    ready = true;
    // Every module answers "modules" first, in this same task.
    queueMicrotask(() => {
      movedEarly();
      if (moved || motionOff() || !body.classList.contains("pj-boot")) return lift(false);
      if (!kit.hosted || hostSaid) return lift(true);
      limit = setTimeout(() => lift(true), HOST_LIMIT_MS);
    });
  });
  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || event.source !== window.parent) return;
    if (event.data?.type !== "unibench:intro-lift") return;
    hostSaid = true;
    lift(true);
  });
  // The reader moves first: the page is theirs at once.
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"])
    window.addEventListener(type, (event) => {
      if (lifted || !event.isTrusted) return;
      moved ??= "input";
      lift(false);
    }, { capture: true, passive: true });
  on("sync", ({ act }) => {
    if (lifted || act === initial) return;
    moved = "chapter";
    lift(false);
  });
  on("motion", ({ off }) => {
    if (!off) return;
    lift(false);
    endLanding();
    clearTimeout(morphTimer);
    delete body.dataset.pjMorph;
  });

  /* ---- Release the fills (§4.4) -------------------------------------------
     Once an arrival's designed end has passed, or at the next chapter
     change (integration.js), its panel lets go of pulse-enter: a list the
     story re-renders later (the rail on a selection, the chips) no longer
     plays the arrival again, and hover and selection transitions run. Every
     arrival ends on its element's resting style, so this changes no pixel.
     A finished animation that still fills (a legacy rule) is let go too. */
  function releaseFinished() {
    for (const run of document.getAnimations())
      if (run.playState === "finished" && run instanceof CSSAnimation) run.cancel();
  }
  function release(panel) {
    if (panel) {
      panel.classList.remove("pulse-enter");
      delete panel.dataset.pjPace;
    }
    releaseFinished();
  }
  // An animation that ends outside an arrival (a node a module re-inserts,
  // a row the story re-renders) is let go the moment it ends.
  document.addEventListener("animationend", (event) => {
    const pseudo = event.pseudoElement || null;
    for (const run of event.target.getAnimations({ subtree: Boolean(pseudo) }))
      if (run instanceof CSSAnimation && run.animationName === event.animationName && (run.effect?.pseudoElement || null) === pseudo && run.playState === "finished")
        run.cancel();
  }, true);
  let arrival = 0, releaseFrame = 0, releaseTimer = 0;
  on("arrive", ({ panel, pace, first }) => {
    const id = ++arrival;
    cancelAnimationFrame(releaseFrame);
    clearTimeout(releaseTimer);
    // A later arrival takes over from the landing (a return to chapter 00
    // is an ordinary arrival, inside the 800 ms budget).
    if (!first) endLanding({ letGo: false });
    if (!panel) return;
    const letGo = () => { if (id === arrival) release(panel); };
    // A chapter passed through settles as one piece, then lets go.
    if (pace === "quick") {
      releaseTimer = setTimeout(letGo, ms("--motion-disclose", 200) + 40);
      return;
    }
    // One frame on, every module has started its part of the arrival; the
    // panel lets go once the last of them has ended (its designed end).
    releaseFrame = requestAnimationFrame(() => {
      let left = 0;
      for (const run of panel.getAnimations({ subtree: true })) {
        if (run.playState !== "running") continue;
        const timing = run.effect?.getComputedTiming();
        if (!timing || !Number.isFinite(timing.endTime)) continue;
        left = Math.max(left, timing.endTime - (Number(timing.localTime) || 0));
      }
      releaseTimer = setTimeout(letGo, Math.min(1200, left + 40));
    });
  });

  /* ---- The lens morph (§4.7) ------------------------------------------------
     The pressed lens acknowledges (its own styles), the field morphs for
     600 ms, and meanwhile body[data-pj-morph] lets the title backdrop, the
     radar and the rail recede and pauses the sweep, so only one region
     moves. The latest press wins. */
  let lens = app.getState().lens, morphTimer = 0;
  document.addEventListener("click", (event) => {
    if (!event.target.closest?.("[data-lens]")) return;
    const next = app.getState().lens;
    if (next === lens) return;
    lens = next;
    clearTimeout(morphTimer);
    if (motionOff()) return;
    body.dataset.pjMorph = "";
    morphTimer = setTimeout(() => delete body.dataset.pjMorph, MORPH_MS);
  });
  on("sync", ({ state }) => { lens = state.lens; });
})();
