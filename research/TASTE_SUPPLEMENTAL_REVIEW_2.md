# Taste supplemental video review 2

Inspected on 2026-09-09 through the live Chrome UI using CUA. This review distinguishes the supplied post's own media from media inside its quoted post. All playback times below come from the visible X player or accessibility seek control. Screenshots were returned inline by the CUA tool during inspection; this document does not claim that separate image files were saved.

## Scope and access

Three separate research tabs were created for the supplied URLs. No post, reply, reaction, bookmark, subscription, download, or site setting was changed. No external HTTP request tool or standalone Playwright session was used for X. Third-party claims about model identity, generation process, performance, or implementation stack were read as captions, not verified as facts.

One batched tab-creation call timed out and automatically reset the CUA JavaScript session. The existing research tabs were recovered from a fresh inventory. Later, the Lentils tab unexpectedly returned an unrelated Math Pulse page while inspecting its quoted media. The parent task requested a stop to CUA activity to avoid a possible shared browser-activation race. No explicit tab-close or further navigation was performed after that stop. The resulting limit is recorded below rather than treating a media poster as a fully viewed video.

## 1. Window-controlled dark mode

Source: [mikey's window-controlled theme demonstration](https://x.com/mjbarton_/status/2093354383379399012).

**Verified media:** the main post's video; player duration **0:07**. The caption describes controlling dark mode through a window. A reply attributes the site to Figma, Vite/React, Three.js via React Three Fiber, and CSS; the implementation itself was not inspected here.

**Observed moments:**

- An actual playing frame shows an ivory résumé page with a dimensional airplane window centered above the introduction. The shade is open, revealing blue sky and pale clouds. Small résumé timeline elements remain below.
- A later playing frame, with the player showing approximately **0:04 / 0:07**, shows the shade partway down. The page surface has become gray, connecting the amount of visible daylight with the surrounding theme.
- A paused seek at **5.598 seconds**, displayed as **0:06 / 0:07**, shows the shade fully closed. The page is charcoal, the window trim is dark, and the introduction switches to light text. The geometry and content positions remain stable.

These are three different rendered states, including the intermediate shade position and a verified dark endpoint. This is stronger evidence than the caption alone. The observation does not establish the precise easing function, event-handler implementation, or accessible control behavior of the original website.

**Transferable design lesson:** a state-changing control can use an object whose behavior explains the result. Here, physically removing daylight and darkening the interface form one legible interaction. For UniBench, keep graph nodes, selected evidence, camera framing, and numeric values fixed during theme changes; update scene background, lines, labels, and controls together. A short visual response can communicate the change without replaying a data entrance animation. Do not import the airplane metaphor into an unrelated evidence workflow solely as decoration.

## 2. The video quoted by Bin Liu

Source: [Bin Liu's HyperFrames post](https://x.com/liu8in/status/2096120563156779229).

**Media identity matters:** the post has its own **1:00** video and separately quotes an OpenAI launch post whose video is **2:43**. The author's caption claims an HTML recreation using a named model and harness. This inspection targeted the **quoted OpenAI video**, as assigned. The quoted film must not be described as the author's HTML recreation.

**Verified quoted media:** the UI identified the quoted author as OpenAI and offered a 2-minute-43-second play button. It played successfully. Sampled rendered moments were:

| Player time | What the actual frame shows                                                                                                                                                                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0:00**    | A person seated in a lounge chair faces a large, nearly black rectangular display in an architectural room.                                                                                                                                                 |
| **0:10**    | A person moves through the foreground of the same room; the display and room edges provide stable spatial anchors.                                                                                                                                          |
| **0:42**    | The camera reveals the surrounding production set and lighting. Large warm-yellow ASTRA typography overlays the physical scene. The frame was checked again after seeking because the first immediate screenshot still showed the previously decoded image. |
| **1:31**    | A presenter stands in front of a projected browser slide editor. Yellow slide content, the application's chrome, and the human-scale scene are visible together.                                                                                            |
| **2:25**    | A seated person appears in a wider room composition with plants and production equipment visible in the background.                                                                                                                                         |

This is a sampled playback review, not a claim that every second or spoken line was reviewed. The native screenshots document different film moments and the visible duration. The film uses physical staging, strong typography, and a shift from scene-setting to recognizable computer work. It does not itself demonstrate an animated benchmark chart or establish any benchmark result.

**Transferable design lesson:** motion should introduce a subject, reveal context, then settle into readable working detail. In UniBench, an optional scene transition should end at an inspectable report/model/node with stable labels and controls. Oversized titles can work as a brief introduction; persistent task screens should prioritize the actual evidence and decision controls. The film's human production setting and visual polish are not proof that a browser product needs continuous camera motion.

## 3. The video quoted by Lentils

Source: [Lentils' frontend-output post](https://x.com/Lentils80/status/2093617080327127456). The quote identifies [XIVIX's source post](https://x.com/XIVIX_134/status/2093616798663086318); its URL is grounded in the quoted image link exposed by the page.

**Media identity:** Lentils' own carousel contains an image and a **1:07** video. The quoted XIVIX carousel contains a **2:27** video and a separate image depicting a white game controller. The captions make claims about an internal checkpoint and one-shot generation. Those claims were not independently verified, and they should not become model-registry or benchmark evidence.

**Actually observed:** the quoted 2:27 video was started using its own play control. An actual playing frame showed a top-down urban map with a dark central introduction panel titled **NEON BOROUGH**, yellow and pale lettering, compact controls/instructions, and two action buttons. A later UI state showed it paused at its opening poster with the same composition. A repeated source watermark was visible across the media.

**Limit:** the remaining game motion and later interaction sequence were not inspected. An unexpected page change occurred before the subsequent playback review could be completed, and the parent asked for all supplemental CUA actions to pause. No inference about later gameplay, camera tracking, collision behavior, minimap behavior, or performance is justified from this opening frame.

**Provisional lesson from the verified opening only:** a compact instruction panel can orient the user over an already-visible spatial environment, using one strong title and explicit actions. This provides an onboarding pattern, not evidence for an animation technique. Any lesson about the game's motion requires further playback inspection.

## Application boundary

This supplemental research changes no product code or benchmark data. The firm additions to the design rationale are: coordinated theme transitions with preserved spatial state; staged motion that resolves into readable work; and a clear distinction between the author's media, quoted media, captions, and actual observed frames. The Lentils quote remains a partial review.
