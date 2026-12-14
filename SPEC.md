# Lughz (لغز) — Design Spec

An Arabic deduction board game in the Cluedo genre, with original art, board and UI. Web only (installable PWA). Arabic first (RTL), English optional.

## 1. Game content (proposals, not final)

Theme: classic murder mystery.

Each name appears in one language only: Arabic in the Arabic version, English in the English one, never both together. In English, suspects keep their Arabic names (transliterated); weapons and rooms are translated.

| Colour | Character | Meaning |
|---|---|---|
| Red | قرمز — Qurmuz | crimson |
| Purple | بنفسج — Banafsaj | violet |
| Green | زمرد — Zumurrud | emerald |
| Blue | فيروز — Fayruz | turquoise |
| Yellow | كهرمان — Kahraman | amber |
| White | لؤلؤ — Lulu | pearl |

Characters are dressed modestly. Men wear a thobe with a kufi or shemagh. Women wear a hijab and an abaya.

Weapons (6): خنجر khanjar (dagger), دلة dallah (brass coffee pot), شمعدان sham'adan (candlestick), حبل habl (rope), سيف sayf (sword), سم samm (poison).

Rooms (9): مجلس majlis, ديوان diwan, صحن courtyard, مطبخ kitchen, مكتبة library, بستان garden, قاعة الطعام dining hall, سطح rooftop, مخزن storeroom.

Rules follow the standard genre: move, suggest, refute, accuse. Turn order, movement and secret passages follow an original board layout.

The board is an 18×18 grid. Every room has at least two doors, and a roll of 12 reaches every room from every start square. Pieces never block: a walk passes through other pieces but cannot end on an occupied hall square. Any number of pieces can share a room.

## 2. Layouts (one codebase)

- **A. Every device is complete.** Each phone, tablet or PC shows the board and its owner's private hand.
- **B. Shared display.** A TV or big screen shows the board and public events. Each player device shows only that player's hand, notes and controls. The display holds no secrets. If the display drops, devices fall back to layout A until it returns.

## 3. Network

**Topology.** WebRTC data channels connect every device to every other device (a full mesh). One device is host. The host orders actions and checks the public rules. It holds no secrets, so any device can take over. Every device keeps the full public state, which carries a sequence number.

**Host takeover.** Players join in a fixed seat order. If the host is silent for about 3 seconds, the next device in seat order becomes host. Because the mesh already exists, takeover needs no new handshake and works offline.

**Online (over distance).** A tiny WebSocket service makes the first connection, and players join with a room code or QR. A TURN relay covers networks where devices can't connect directly. Both get deployed last.

**Serving.** `server/web.mjs` serves the built game and the signalling WebSocket at `/signal` on one port; the built client connects to `/signal` on the address it was loaded from (`npm run dev` uses `server/signal.mjs` on :8787). Railway runs it with `npm start`. **TURN.** Online players on different networks, or behind strict routers, are relayed through ExpressTURN (free plan). With `TURN_URLS` (comma-separated, e.g. `turn:relay1.expressturn.com:3478`), `TURN_USERNAME` and `TURN_CREDENTIAL` set on the host, `/ice` returns that login, and each device fetches it when it opens a room. Without them, only STUN is used. **Home hosting.** `npm run host` runs the same server on a computer for its own Wi-Fi, with no deployment: it builds the game, serves it on port 4173, and prints the address the TV and phones open. Everyone plays online mode through it, TV included. It is plain HTTP on the home network, so browsers won't install the app or keep it for offline play from that address.

**Offline (same room).**
- All devices must be on the same Wi-Fi network. A phone hotspot works with no internet.
- The PWA must have been opened online once so it is cached.
- **Pairing.** A new device pairs with any device that is already in the game:
  1. The new device scans a QR shown on the in-game device's screen (or the TV).
  2. The new device shows a reply QR to that device's camera.
  - The connection details are compressed so the QR codes stay small.
