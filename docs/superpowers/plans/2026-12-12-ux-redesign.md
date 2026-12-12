# UX Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework the player and TV screens so a non-gamer can play without scrolling, mis-tapping Accuse or pressing meaningless buttons. Stage every state change, and make the 3D board smooth.

**Architecture:**
- Two pure helpers in a new `src/ui/steps.ts` decide what a player can do, and what the game answers for them. Both are unit-tested.
- `src/ui/game.ts` renders from them. It gets a tabbed phone layout and waits for `sceneStage` beats before prompting.
- The pickers move to `src/ui/pickers.ts`: steppers, with hold-to-confirm for accusing.
- The TV panel in `src/ui/net.ts` becomes fixed regions.
- The animation loop in `src/ui/board3d.ts` gets damped camera motion and gliding pieces.

**Tech Stack:** TypeScript, Vite, Vitest, three.js, plain DOM via `h()` from `src/ui/dom.ts`.

**Spec:** `docs/superpowers/specs/2026-12-12-ux-redesign-design.md`

## Global Constraints
- No rule, net or crypto changes: `src/game/engine.ts`, `src/net/room.ts` and `src/local.ts` behave as now.
- Every new user-facing string goes in `src/i18n.ts` with Arabic and English. Gendered forms follow the existing `ev_*` pattern.
- The existing look stays: brass buttons (`ui-btn-*.webp`), parchment notebook, fonts.
- Every beat is tap-to-skip. No new beat is longer than 1.6 s.
- `prefers-reduced-motion` disables the new transitions.
- Phone breakpoint: `max-width: 860px`. The phone page never scrolls; only the Notebook tab scrolls.
- Hold-to-accuse takes 1.5 s.
- Never commit `src/zz-view.ts`. Use explicit `git add` paths, and the commit trailer from the session.

## Review Focus
- **The suggester is also a possible refuter:** that can't happen, because refuters are the other seats. Still, if `autoAnswer` is given an empty hand, it must return `pass`.
- **One device, a refuter with no match:** the game must not show the "pass the device" curtain for them. A test in Task 2 pins this through `LocalSession`.
- **A rotated phone, or a short screen (≤ 640 px tall):** the tab bar and step card stay visible. A Task 4 check screenshots 390×640.
- **Releasing hold-to-accuse early:** nothing is sent. A Task 3 test pins it.
- **The TV in a 6-player game, mid-suggestion:** the side panel still has no scrollbar. A Task 6 check uses 1366×768.

---

### Task 1: Turn and answer helpers

**Files:**
- Create: `src/ui/steps.ts`
- Test: `src/ui/steps.test.ts`

**Interfaces:**
- **Produces:**
  - `type Step = { primary?: StepAction; secondary: StepAction[]; solve: boolean; autoEnd: boolean; pickSquare: boolean }`
  - `type StepAction = 'roll' | 'passage' | 'suggest' | 'end'`
  - `turnStep(s: State, me: number): Step | null`: null when it isn't my turn, it's the refute phase, or the game is over.
  - `type Answer = { kind: 'pass' } | { kind: 'show'; card: Card } | { kind: 'choose'; cards: Card[] }`
  - `autoAnswer(hand: readonly Card[], sg: Suggestion): Answer`
- **Consumes:** `reachable`, `inRoom`, `matching` and `State` from `src/game/engine.ts`; `PASSAGES` from `src/game/data.ts`.

- [ ] **Step 1: Write the failing tests** in `src/ui/steps.test.ts`, building states with `newGame` and `apply`:
  - start, in a corridor: `{ primary: 'roll', secondary: [], solve: true, autoEnd: false, pickSquare: false }`
  - start, in a room with a passage: `secondary` contains `'passage'`
  - start, summoned into a room: `secondary` contains `'suggest'`
  - move: `{ primary: undefined, pickSquare: true, solve: false }`
  - act after entering a room: `primary: 'suggest'`, `secondary: ['end']`, `solve: true`
  - act in a corridor: `autoEnd: true`, `primary: undefined`
  - post: `primary: 'end'`, `solve: true`
  - not my turn, or refute phase: `null`
  - `autoAnswer([], sg)` → `{ kind: 'pass' }`; one match → `show` with that card; two matches → `choose` with both
