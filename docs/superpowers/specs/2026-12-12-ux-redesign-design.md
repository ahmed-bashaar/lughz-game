# UX redesign — design

## Why
In a real game night:
- the TV panel scrolled;
- phones needed long scrolling;
- a player pressed Accuse thinking it was Suggest, and was eliminated;
- state changes snapped instead of being staged;
- players had to press buttons that carry no decision (e.g. "I have none");
- the 3D board looked jittery.

The game should read clearly to people who aren't gamers, one step at a time.

## Goals
- **Phone:** one screen that never scrolls as a page. Only the notebook scrolls, inside its own tab.
- **Accusation:** impossible to trigger by mistake, and visually unlike Suggest.
- **Turn flow:** one primary action per step, always in the same place.
- **No meaningless taps:** the game does what has only one possible answer.
- **Staged moments:** every public event plays as a timed beat. Prompts wait for the beat, and screens slide or fade between steps.
- **TV panel:** fixed regions that never scroll.
- **3D board:** smooth piece and camera motion at a steady frame rate.

## Non-goals and anti-goals
- **Non-goals:** no new art, no rule changes, no restyle. The parchment and brass look stays.
- **Anti-goal:** hiding information players need. Seats, the current step and your cards stay one tap away at most.
- **Anti-goal:** staging that slows play. Every beat stays tap-to-skip, and no beat is longer than the current scenes.

## Approaches considered
1. **Rework inside the current screens (picked).** Keep the game, net and session layers. Rebuild the player screen's layout, action logic and pickers, the TV side panel and the 3D loop. This is the smallest change that hits every goal, and the rules, crypto and networking stay untouched.
2. **New screen framework/router.** Cleaner in theory, but it rewrites working code and adds risk for no player-visible gain.
3. **CSS-only fixes.** Fixes the scrolling, but not the accusation trap, the meaningless taps or the staging.

## Design

### Player screen, phone (≤ 860 px)
- **Layout:** fixed at 100dvh. A slim top bar holds the seats, a ⋯ menu and audio. The middle holds the active tab, and a bottom tab bar has **Turn**, **Cards** and **Notebook**.
- **Turn tab:**
  - the board (unless the phone is a TV controller; then the board shows only while picking a square, as today);
  - a step card with the title, a one-line hint and the step's actions;
  - the latest 1–2 events, as a quiet line.
- **Cards tab:** the hand, large.
- **Notebook tab:** the notebook; only this scrolls.
- **⋯ menu (modal):** the player list, the audit and Leave game, everything now in `netExtras`. The log is dropped from the phone; the TV shows events, and the latest-events line covers phones without a TV.
- **Automatic switching:** the screen switches to Turn when it becomes your turn, or when you must choose a card to show.

### Player screen, desktop (> 860 px)
Same grid as today: hud, stage and dock, plus a drawer with the notebook. The drawer keeps the log collapsed, plus the ⋯ items. It gets the same step card and the same accusation flow.

### Turn steps (one primary action)
| Phase | Primary | Secondary |
|---|---|---|
| start | Roll | Trapdoor (if available), Suggest here (if summoned) |
| move | — (die shown, "Pick a square") | — |
| act, room you may suggest in | Suggest | End turn |
| act, anywhere else | auto end turn after a short beat | — |
| post | End turn | — |

- **"Solve the case…"** is never in that row. It's a quiet, separate button at the bottom of the Turn tab, shown on your turn in start, act and post.
- **Auto end:** the "anywhere else" auto end is my call. Its only cost is that an accusation must then wait for your next turn's start, which the "Solve the case" button allows.

### Suggest and accuse pickers
- **Both are steppers:** one category per screen, then a summary. Circled notebook cards stay ringed.
- **Suggest:** gold. Steps are suspect, then weapon, with the room fixed. A tap confirms.
- **Solve the case:** full-screen and red. Steps are suspect, weapon and room, then a summary of the three cards with "If you're wrong, you're out". It confirms only by **holding** the button for 1.5 s, and Cancel is always visible.

### Automatic answers
- **When someone must answer a suggestion:**
  - no matching cards: pass automatically after a short beat, and that phone shows "You have none of these";
  - exactly one: show it automatically, and that phone shows "You showed {card}";
  - two or more: choose, as today.
- **Shared device (one-device mode):** the automatic answers happen without the "pass the device" curtain, since nothing private needs a person.

### Staging
- **New beats:**
  - turn handoff: a nameplate with the player's portrait, about 1.4 s, on every turn change;
  - roll: a die toss toast, about 1.2 s; the 3D board keeps its own die.
- **Existing beats:** suggestion, answers, accusation and verdict stay.
- **Prompts wait:** the player screen waits for the queued beats to finish before showing new prompts (step card, answer chooser, reveal). Seats and the board update live.
- **Transitions:** the step card and tabs fade and slide on change. Reduced-motion turns these off.

### TV side panel
Fixed regions, with no scrolling:
- logo;
- turn card (portrait, name, die);
- seats;
- a "now" region: the current suggestion's cards, or the latest 1–2 events fading in;
- footer with the room code and New game.

The 10-line log is removed, and the audit and solution show only at the end.

### 3D board
- **Pieces:** glide along their path at a steady speed, eased at the start and end. No per-square hops.
- **Camera:** follow and fly use frame-rate-independent damping, and a new fly starts from wherever the camera is. No snapping between modes.
- **Frame rate:** render every animation frame while the board is visible. This replaces the 20 fps idle stepping, which read as jitter.

### Cleanup
Remove the temporary connection readout.

## Left to the builder
- exact sizes and timings within the limits above;
- icons for the tabs (text plus a simple glyph);
- how the step card animates.