- After pairing, the existing mesh passes the connection setup along to the new device, so it connects to everyone without more scans.
- **TV offline.** The TV has no camera, so it is driven by a device that has one: a laptop over HDMI, or a tablet or laptop mirroring to the TV with AirPlay or casting. That device runs the display client. A smart-TV browser can join directly only in online mode.
- **Known limits.**
  - Guest Wi-Fi networks that isolate devices from each other will block play.
  - A player who rejoins pairs again by scanning with any connected device.

## 4. Fairness (no peeking)

No device ever holds another player's cards or the answer in plaintext.

- **Deck.** Each card is mapped to a point on the ristretto255 curve (`@noble/curves`). Each player locks cards by multiplying by a secret scalar. The locks can be removed in any order (commutative).
- **Shuffle.** Each player in turn locks every card and permutes the deck. The three categories (characters, weapons, rooms) are shuffled separately, and the top card of each goes to the answer envelope. The rest are merged and shuffled again with fresh keys, so a card's position doesn't reveal its category.
- **Deal.** To give a card to a player, every other player removes their locks and sends it to that player, who removes their own. Only the owner sees it.
- **Refute.** The refuter sends the card only to the suggester, encrypted. The public log records "X showed Y a card" with a hash commitment.
- **Accuse.** The other players remove their locks from the three envelope cards for the accuser only. A correct accusation reveals the envelope to everyone and they verify it. A wrong accusation eliminates the accuser and the cards stay hidden.
- **Dice.** The roller and the current host run a commit-reveal step. Neither can bias the roll.
- **Lying and tampering.** A false "I can't refute", or a corrupted shuffle, can't be prevented cheaply. At game end all keys are revealed, the log is replayed and checked, and any cheater is flagged.
- **Lost players.**
  - Each player's keys are saved on their device (IndexedDB), so they can rejoin.
  - At the deal, each key is also split among the other players with Shamir secret sharing. Rebuilding it needs a majority of them.
  - A player who leaves on purpose reveals their hand to everyone.
  - A player gone for more than 5 minutes can be voted out. A majority then rebuilds that player's key and reveals their hand.
  - Without this, a lost key would leave the envelope locked forever.
  - **Remaining risk:** a majority working together could peek. Players who collude can already tell each other their cards out loud, so this is accepted.

## 5. Stack

- TypeScript, Vite. The board is a 3D model house (three.js) with a 2D canvas board as fallback where WebGL is missing.
- Installable PWA: a web manifest with icons, and a service worker (`public/sw.js`).
- The rules module is pure and has no network code. Tests use Vitest.
- `@noble/curves` for curve maths. A small QR encode/decode library.
- Art from fal. One reference portrait fixes the style, and every other asset is generated from it. Each asset set needs user approval.

## 6. Asset loading

- **Tiers.** What the menu shows loads at once. While the menu is up, idle time fetches what the board needs (its code, models, surfaces, standees, sound effects, game music), two files at a time at low priority. When a game starts, only what that game needs follows: poses and voice lines for the suspects in play, in the chosen language, the scene art and the rest of the music (`src/preload.ts`). A page opened from a join link skips the board tier, since a phone in a TV game is only a controller; if it shows the board after all, the board fetches its own files.
- **Versioning.** Every art, model, surface and audio URL carries a short hash of the file's contents (`?v=…`, added at build by `vite.config.mjs`), so a changed file has a new address and players get it on their next load.
- **Service worker.** Pages are network first (the cached copy is the offline fallback). Hashed code and versioned files are cache first and kept for good; an older version of the same file is dropped when a new one is stored. Audio range requests are answered from the whole cached file.
- **Offline.** After one online visit with the menu open for a short while, a full game runs with no network.

## 7. Build order

1. Rules engine and tests.
2. Local single-device play (pass and play).
3. Mesh networking, host role, online pairing (dev signaling).
4. Host takeover.
5. Fair dealing, refutes, accusations, dice, end-game audit.
6. Offline QR pairing.
7. Layout B display client.
8. Art and Arabic/English UI.
9. Deploy the signaling service and TURN relay.