- [ ] **Step 2:** Run `npx vitest run src/ui/steps.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement both functions in `src/ui/steps.ts`.
  - The flags mirror the conditions now inline at `src/ui/game.ts:142-157`: `canSuggest`, the passage check, and `end` disabled during move.
  - `autoEnd` = phase `act` with `!s.canSuggest`, or not in a room.
- [ ] **Step 4:** Run `npx vitest run`. Expected: all pass.
- [ ] **Step 5:** Commit: `git add src/ui/steps.ts src/ui/steps.test.ts`, message "Turn and answer helpers".

### Task 2: Automatic answers and auto end turn

**Files:**
- Modify: `src/ui/game.ts` (`render`, `refute`, curtain block)
- Modify: `src/i18n.ts` (keys `youHaveNone`: 'ليس معك أيٌّ منها' / 'You have none of these'; `youShowed`: 'أريتَ {c}' / 'You showed {c}')
- Test: `src/local.test.ts`

**Interfaces:**
- **Consumes:** `turnStep` and `autoAnswer` (Task 1).
- **Produces:** `toast(text: string)` in `game.ts`: a non-blocking 2 s note at the bottom of the Turn tab. Task 4 places it.

- [ ] **Step 1: Write the failing test** in `src/local.test.ts`: `'refuter with no match passes without input'`. Drive a `LocalSession` to a suggestion where the next seat has no matching card. Call the new exported `autoRefute(sess)` from `src/ui/steps.ts`, and assert that `sess.state.log` gains `{ t: 'pass' }` with no hand-off needed.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Add `autoRefute(sess: Session): Promise<boolean>` to `steps.ts`.
  - When it's the refute phase and the refuter is `sess.me`, it sends `{ t: 'refute', card }` for `pass` or `show`, and returns true.
  - For `choose`, it returns false.
- [ ] **Step 4: In `game.ts` `render()`**
  - Before the curtain block, call `autoRefute` after `await scenesDone()`. If it acted, show the toast (on non-shared devices) and return. The game moves on and re-renders.
  - The manual `refute()` modal now runs only for `choose`.
  - When `turnStep(...).autoEnd` holds, after `scenesDone()` and an 1100 ms pause (cancelled if state changed), send `{ t: 'end' }`.
- [ ] **Step 5:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: pass.
- [ ] **Step 6:** Commit: `src/ui/steps.ts src/ui/game.ts src/i18n.ts src/local.test.ts`, message "Answer suggestions and end turns automatically when there is no choice".

### Task 3: Stepper pickers and hold-to-accuse

**Files:**
- Create: `src/ui/pickers.ts`
- Modify: `src/ui/game.ts` (replace `picker`, `suggest` and `accuse`)
- Modify: `src/i18n.ts` (keys `solveCase`: 'حلّ اللغز…' / 'Solve the case…'; `holdToAccuse`: 'اضغط مطوّلًا للاتهام' / 'Hold to accuse'; `suggestIn`: 'من؟ وبماذا؟ في {r}' / 'Who, and with what? In the {r}'; `step`: '{n} من {m}' / '{n} of {m}'; `back`: 'رجوع' / 'Back')
- Modify: `src/style.css`
- Test: `src/ui/pickers.test.ts` (jsdom)

**Interfaces:**
- **Consumes:** `cardEl` and `modal` from existing modules.
- **Produces:**
  - `pickSuggestion(images, room: Room, circled: (c: Card) => boolean): Promise<{ suspect; weapon } | null>`
  - `pickAccusation(images, circled): Promise<Suggestion | null>`
  - `holdButton(label: string, ms: number, onDone: () => void): HTMLButtonElement`

- [ ] **Step 1: Write the failing tests** (Vitest, `// @vitest-environment jsdom`, fake timers):
  - `holdButton`: pointerdown, advance 1400 ms, pointerup → `onDone` not called.
  - `holdButton`: pointerdown, advance 1500 ms → called once.
  - Keyboard: Enter held (keydown with `repeat`) for 1500 ms → called once.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement**
  - **Stepper:** one category per screen, with a step count, Back and Cancel. Tapping a card advances. The last screen is a summary.
  - **Suggest:** gold heading `suggestIn`, two steps, and a primary Suggest button.
  - **Accuse:** a full-screen modal with class `solve`: dark-red background, the `accuseWarn` text, three steps, then a summary and `holdButton(t('holdToAccuse'), 1500, …)`.
  - The hold fill is a CSS `--p` progress driven by requestAnimationFrame. Releasing resets it.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: pass.
- [ ] **Step 5:** Commit: "Suggest and accuse as step-by-step pickers; accusing needs a hold".

### Task 4: Phone layout with tabs and the step card

**Files:**
- Modify: `src/ui/game.ts` (root structure, dock, drawer, `opts.extras`)
- Modify: `src/ui/net.ts` (`netExtras` moves into the ⋯ menu; remove the temporary `.diag` readout and `Mesh.diag`)
- Modify: `src/net/mesh.ts` and `src/net/ws.ts` (remove `diag`, `kinds`, `found` and `status`; keep `error` out too)
- Modify: `src/style.css`
- Modify: `src/i18n.ts` (keys `tabTurn`: 'الدور' / 'Turn'; `tabCards`: 'أوراقي' / 'My cards'; `tabNotes`: 'الدفتر' / 'Notebook'; `more`: 'المزيد' / 'More')

**Interfaces:**
- **Consumes:** `turnStep` (Task 1), the pickers (Task 3), `toast` (Task 2).
- **Produces:** `tab: 'turn' | 'cards' | 'notes'` state in `gameScreen`, and `setTab(t)`. Task 5 calls `setTab('turn')`.

- [ ] **Step 1: Layout (≤ 860 px)**
  - The `.play` grid is `topbar / panel / tabbar` at 100dvh, with `overflow: hidden`.
  - **Topbar:** small seats, the ⋯ button (opens a modal with `opts.extras()`), and audio.
  - **Panel:** the active tab only.
  - **Turn tab:** the stage (board, hidden on a controller unless moving, as now), the step card (title, hint, buttons from `turnStep`, Solve the case separated at the bottom), and the latest 2 events.
  - **Cards tab:** the hand, grid, large cards.
  - **Notebook tab:** `notesEl()` in a scroll container.
- [ ] **Step 2: Desktop (> 860 px):** keep the grid. The dock holds the step card plus the hand; the drawer holds the notebook, then the collapsed log, then ⋯.
- [ ] **Step 3:** Switch to Turn automatically when `s.turn` becomes `me`, or when the answer chooser opens.
- [ ] **Step 4: Verify.** Run a Playwright script (adapted from `scratchpad/snap.cjs`) that starts a TV game with 3 phones on `npm run build && node server/web.mjs`. Assert:
  - `document.documentElement.scrollHeight <= innerHeight + 1` on each phone, at 390×844 and 390×640;
  - the tab bar is visible;
  - only `.notes-pane` scrolls.
  Also screenshot each tab.
- [ ] **Step 5:** `npx vitest run` and `npx tsc --noEmit` pass. Commit: "Phone screen: tabs, step card, more menu; no page scrolling".

### Task 5: Staging

**Files:**
- Modify: `src/ui/game.ts` (`sceneStage`: new beats; `render`: wait before prompts; step-card transition)
- Modify: `src/i18n.ts` (key `turnOfName`: 'دور {p}' / "{p}'s turn")
- Modify: `src/style.css`

**Interfaces:**
- **Consumes:** `scenes.done()` (existing) and `setTab` (Task 4).

- [ ] **Step 1: New beats in `sceneStage.push`**
  - On an `end` event, or at game start after the intro: a `scene handoff toast` with a portrait and `turnOfName`, 1400 ms.
  - On a `roll` event: a `scene roll toast` with `pips(value)` tumbling, 1200 ms, only when the board is 2D or hidden. `BoardView` exposes `is3D(): boolean`.
- [ ] **Step 2: `render()`**
  - Seats and board update at once.
  - The step card, answer chooser, reveal and tab switch wait for `await scenesDone()`.
  - The step card is keyed by `phase + turn`. On a key change it plays an enter animation: fade, plus 12 px slide, over 220 ms.
- [ ] **Step 3:** The tab panel cross-fades over 150 ms, and all of this is off under reduced motion.
- [ ] **Step 4: Verify** by re-running the full game test `scratchpad/fullgame.cjs` (update its selectors for the new pickers and the hold button: dispatch pointerdown, wait 1600 ms, pointerup). Expected: a winner on all phones, `errors: []`.
- [ ] **Step 5:** Commit: "Stage turn changes and rolls; prompts wait for the scene".

### Task 6: TV side panel with fixed regions

**Files:**
- Modify: `src/ui/net.ts` (`displayScreen`)
- Modify: `src/style.css` (`.display-side`)

- [ ] **Step 1:** `.display-side` gets `overflow: hidden`, with a grid of logo / turn / seats / now (1fr, `min-height: 0`, overflow hidden) / footer.
  - **Now region:** the current suggestion's cards when there is one; otherwise the latest 2 events, the newest faded in.
  - Remove the `big-log` list. The audit and solution go into the now region only when `rs.phase === 'done'`.
- [ ] **Step 2: Verify** at 1366×768 with 6 players mid-suggestion (adapt `fullgame.cjs` to 5 phones): `side.scrollHeight <= side.clientHeight`.
- [ ] **Step 3:** Commit: "TV side panel: fixed regions, never scrolls".

### Task 7: Smooth 3D board

**Files:**
- Modify: `src/ui/board3d.ts` (`tick`, `moveTo`, `flyTo`, follow block)

- [ ] **Step 1: Camera.** Replace `lerp(…, Math.min(dt * 3, 1))` with `1 - Math.exp(-dt * 4)`.
  - A fly that starts while following blends from the current position (it already copies p0); clear `follow` only once the fly ends.
  - The follow target uses the piece position smoothed with the same damping, so the camera doesn't track per-square easing.
- [ ] **Step 2: Pieces.** Glide along the whole path at constant speed, measured by cumulative distance, with smoothstep easing over the total.
  - No `hop` lift except for the tunnel animation, which keeps its own.
  - Total duration: `clamp(0.35 s × squares, 0.6 s, 2.4 s)`.
- [ ] **Step 3: Frame pacing.** Remove the 50 ms `live` throttle: ambient animation runs every frame while the canvas is visible and motion isn't reduced. Keep skipping renders when nothing at all changes and motion is reduced.
- [ ] **Step 4: Verify.** Run `scratchpad/board3d.cjs` (3D screenshot) and confirm it still renders.
  - Measure frame intervals for 3 s during a move with `requestAnimationFrame` timestamps in Playwright.
  - Expected: no gap over 2× the median, apart from the first frame.
- [ ] **Step 5:** Commit: "3D board: damped camera, gliding pieces, steady frame rate".

### Task 8: Docs and design system

**Files:**
- Modify: `SPEC.md` (player screen, accusation, automatic answers, TV panel, staging)
- Modify: the design system artifact `8ba142ee-f603-44ae-b5fc-6493e5ed5605`. Add a TurnCard/StepCard component and the Solve-the-case picker, and update the README's player-screen layout. Use `publish_files` with patch; the local copy is under `scratchpad/ds/project/`.

- [ ] **Step 1:** Update `SPEC.md`. Commit "Spec: UX redesign".
- [ ] **Step 2:** Publish the design-system changes and record the new version id.
- [ ] **Step 3:** Push `main` and confirm the Railway deploy reports SUCCESS via `mcp__Railway__list-deployments`.
