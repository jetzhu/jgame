# Rift Command: touch controls (phones, tablets, hybrid devices)

This document says how Rift Command is played with fingers and a pen on phones and tablets, and on devices that
mix touch with a keyboard, trackpad or mouse. It extends requirement U4 (docs/REQUIREMENTS.md) and fits
docs/CAMPAIGN.md section 7.2 (tutorial presentation) and section 8 (interface). It is written to be implemented in this
codebase: every rule names the file and function it changes. The design is original. It borrows common patterns of
touch strategy games (hold to box select, a fixed command panel, a draggable placement ghost with a confirm button)
but no game's art or layout.

Revision 2 folds in a player review and an engineering review. The main changes from revision 1: a tap on an own
structure now selects it (3.1); a hold only opens an info card on an exact hit and turns into a box when the finger
moves (2.3); slow taps still count; the minimap never orders by hold; taps that close an overlay do nothing else;
one message lane on phones (5.1); a short "next action" tutorial line on touch (7.3); new layouts apply only with the
touch UI, so the desktop cannot change (1.2). Rejected review points are listed with reasons in Appendix A.

Status today, measured on emulated devices in headless Chrome (iPad 1180x820 and 820x1180, phone 844x390 and 390x844):

- **Works:** one-finger pan, pinch zoom, tap to select, double tap to select all of a type, tap to give the smart
  order, the Select (box) toggle, group chips, and the minimap including targeting.
- **Broken or missing:**
  - Building placement has no preview on touch. The player taps blind and gets "Cannot build there".
  - Nothing deselects, and nothing cancels an armed Attack or Move.
  - Costs are only shown in a tooltip that listens for mouse moves.
  - There are no touch buttons for idle worker, last alert or whole army.
  - Online chat opens only with the Enter key.
  - Command buttons are 36x39 px on phones and on iPad portrait.
  - The phone landscape HUD takes 38% of the height.
  - There are no safe-area insets, `100vh` is used, and HUD panels allow page zoom on iOS.
  - The tutorial panel covers the group chips (iPad) or the Engineer to tap (phone landscape).
  - Tutorial step 10 (send Engineers into the pump) cannot be done by touch: the tap selects the pump.
  - Several tips and tutorial texts are written for the mouse.

---

## 1. Goals and device classes

### 1.1 Goals

1. **Every action has a touch way.** No action needs a keyboard, a right button or hover.
2. **No accidental orders.** A pan never places a building or gives an order. Inspecting an enemy does not attack
   it, resting a finger on the minimap does not send the army, a tap that closes a card does nothing else, and an
   armed mode can always be cancelled with one tap.
3. **A tap is predictable.** Before tapping, the player can read what a tap on the map will do with the current
   selection (4.4), and a tap on an own building always selects it (3.1).
4. **Both input styles always work.** A tablet with a keyboard and trackpad, or a laptop with a touch screen, can
   use fingers and the mouse in the same battle. Input is decided **per event**. No device switch exists.
5. **The map stays visible.** On a phone in landscape the clear playfield is at least 55% of the screen, and on a
   tablet at least 70%. Panels sit at the edges, inside the safe areas.
6. **Targets are at least 44x44 CSS px** on touch (40x44 on phones narrower than 380 px, 5.5). That covers command
   buttons, chips, top bar buttons, tutorial buttons and menu controls.
7. **The desktop is unchanged.** Mouse and keyboard play keeps today's behaviour and layout, apart from the new
   cost labels on command buttons (4.2). Every new layout rule is scoped under `html.touchui` (1.2).

### 1.2 Device classes

There are two separate questions, and the game answers them separately:

- **Layout** depends on the size of the window (the CSS viewport, which equals the window in Stage Manager and Split
  View) **and** on whether the touch UI is on (1.3).
- **Input style** depends on the device and on the last event.

| Class | Typical size (CSS px) | Layout | Input |
|---|---|---|---|
| Phone, landscape | 844x390 (Safari leaves ~340 high with toolbars); 667x375 (~320) | `phoneL` (5.4) | touch |
| Phone, portrait | 390x844 (~660 visible in Safari); 375x667 (~548 visible) | `phoneP` (5.5) | touch |
| Tablet, portrait | 820x1180, 744x1133 (iPad mini) | `compact` (5.3) | touch, maybe pen |
| Tablet, landscape | 1180x820, 1366x1024 | `desk` (5.2) | touch, maybe pen |
| Hybrid tablet (Magic Keyboard, trackpad, mouse, Pencil) | any; Stage Manager windows can be any size and change while playing | by size | per event: `mouse`, `touch`, `pen` |
| Touch laptop / 2-in-1 | 1280x800 and up | `desk` | mouse and touch, per event |
| Desktop (no touch screen) | any | today's CSS, unchanged | mouse |

**Layout classes** are CSS media queries on the viewport, applied only under `html.touchui`. There is no
user-agent check.

| Layout | Selector | Notes |
|---|---|---|
| `phoneL` | `html.touchui` + `(max-height: 500px) and (min-aspect-ratio: 6/5)` | short landscape |
| `phoneP` | `html.touchui` + `(max-width: 600px) and (max-aspect-ratio: 5/6)` | narrow portrait |
| `compact` | `html.touchui`, not `phoneL` or `phoneP`, and `(max-width: 1023px)` or `(max-height: 619px)` | tablet portrait, small windows |
| `desk` | everything else under `html.touchui` | today's desktop layout plus the touch additions of 5.2 |

- **Without `touchui`** (a mouse-only desktop), today's 900, 600 and 480 px rules in `style.css` stay exactly as
  they are. A 1280x720 laptop with devtools docked, or a short desktop window, therefore keeps today's mouse layout.
- **With `touchui`** the four classes replace those breakpoints. A narrow Stage Manager window on an iPad gets the
  phone layout, and a large iPad window gets `desk`.
- A JS mirror, `layoutClass()` in `input-mode.js`, evaluates the same queries with `matchMedia` for code that needs
  the class (initial zoom 5.6, the message lane 5.1, e2e checks). It returns `'mouse'` when `touchUI` is off.

### 1.3 Detecting the input style

There is one new module, `src/client/input-mode.js`. Every place that today calls `matchMedia('(pointer: coarse)')`
asks this module instead:

- `main.js` (box button)
- `play.js` (story timing, Radio)
- `tutorial-ui.js`
- `campaign.js` (tips)
- `starmap.js`

```js
// input-mode.js
export const input = {
  last: 'mouse' | 'touch' | 'pen',  // pointerType of the last pointerdown (and of mouse moves, see below)
  touchUI: boolean,                  // touch-sized HUD: any coarse pointer exists, or the last input was touch/pen
  keyboard: boolean,                 // a key was pressed in this page session (shows the hotkey labels)
  on(fn), off(fn),                   // change listeners: fn(input) after last/touchUI/keyboard change
};
export function initInputMode(win = window)  // installs the listeners once; returns input
export function layoutClass(win = window)    // 'phoneL' | 'phoneP' | 'compact' | 'desk' | 'mouse' (1.2)
```

- **`last`** is set from `pointerdown` (capture phase, on `window`) with `e.pointerType`. A `pointermove` with
  `pointerType === 'mouse'` and a movement of more than 4 px also sets `mouse`. With Pointer Events, compatibility
  mouse events after a tap do not produce `pointerType 'mouse'`, so no hysteresis is needed for them. Old iOS
  Safari `click` events are not PointerEvents, so nothing in this design reads `pointerType` from a `click`.
- **`touchUI`** is `matchMedia('(any-pointer: coarse)').matches || last !== 'mouse'`. It is re-checked when that
  media query changes, for example when a keyboard and trackpad are attached. It sets `class="touchui"` on `<html>`.
  `data-input="mouse|touch|pen"` on `<html>` follows `last`.
- **`keyboard`** turns true on the first `keydown` that is not inside a text field, and sets `class="kbd"` on
  `<html>`. Hotkey labels show when `!touchUI || keyboard`. They are hidden **with CSS only**
  (`html.touchui:not(.kbd) .cmd kbd { display: none }`), never removed from the DOM, because `tutorial-ui.js` finds
  highlighted card buttons by their `<kbd>` text.
- **What follows what:**

  | Follows | What |
  |---|---|
  | `touchUI`: sizes and layout | 44 px targets, the action rail (5.1), the info strip, hidden hotkey labels, the Radio touch card, the message lane |
  | `last`: words and behaviour | tutorial control lines, tip variants, the pause-menu help, edge scrolling (only while `last === 'mouse'`, which replaces the `(pointer: fine)` check in `play.js` `frame()`) |

  Both are read when they are used, so a player who puts down the Pencil and picks up the trackpad gets mouse
  wording at the next step.
- **Pen** counts as touch for the UI, but it has a smaller slop and hit slop (2.4). A pen barrel button that reports
  `button === 2` acts as a right click.
- **Why not media queries alone:** `pointer` and `hover` describe only the primary input, and iPadOS reported them
  wrongly for years (WebKit bugs 209292 and 210024). A per-event `pointerType` is always right about what the player
  just used.

---

## 2. Battle gesture map

### 2.1 Thresholds (constants in `src/client/gestures.js`)

| Name | Value | Meaning |
|---|---|---|
| `SLOP.touch` | 10 px | movement before a touch becomes a pan (today 12) |
| `SLOP.pen` | 6 px | the same for a pen |
| `SLOP.ghost` | 4 px | movement before a touch that started on the placement ghost drags it |
| `HOLD_MS` | 450 ms | still for this long: a hold (box on ground, info card or box on own things, 2.3). Close to the platform long press (~500 ms), and long enough that a resting finger before a drag still pans. |
| `INSPECT_MS` | 350 ms | still for this long on an exact hit on an enemy or allied unit or structure: scrubbing inspect |
| `HOLD_FEEDBACK_MS` | 150 ms | a ring under the finger starts filling at this point, so the hold is visible before it fires |
| `DOUBLE_MS`, `DOUBLE_PX` | 300 ms, 30 px | second tap within this time and distance: double tap |
| `TWO_TAP_MS` | 250 ms | two fingers down and up within this time, each moving less than the slop: two-finger tap |
| `PAIR_MS` | 350 ms | second tap on the same rail button or chip within this time: the "twice" action (centre) |
| `CHIP_HOLD_MS` | 550 ms | hold on a filled group chip replaces it (already in `hud.js`) |
| `QUEUE_IDLE_MS` | 10 000 ms | Queue switches itself off after this long without a map, card or chip input (3.3) |
| `EDGE_PX`, `EDGE_SPEED` | 32 px, 600/zoom tiles/s | while dragging a box or the ghost, a finger this close to the clear map edge scrolls the camera |
| `HIT.touch` | radius × 1.6, at least 22 px | unit hit radius on touch (2.4) |
| `HIT.pen` | radius × 1.2, at least 10 px | unit hit radius with a pen |
| `HIT.pad` | 6 px | extra margin around structures on touch and pen |

### 2.2 Action table

"Tap" means down and up inside the slop, without a hold having turned into a box or a card (a slow tap still counts,
2.3.1). "Hold" means still for `HOLD_MS`.

**Camera and view**

| Action | Mouse and keyboard (today, kept) | Touch |
|---|---|---|
| Pan | arrow keys, screen edge, middle drag | one-finger drag on the map (past the slop). Two-finger drag also pans, together with the pinch. |
| Zoom | wheel, + / - | pinch, anchored at the midpoint of the two fingers. A trackpad pinch arrives as `wheel` with `ctrlKey` (now scaled by `deltaY`, 6.2) and in Safari as `gesturechange` (used only when no finger is down, 6.2). |

**Selection**

| Action | Mouse and keyboard (today, kept) | Touch |
|---|---|---|
| Select one | left click | tap the unit or structure. A tap on an own structure always selects it, apart from the two worker cases in 3.1. |
| Select many | left drag a box; Shift adds | **hold the ground (or an own unit) until the ring fills, then drag a box**. Or tap **Select** on the rail, then drag (today's toggle, kept, and taught first). With **Queue** on, the box adds to the selection. |
| Select all of a type on screen | double click, Ctrl+click | double tap a unit |
| Narrow to a type | Ctrl+click a selection icon | tap a type chip in the info strip (phones); hold a unit icon in the selection panel and pick **Only this type** (tablets, 4.4) |
| Remove a type | Shift+click a selection icon | hold a type chip (phones); hold a unit icon and pick **Remove type** (tablets) |
| Select the whole army (new) | **F2** (new key) | **Army** on the rail: every own non-worker unit on the map, except units on Patrol or Guard and units of a base on Autonomy ("Army: 24 units (6 on patrol or guard, 8 at bases not selected)", A1, A2). Idle and its count leave a base's workers out, and a box that also holds other units drops them (A2). A second tap within `PAIR_MS` centres the camera on it. |
| Next idle worker | F1 | **Idle** on the rail. A badge shows the count. Each tap selects and centres the next one. |
| Deselect | click empty ground | **Clear** on the rail, or a two-finger tap. A tap on empty ground with units selected is a move order, as U4 requires (3.1). |

**Orders**

| Action | Mouse and keyboard (today, kept) | Touch |
|---|---|---|
| Smart order (move, attack, gather, crew, help build) | right click | tap ground or a target **while own units are selected**. The tap intent table (3.1) says when a tap selects instead. The standing tap hint (4.4) says what a tap will do. |
| Return cargo, Repair | C, R (or right click) | the card buttons (Repair, then tap the target), or the buttons on the hold card of that structure (4.3). A plain tap on an own building never repairs or returns. |
| Move (ignore enemies) | M, then click | tap **Move** on the card, then tap the map or the minimap |
| Attack-move | A, then click | tap **Attack**, then tap the map or the minimap. A tap on Attack again disarms it, and so do ✕ on the mode bar, **Cancel** on the rail and a two-finger tap (3.3). |
| Queue orders | hold Shift | **Queue** toggle on the rail. While it is on, every order, placement and box behaves as with Shift held, and a train tap queues 5. The mode bar says so (3.3). |
| Stop, Hold position, Gather | S, H, G | the card buttons |
| Patrol (`AUTOMATION.md` 6, built in phase A1) | **P** or the Patrol button (unit card slot 8), then click the ground or the minimap; with Shift held every click adds a point (up to 8) and releasing Shift ends the route; Esc or a right click leaves the mode | tap **Patrol**, then tap the map or the minimap. With **Queue** on the mode stays armed and every further tap adds a numbered point (always ground); Queue off, ✕, Cancel or a two-finger tap ends it |
| Guard (A1) | **P**, then click an own or allied unit or structure as the first point, without Shift (the cursor shows a shield there) | tap **Patrol** with Queue off, then tap a friendly. The message after the tap reads "Guard Walker" for a friendly and "Patrol to here" for ground |
| Base Autonomy (`AUTOMATION.md` 5.6, 6, phases A2, A3, A4) | select a main building, **U** (Autonomy, card slot 11), then **U** Upkeep, **D** Defend, **F F** Full, **O** Off, **G** Add funds, **T** Take spare workers, **E** Surplus, **Esc** back | tap the building, **Autonomy** on its card or on its hold card (4.3), then **Upkeep**, **Defend**, **Full** (two taps), **Off**, **Add funds**, **Take spare workers** or **Surplus** (44 px card buttons, 8 on the sub-card, under the limit of 9); ↩ or Clear goes back. Full (A4, slot 3) takes two presses on every input like Salvage: the first arms it and shows "This base will build, research and fight with its own funds" (on a phone on the strip), the second sends it; on the level in force it is one press. Surplus (slot 7) shows the state the next press sets (Reinforce, Attack waves, Keep: an arrow to a flag, a red double chevron at a tower, a ring round the base), with a small green mark in its corner for the state in force (▣, ➜ or ⚔; A4 review), and is locked with "Surplus is for bases on Full" until one is; leaving Full (Off, Upkeep or Defend) also takes two presses while the base has an army, since it hands that army to you (A4 review); the lines then add "Army 18/40 supply · Surplus: Keep". Both checked in the phone (landscape, upright) and iPad e2e steps. Defend (A3) is one tap like Upkeep; it shows locked with its reason only when the lobby setting forbids it or 3 bases already use it, and its icon adds a small shield to the cog. At Defend, Add funds reads "+100 ore / +50 flux" and the lines add "Garrison 8/12 supply". Lowering Defend to Upkeep is a tap on Upkeep, and Off a tap on Off (either way the garrison becomes yours, idle; Defend again adopts it back with the producer and towers). Defend's activation line puts the cost first ("West base, Defend (about 2,150 ore): 17 Engineers, ...") so the phone's two-line strip never cuts it off (A3 review). Checked in the phone (landscape, upright) and iPad e2e steps. The level in force glows. On phones the panel is hidden, so the base's lines are on the hold card; on a tablet (compact) the panel keeps a governed hub's queue in view (Armor beside the bars, no description; checked in the iPad e2e step). Take spare workers shows two workers in hard hats under an arrow (A2 review) |
| Automation settings (A2) | Menu (F10), **Automation**: Back to work, Idle Engineers repair | ☰, **Automation**: the same two toggles as 44 px buttons |
| Rally point | right click with a structure selected | tap the ground, ore or a vent with only production structures selected. A rally marker flashes. |
| Inspect an enemy or ally | click it (selects it) | **hold it** (350 ms): the info card follows the finger (4.3). No selection change, no order. |
| Inspect an own thing or a resource | click it | **hold it and lift without moving**: the hold card, with info and action buttons (4.3). Moving after the ring fills draws a box instead. |
| See one thing's weapon range (new) | hover it (own, allied or enemy; an enemy structure remembered in the fog too) | hold a visible one: the info or hold card shows its range ring while it is open (a structure only remembered in the fog opens no card; use the **Rings** toggle) |
| See every known tower's range (new) | hold **Alt** | **Rings** toggle on the rail (on until tapped again; dimmed when the menu's Range rings setting is not All) |

**Building**

| Action | Mouse and keyboard (today, kept) | Touch |
|---|---|---|
| Build | B, then the structure key, then click (a ghost follows the pointer) | tap **Build**, then the structure: the ghost appears at a suggested spot. Drag the ghost, or tap the ground to move it there, then tap **✓**. **✕** cancels (2.5). |
| Cancel construction or production | Esc or the card | the card button, which on touch needs a second tap (3.4) |
| Salvage a finished structure (new: Dismantle, Reabsorb, Recall; DESIGN 2.2.1) | X X, or two clicks on ♻ (slot 13); once more stops it | ♻ on the card tapped twice, or the structure's hold card button tapped twice (the first tap turns it red, "Tap again", and the card says what you get and lose); one tap stops it |
| Rift Pulse from a finished main base (new; DESIGN 2.2.2) | P P, or two clicks on the pulse button (slot 12) | the pulse button on the card tapped twice (the first tap turns it red, "Tap again", and says "Tap again to pulse for 5000 ore") |
| Build on a spot that walls the base in (new) | the ghost turns orange ("This blocks your base exit"); click the same spot again | the ghost turns orange; tap ✓ again |

**Control groups**

| Action | Mouse and keyboard (today, kept) | Touch |
|---|---|---|
| Save a group | Ctrl+1..9 or 0 (Cmd on a Mac) | tap an empty chip: ten chips 1 to 9 and 0, in keyboard order (5.2 to 5.5 place them) |
| Recall a group | 1..9, 0 | tap a filled chip |
| Jump to a group | 1..9, 0 twice | tap the filled chip twice within `PAIR_MS` |
| Add to a group (new on touch) | Shift+number | with **Queue** on, tap a filled chip: the selection is added to the group ("Group n: +3") |
| Replace a group | Ctrl+number | hold a filled chip for 550 ms. The chip shows a filling ring, then says "Group n replaced". |

The groups are the ten digit keys, 1 to 9 and 0 (Shift+digit is read from the physical key, `e.code`, on layouts
where it types a symbol). The keys - and = (with _ and +) next to them stay the zoom keys, so they are not groups.
Chips per layout: one row of ten on a desktop (44x30) and on `desk` from 1140 px (44x44); two rows of five on `desk`
below 1140 px (iPad portrait), `compact` (four columns below 768 px, so the chips never reach under the rail) and
`phoneP` (5x2 where the row of four was; the strip, sheet, rail and chat above the dock move up one row, 48 px);
`phoneL` keeps 1 to 4 as its 2x2 grid and adds a **⋯ 5–0** chip above chip 1. It opens a strip of 5 to 9 and 0 to
the right of chips 3 and 4, level with them, so it stays below the message lane and above the info strip (under
360 px high: two rows of three, 56 px lower, where it covers the docked tutorial line while open). Open, it is drawn
above the lane (z 10). The strip is an overlay like the rail's ⋯ popover (2.3.4): a tap or hold on one of its chips acts and closes it; a touch
anywhere else (the map, chips 1 to 4) only closes it; Clear, the ⓘ sheet, the rail's ⋯ and a rotation close it too.
The first three filled groups among 5 to 0 (one on a screen under 380 px high, where a second row would reach the
top bar) also show beside and above the ⋯ chip, so they are one tap away; ⋯ lights up while a filled group is only
in its strip (`groupchips.js` `chipPlan`).

Where the chips take two rows (or three), what sat above the single row moves up with them, so a tip, a radio line,
the chat or the tutorial panel never covers a chip: on a desktop window under 990 px the comms stack and the chat sit
at 244 px (194 px at 900 px and under, the chat 216 px at 600 px and under) and the tutorial's alt place 4 px
higher; on `desk` under 1140 px both at 258 px; on `compact` at 248 px (296 px under 768 px, three rows).

**Jumps, minimap, chat and game**

| Action | Mouse and keyboard (today, kept) | Touch |
|---|---|---|
| Jump to the last alert | Space | **Alert (!)** on the rail. Alerts in the message lane that carry a location are also tappable. |
| Jump to base (new) | **Backspace** (new key) | **Alert (!)** when no alert is recent (15 s): it centres on the main building, and repeated taps cycle through main buildings |
| Minimap jump | click or drag | tap or drag the minimap. This never gives an order. |
| Minimap order | right click; with Move or Attack armed, left click | **only** with Move or Attack armed: tap the minimap. There is no hold-to-order (Appendix A, item 1). |
| Chat (online) | Enter | **chat button** in the top bar, online sessions only (5.1) |
| Pause, speed, menu | Esc, F10, the Menu button | **☰** in the top bar (44x44). The menu pauses local games, and its speed buttons are 44 px tall. |
| Range and sight ring settings (new) | the menu: Range rings All / Selection / Off, Sight rings On / Off | the same rows in the menu (44 px buttons) |
| Comms log | L, the Log button | **✉** in the top bar |
| Objective | always shown | `desk`/`compact`: as today. Phones: tap the clock (5.1). |
| Full screen (new) | the pause menu | the pause menu, where the browser supports it (6.7) |

### 2.3 Gesture conflicts, resolved

One finger on the map can mean pan, select, order, box or inspect. Before the gesture starts, `play.js` decides what
a hold would mean (`holdAs`) from **exact hits only** (the drawn shape, no slop) and the UI state. The gesture
machine then decides from the first `HOLD_MS` and the first slop distance.

**`holdAs` for a touch or pen down on the canvas** (`GameUI.holdAsAt(sx, sy)`, first match wins):

| Condition | `on` | `holdAs` |
|---|---|---|
| Touch placement active and the point is on the ghost (footprint + 16 px) | `ghost` | `none` |
| Touch placement active, elsewhere | `map` | `none` (a box would change the builders) |
| Move, Attack, Gather or Repair armed | `map` | `none` |
| Exact hit on an enemy or allied unit or structure | `map` | `inspect` |
| Exact hit on an own unit, own structure or resource; hold-to-box allowed | `map` | `hold` |
| Exact hit on an own unit, own structure or resource; hold-to-box off | `map` | `card` |
| Anything else (ground, or only slop hits); hold-to-box allowed | `map` | `box` |
| Anything else; hold-to-box off | `map` | `none` |

"Hold-to-box allowed" is `GameUI.touchOpts.holdBox`, true except in tutorial steps 0 to 3, which teach panning
and tapping before boxes (7.3). The Select toggle (`boxNow`) starts a box on down whatever `holdAs` says, except
during a placement or an armed mode, where the toggle is ignored.

```
pointerdown (touch or pen) on the canvas
  ├─ another finger is already down ............................ PINCH (2.3.2)
  ├─ boxNow (Select toggle) .................................... BOX starts at once at the down point
  └─ otherwise ................................................. PENDING with holdAs and on (table above)
PENDING
  ├─ moved > slop before the hold fires ...... on 'ghost': GHOST drag; otherwise PAN (no tap afterwards)
  ├─ INSPECT_MS reached, holdAs 'inspect' .... INSPECT; the info card opens (4.3)
  ├─ HOLD_MS reached, holdAs 'box' ........... BOX at the down point (ring label "Box")
  ├─ HOLD_MS reached, holdAs 'hold' .......... HELD (ring full, label "Info", turning to "Box" once the finger moves)
  ├─ HOLD_MS reached, holdAs 'card' .......... CARD fires at once; the rest of the gesture is ignored until up
  ├─ holdAs 'none' ........................... no hold ever fires; stays PENDING until up or a move past the slop
  ├─ up inside the slop ...................... TAP (n = 2 if within DOUBLE_MS / DOUBLE_PX of the last tap)
  └─ a second finger arrives ................. PINCH; the pending tap, hold and box are dropped
HELD      move past the slop: BOX from the down point (the card never opens). Up inside the slop: CARD at the down
          point (the hold card, 4.3). A second finger: PINCH.
BOX       move: resize (edge scroll near the clear map edge). Up: if the finger never left the slop since the box
          started, this was a slow tap: emit TAP (n = 1), not boxEnd. Otherwise boxEnd. A second finger: box
          dropped, PINCH.
PAN       move: pan; up: end. Never a tap.
INSPECT   move: the card follows the entity under the finger (scrubbing); up: the card stays 1.5 s, then hides
GHOST     move: the ghost follows (tile snap, free-vent snap); up: the ghost stays; never builds
PINCH     two fingers: zoom and pan around the midpoint. When one finger lifts, the other rebases into PAN (never
          a tap or a box). A third finger is ignored.
any       pointercancel, touchcancel, lostpointercapture, window blur, visibilitychange to hidden: reset
          everything, no tap, no box select, no order. The camera keeps its place.
```

#### 2.3.1 One-finger pan against box select against order

- **A pan wins whenever the finger moves first.** Movement past the slop before the hold fires is always a pan, so
  the habit of "drag to look around" (tutorial step 1) never selects or orders. `HOLD_MS` is 450 ms so that a
  beginner who rests the finger for a moment before dragging still pans.
- **A box needs the finger to be still first.** A finger held still for 450 ms on ground, or on an own unit, starts
  a box. The ring under the finger fills from 150 ms and shows its label ("Box" or "Info"), so the player sees what
  the hold will do before it fires. The Select toggle stays as the visible path (CAMPAIGN 7.4 step 4 teaches it).
  It skips the wait: the box starts on touch down.
- **Boxing at the ore line works.** Only an exact hit on an own unit, own structure or resource makes the hold a
  `hold` (box or card), and that still turns into a box as soon as the finger moves. Slop hits and structure
  padding never block a box.
- **A slow tap is still a tap.** A box that ends inside the slop emits `tap`, so a careful player who rests the
  finger on the ground with units selected still gives the move order (U4: "tap ground = move"). With an armed mode
  or a placement, no hold fires at all, so a resting finger gives one tap on release.
- **A box that catches nothing useful changes nothing.** On touch, when own units are selected, a box that contains
  no own unit leaves the selection unchanged (no structures-only replacement). With nothing selected, a box that
  catches only structures selects one type, as today. An empty box never deselects (true today, `boxSelect` returns
  early).

#### 2.3.2 Two fingers

- **Pinch** zooms around the midpoint and pans with it. Today's `onTouch` already anchors the world point under the
  midpoint. Keep that.
- **Two-finger tap** means **Clear** (3.3). It is the accelerator for the Clear rail button, and it is never the
  only way.
- After a pinch, the finger that stays down pans until it lifts. This removes today's dead state, where the leftover
  finger did nothing.

#### 2.3.3 Gestures on HUD elements

- A touch that starts on any HUD element never reaches the map. This is already true through pointer-events and
  element targets, and it stays true when the finger slides onto the map.
- A touch that starts on the map and slides over the HUD keeps its gesture. Use `setPointerCapture` on the canvas.

#### 2.3.4 Taps that close an overlay do nothing else

The info card, the hold card, a card tooltip, the ⓘ sheet, the ⋯ popover, the selection-icon menu and the touch
story card are **overlays**. While any overlay is open, the next touch `pointerdown` anywhere outside it closes it
and is **consumed**: no tap, no order, no rally, no box, no pan start (`GameUI.overlayOpen()` checked first in
`onPointer`; HUD buttons check it in the delegated listener). A tap inside the overlay acts on the overlay. The
mouse is unaffected: mouse clicks never open these overlays.

### 2.4 Hit slop and picking

Today `pick(sx, sy)` uses the drawn radius plus a quarter tile. At zoom 14 a worker is about 8 px wide, and the audit
found that a 14–18 px offset already misses it. New rule, as a pure function `rankPick(cands, ctx)` in
`src/client/picking.js`, so it can be tested in Node:

1. **Candidates.**
   - A unit is a candidate when its screen distance from the touch point is at most
     `max(rDrawn × 1.6, 22 px)` (pen: `max(rDrawn × 1.2, 10 px)`, mouse: today's radius).
   - A structure or resource is a candidate when the point is inside its footprint grown by `HIT.pad`.
   - Each candidate records `exact`: the point lies inside the drawn shape (unit radius, unpadded footprint).
2. **Exact hits win.** A candidate whose drawn shape contains the point beats every candidate that only matches
   through the slop. Among exact hits the order stays as today: units, then structures, then resources.
3. **Slop widens order targets only, while own units are selected.** With own units selected, a slop-only candidate
   whose `tapIntent` (3.1) would be `select` is dropped. A select then needs an exact hit, so a tap just beside the
   army moves it instead of picking one soldier. Slop still widens enemies the selection can hit, ore, vents, a
   crewable extractor and a site to help build.
4. **Slop-only hits are ranked by context, then by distance divided by radius:**
   - Selecting (no own units selected): own units, own structures, allied, enemy units, enemy structures, resources.
   - Ordering (own units selected): enemy units the selection can hit, enemy structures, the order target of 3.1,
     everything else.
5. **Fog.** Only entities that `isVisibleEnt` accepts are candidates, exactly as today.
6. **Show the pick.** On touch, every tap that selects flashes the picked entity's outline for 300 ms, so a wrong
   pick among crowded units at low zoom is visible at once (a second tap fixes it).

`GameUI.pick(sx, sy, kind)` gathers the candidates, with `kind` taken from the event's `pointerType`, and calls
`rankPick`. `holdAsAt` uses only `exact` candidates. The mouse path keeps today's radius, so desktop picking does
not change.

### 2.5 Building placement on touch

Today the ghost is drawn only while `mouse.in`, and `modeClick` builds on the first tap. That cannot work on touch.
New flow, used whenever the Build card button or a structure button was pressed by a touch or pen pointer. The card
knows this from `Hud.lastPressType`, recorded by its delegated `pointerdown` (4.2). A hotkey press (B, then H) uses
`input.last`, so on an iPad with a keyboard but a finger last on the screen, the touch flow (which needs no hover)
is used.

1. **The ghost appears at once** at a suggested spot, the first of:
   - `opts.placeHint(type)`, a new optional `GameUI` hook. The tutorial fills it from `spot(game, type)` (the marked
     ring of steps 7 and 9) and from `freeVent()` for the Flux Pump (step 8), so the ghost lands on the mark.
   - The last valid spot for this type in this battle, if it is still valid and on screen.
   - `findPlacement(game, seat, type, cx, cy)` (`src/sim/game.js`), with (cx, cy) the tile of the selected worker
     nearest to the centre of `viewRect()`.
   - Flux pumps snap to the nearest free vent (no extractor on it, amount > 0, the same test as `freeVent()`) within
     the view.
   - If the suggestion is off screen, the camera centres on it.
2. **Moving the ghost:**
   - Drag starting on the ghost (its footprint plus 16 px) moves it. The grab offset is kept, so the ghost does not
     jump under the finger.
   - A tap on the ground moves the ghost to that tile.
   - A drag that starts elsewhere pans as usual, and the ghost stays where it was in the world.
   - No hold fires during a placement (2.3), so a box cannot replace the builders.
   - Edge scrolling is active while dragging (2.1).
3. **Validity shows on the ghost:** per-tile green and red, as today, plus a red outline when the whole ghost is
   invalid. This needs a tile-based variant, `ghostAtTile(type, tx, ty)`, factored out of today's screen-based
   `ghostAt(sx, sy)` (which becomes `ghostAtTile` of the snapped tile). The vent snap in both uses the free-vent
   test above; today it snaps to used vents too.
4. **Confirm and cancel** buttons sit in a floating bar, `#placeBar`:
   - **✓ Place** (`#placeOk`) and **✕ Cancel** (`#placeCancel`), each 52x44 px. The tutorial highlights
     `#placeOk`. There is no hotkey for ✓ (Enter opens chat online); the mouse flow does not need one.
   - The bar sits 12 px below the ghost, or above it, or beside it, whichever is first fully inside `viewRect()`
     (5.1). It is repositioned every frame from `toScreen`.
   - While the ghost is invalid, ✓ is dimmed. Tapping it gives the reason ("Cannot build there", or "Not explored")
     in the message lane and a red flash on the ghost, and builds nothing.
   - **The card during a touch placement shows only two slots:** slot 13 ✓ Place and slot 14 ✕ Cancel. This gives a
     fixed place to reach when the floating bar sits under a thumb, and it keeps the card within its 9-slot limit
     (5.4; the Forge build submenu has 8 structures plus Back).
5. **After ✓ the order is sent** exactly as `modeClick` does today, with `q` true if Queue is on.
   - Without Queue the mode ends.
   - With Queue the ghost stays, moved to the next valid spot beside the one just placed (`findPlacement` from that
     spot), so walls of Habitats or turrets are tap, tap, tap. **✕** ends it, and Queue switches off with it (3.3).
6. **A pan, a pinch or a second finger never places.** Only ✓ places.
7. **Mouse in the same battle.** If the build button was clicked with a mouse, today's hover ghost and click to place
   apply. If a touch then lands on the map during a mouse placement, it switches to the touch flow, with the ghost at
   that tap.

State lives on `GameUI` as `this.place = { type, tx, ty, ok, by: 'touch' | 'mouse' }`. The touch flow sets `place` and
leaves `mode = { k: 'build', type }`. `frame()` passes `place` to the renderer as the ghost whenever `place.by === 'touch'`,
instead of the hover ghost. `render.js` `drawGhost` is unchanged apart from the whole-ghost outline.

---

## 3. Preventing accidental orders

### 3.1 Tap intent table

A tap does one of two things: it **selects** or it **orders**. This is decided by a pure function,
`tapIntent(sel, target, ctx)`, in `src/client/picking.js`. With a mouse, left click always selects and right click
always orders. On touch, one tap must decide. The rules:

- **A tap on anything own selects it**, so "tap the Yard" or "tap the Barracks" always works whatever is selected.
  The only exceptions are the two orders that have no card button and that the tutorial teaches by tap: workers into
  an extractor that has room (step 10), and builders onto an unfinished site (help build, today's behaviour).
- **Return cargo and repair are never a plain tap on touch.** They are on the card and on the hold card (4.3).
- **A tap on an enemy attacks only when a selected unit can hit it.**

Columns: what the player has selected (own entities only). W = workers, C = non-worker units.

| Tap target | Nothing selected | Own units selected | Only own structures selected |
|---|---|---|---|
| Empty ground | nothing | **order** (smart: move) | **order** (rally) |
| Own unit (exact hit when units are selected, 2.4) | select | select | select |
| Own finished structure (any: drop, damaged, production) | select | select | select |
| Own finished extractor with room for crew | select | W in selection: **order** (crew); else select | select |
| Own unfinished structure | select | W that can help build it (`stayBuilders`): **order** (help build); else select | select |
| Enemy unit or structure | select (to inspect) | some C can hit it (`canHit`): **order** (attack); else select. **Workers alone never attack by tap**; use the Attack button. | select |
| Ore node or vent | select | W in selection: **order** (gather); else **order** (move there) | **order** (rally on it) |
| Allied entity | select | select | select |

- **Room for crew** is `targetCrewRoom`: the extractor holds fewer workers than its capacity (`play.js` counts own
  workers with `inside` and their order target on it). A full extractor selects.
- **This fixes a bug.** Today `onTouch` selects any own finished structure, so "select three Engineers, tap the
  pump" (tutorial step 10) selects the pump instead of crewing it. `commandAt` sends the same `smart` command it
  sends today, so the simulation is not touched.
- **No regression for step 6.** With mining Engineers still selected (some carrying ore), "tap the Yard" selects the
  Yard, as `play.js` does today.

`tapHint(sel, ctx)` in the same file returns the standing hint for the current selection (4.4), built from the same
rules, so the hint and the behaviour cannot drift apart.

### 3.2 Feedback for every order

Touch has no hover cursor, so the confirmation must come after the tap:

- **A marker on every order:**
  - Green ring for a move.
  - Red ring plus a red bracket on the target for an attack.
  - Amber for gather, build, crew or repair.
  - A blue flag for a rally.
  - The `click` event already exists in `commandAt`. On touch the ring is drawn 1.5 times larger and lasts 600 ms.
- **The target flashes:** its selection outline is drawn for 400 ms in the order colour.
- **Sound:** the existing `sfx('move')` and `sfx('attack')`.
- **The selection stays.** A tap order never changes the selection, so the player can issue the next order at once.
- **Failures** (today's `err` events, such as "Not enough ore") show in the message lane on tablets and in the info
  strip for 2 s on phones (5.1). Successes are silent apart from the marker, to keep phones uncluttered.

### 3.3 Armed modes, Queue and Clear

- **The mode bar.** While Move, Attack, Gather, Repair or Patrol ("Patrol: tap points · first tap on a friendly
  guards it", automation phase A1) is armed, `#modeBar` shows at the top of the message lane
  (5.1), 44 px tall: an icon, "Attack: tap a target, the ground or the minimap", and **✕**. The armed card button
  also glows, as `.cmd.active` does today.
- **Cancelling an armed mode** works these ways:
  - Tap the same card button again. This toggle applies only to a non-mouse press (`Hud.lastPressType`), so a
    desktop player who presses A twice keeps today's re-arm.
  - Tap ✕ on the mode bar.
  - Tap **Cancel** on the rail.
  - A two-finger tap.
  - Desktop Esc and right click still work.
- **An armed mode is used once,** as today. With Queue on it stays armed, matching Shift. Patrol (A1) follows
  the same rule: with Queue on every further tap adds a route point (numbered on the map), and the first tap always
  starts a new route. A ninth point is refused with "A patrol route has at most 8 points". The tap's mark sits on
  the centre of the tile the point goes to (the sim moves it to the nearest walkable tile centre), not under the
  finger. If the first tap is refused (the point budget), the following taps add nothing; tap a new first point.
- **Aimed spells (Deep Tier M4, `ADVANCED.md` 8.3)** have their own **two-step state**, always on: tap the spell's
  button (Brace, Rotsap or Shatter Tone: slot 5, Q) and the mode bar reads "Brace: tap a point" with ✕. The **first
  tap places the area ring**, with a ring on each unit it would affect and the chosen caster's casting range; the
  mode bar then reads "Brace: tap inside the ring to cast". A **second tap inside the ring** (the area, but never less
  than 22 px round its centre, half a 44 px target, `castTapRadius`) casts at the ring's centre; a tap outside
  **moves the ring**. ✕, Cancel on the rail, a second tap on the button or a two-finger tap cancel. With Queue on the
  mode stays armed after a cast and the next ring starts fresh. A tap on the minimap places (or moves) the ring and
  centres the view on it; the cast is still the second tap, inside the ring on the map (the minimap is the least
  precise input, so it never casts in one tap). It does not use Confirm orders (3.5): that gate is a setting, off by
  default, with a 40 px radius. Casts cost energy, not resources, so they are not costly buttons (3.4); the second
  tap is the guard. With a mouse the mode bar shows too
  ("Brace: click a point"); one left click casts, and Esc or a right click cancels (never a smart order).
- **Anchor and Pack (Deep Tier M5, `ADVANCED.md` 3.10, 4.4)** are one tap, no aim: the button in slot 4 (D) reads
  "Anchor" while any selected unit can anchor, else "Pack", and a tap switches every selected unit that can (a
  mixed group never toggles both ways at once). With Queue on the switch waits behind the current orders (in front
  of a Hold; refused behind a Patrol or Guard, with the reason). A hold on the button shows its tooltip, which says
  in plain words what anchoring does ("plants its legs in 2 s and becomes a flak battery that hits only flyers, up to
  9 tiles. Anchored, it cannot move or shoot ground units"), and, while held, the anchored reach of the selected mobile
  units as dashed rings (the mouse: pointing at the button or holding D). A move or attack order to an anchored unit
  packs it first, so a player never has to remember to pack; a tap on an enemy flyer out of reach walks the Jackrig
  into reach and anchors it there. 44 px like every card button; checked on a phone (both orientations) and an
  iPad by the e2e steps "touch: deploy ...".
- **Unfold and Fold (Deep Tier M6, the Heliostat, `ADVANCED.md` 4.3)** use the same slot-4 button (D): it reads
  "Unfold" while any selected Heliostat is folded, else "Fold"; a hold shows what unfolding does ("stands still and
  opens its mirrors in 3 s. Unfolded, it beams one target from 4 to 11 tiles, hardest against structures. It cannot
  move; a move order folds it first") and the unfolded reach. A Heliostat never unfolds by itself (unlike the
  Jackrig's anchoring) and stays folded on patrol. A tap on an enemy structure reads as an order for selected
  Heliostats (folded, their glint never hits a structure, but the attack is taken): they walk to just inside the
  beam's reach and unfold there, as a tap on a flyer does for the Jackrig (M6 review). Checked on a phone (both
  orientations) and an iPad by the e2e steps "touch: siege ...", which also tap an enemy turret. A selected siege
  unit shows its dead zone (minimum range) as a dashed inner ring; enemy shells and pods in flight show dashed
  markers (with a wider stroke under the touch UI and at far zoom) and brambles a rust tangle, drawn over structures,
  on every layout, also at far zoom.
- **Pinnacle powers (Deep Tier M7, slot 6, E; `ADVANCED.md` 4.1-4.3, 8.1).** Broadside (the Dockbarge) is aimed and
  uses the two-step cast above: tap the power ("Broadside: tap a point"), the first tap places the ring (radius 2
  tiles, 4 across), a tap outside moves it, a tap inside fires (the minimap only places it); the shells' landing area
  shows a marker for 2 s that every player who sees the point sees (dashed for enemy fire, solid for your own), so
  units can walk out of it. Shed Thorns (the Rootmaw) and Flare (the Gloriole) are one tap, no aim: they go off
  around the unit at once (Queue on: they wait behind the current orders); with no enemy in reach the tap is refused
  ("No enemy in reach") and the cooldown is kept (M7 review: a stray tap spent it). A hold
  on the button shows its tooltip and never casts. The button shows the cooldown left ("Ready in 38 s"). The
  Gloriole's card says whether Covering Light is on ("Covering Light: on", "off while moving", "off, no shields",
  "off while patrolling (Guard lets it cover)"), so no hidden rule decides it; settled, its points open wide and a pale ring shows
  round its core. 44 px like every card button; checked on a phone (both orientations) and an iPad by the e2e steps
  "touch: pinnacle powers ..." (Broadside, Flare, and Shed Thorns with its refusal).
- **No hold with a mode armed** (2.3), so a careful finger that rests on the target still gives one order on release.
- **Queue is always visible.** While Queue is on and no mode is armed, the mode bar reads "Queue on: orders line
  up" with ✕ (which turns Queue off). While a mode is armed with Queue on, the mode bar adds "· Queue". The rail
  button glows. Queued orders of selected units already draw waypoint lines (`render.js`, "waypoint lines for
  selected own units"); on `touchUI` each waypoint also gets a small number (1, 2, 3...).
- **Queue switches off** when tapped again, when the selection changes, when the armed mode or placement that used
  it ends (✕, Clear), and after `QUEUE_IDLE_MS` without a map, card or chip input while nothing is armed.
- **Clear** (rail button, two-finger tap, `GameUI.clear()`) has its own order and never calls
  `hud.hotkey('Escape')` (that would press Cancel construction or Cancel last, which carry the Esc hotkey):
  1. an open overlay: close it;
  2. a placement: cancel it;
  3. an armed mode: disarm it;
  4. the build submenu: back to the main card;
  5. Queue on: switch it off;
  6. a selection: deselect.

  The rail label comes from the same order: **Close**, **Cancel**, **Cancel**, **Back**, **Queue off**, **Clear**.
  It is dimmed when there is nothing to clear. The Esc key keeps today's behaviour.

### 3.4 Guarding costly buttons

- **Salvage** (DESIGN 2.2.1) takes two presses on every input, mouse and keyboard included, and its first press
  says what you get and lose. On the hold card it is the same two taps (the button turns red, "Tap again").
- **Rift Pulse** (DESIGN 2.2.2, 5000 ore) takes the same two presses on every input, through the card button only
  (it is not on the hold card); its first press says "Press P again to pulse for 5000 ore" ("Tap again ..." on
  touch). `armKey` is `pulse:<hub id>`, so selecting anything else, another main base included, disarms it.
- **Cancel construction** (refunds 75%) and **Cancel last** (in the card) take two taps on touch. The first tap turns
  the button red with "Tap again", for 2 s. The mouse keeps one click. The armed state is kept in `Hud` by slot
  name (`this.armed = { name, key, until, msg }`), not on the button element, so a card rebuild in between does not
  lose it. `key` is what it was armed for (Salvage: the structure ids, the slot's `armKey`): a selection change that
  leaves no matching slot disarms it and takes back its "press again" message.
- **Surrender and Withdraw** in the pause menu ask for confirmation on every input. Today Surrender does not;
  add a confirm row like the tutorial's `#tutConfirm`.

### 3.5 Optional: confirm orders

There is a setting in the pause menu: **Controls → Confirm orders** (off by default; stored in
`localStorage['rift.touch.v1']`). It is meant for phones and small hands.

- When it is on, the first order tap shows a dashed marker with the verb icon. A second tap within 40 px and 2.5 s
  commits the order. A tap elsewhere moves the marker, and Clear drops it.
- It applies to smart orders and armed modes, not to selection, and not to an aimed spell, which always takes its
  own two taps (3.3).

### 3.6 No undo

Issued orders cannot be undone. Commands are lockstep messages, and orders already have effects (a build reserves
its cost, and a worker drops its gather loop), so faking an undo would mean re-issuing guessed orders. The remedies
are one tap away: Stop on the card, Clear on the rail, or a new order.

### 3.7 Other guards

- **A selection made by a box on touch** puts combat units first, as today (and see 2.3.1 for empty boxes).
- **Edge:** ignore a touch that starts within 8 px of the screen edge when the edge has no HUD, because iOS uses edge
  swipes for system gestures. **No palm check by contact size:** iPadOS and Android already reject palms, and WebKit
  reports PointerEvent `width` as twice the touch radius, so an ordinary iPad finger reads 40 to 90 px wide. The
  first build ignored contacts over 60 px, which swallowed most finger drags on a real iPad (fixed 2026-12-15; the
  e2e step "real finger sizes" touches with radii 21 to 42).

---

## 4. Information without hover

### 4.1 Rules

- **Hover is never the only way.** Everything a tooltip shows is also reachable by a hold (on touch) or shown
  permanently.
- **A hold shows information and never acts by itself.** This is true on command buttons, entities, selection
  icons and top bar items. A hold card may offer buttons, but only a tap on a button acts. The one exception is the
  group chip, whose hold replaces the group (CAMPAIGN 7.2). The chip shows a progress ring so the hold is visible.

### 4.2 Command card

- **The cost is on the button face**, for every input:
  - The ore cost is small, bottom right.
  - The flux cost goes beneath it in green, if it is not zero.
  - If the player cannot afford it, the cost turns red. The `.poor` class already exists; colour the number too.
  - When the button is under 48 px, only the ore number is shown. The tooltip keeps the full cost, supply and time.
- **Locked buttons** (missing tech) show a small lock. A tap gives the reason through `press()`, which already
  does this, and the reason stays in the info strip or panel for 3 s instead of a fading alert.
- **One delegated listener.** `refreshCard` rebuilds every button (`innerHTML = ''`) whenever its signature changes,
  and the signature includes affordability, which flips as ore ticks. So no per-button timers or flags:
  - `Hud` binds one `pointerdown`, `pointerup`, `pointercancel` and `pointerleave` listener on `#card`. It finds the
    slot from `e.target.closest('.cmd').dataset.slot` and keeps the press state (`this.press = { slot, name, type,
    t0, timer }`) in `Hud`.
  - It records `this.lastPressType = e.pointerType`. Keyboard presses (`hotkey`) set it from `input.last`.
  - While a press is active, `refreshCard` defers the rebuild (sets `this.cardDirty`) and runs it on release.
  - The `click` handler stays for activation, as today, and checks the suppress flag kept in `Hud`.
- **The tooltip on touch** is a hold on the button:
  - After `HOLD_MS` of a non-mouse press, `#tip` shows anchored above the button, flipping below it if there is no
    room. `Hud` sets `this.suppressClick = name`, so the following `click` on that slot does nothing (a hold never
    trains or builds).
  - The tip stays while the finger is down, then for 2 s, or until the next touch anywhere, which it consumes
    (2.3.4).
  - Today `showTip` runs on `mousemove`, and in Chrome a tap's compatibility mouse events leave the tip stuck over the
    play area. Change `showTip` to listen on `pointermove` with `pointerType === 'mouse'`, and hide it on any
    `pointerdown` that is not a mouse.
- **Tooltip wording follows `input.last`:**
  - With a mouse it shows the hotkey and "Shift+click: queue 5".
  - On touch it hides the hotkey (unless `input.keyboard`) and reads "With Queue on, a tap queues 5".
- **Two build pages in a Deep Tier game** (`ADVANCED.md` 4.0, M3). No page may hold more than 9 buttons (5.4), so
  the build menu splits: the first page is the Classic one with **Advanced** (▸, key V) in the air structure's slot
  6; the second holds the air structure and the tier-3 structure. **Back** (slot 14, Escape, and **Clear** on the rail,
  which reads "Back") goes back one page, never straight out of the menu. Every Classic structure keeps its slot,
  so a player's thumb finds the same button in both settings. The pages are ordinary card buttons: 44 px or more,
  costs on the face, a hold shows the tooltip, a locked one shows its lock. A Classic game has one page as before.
- **Research buttons** (Deep Tier) show the unit a research improves with an upward badge in the bottom-left corner
  (the top-right corner is a locked button's lock, the bottom-right its cost), and the tooltip (a hold
  on touch) says exactly what changes ("Riflemen reach 5.5 tiles (from 5)"). A locked research gives the sim's own
  reason on a tap ("Requires Crane Hall").
- **Spell buttons** (Deep Tier M4, `ADVANCED.md` 8.1): a caster's aimed spell sits in slot 5 (Q) with its energy cost
  in blue where flux sits; while no selected caster can cast, a dark sweep fills the button with the seconds still
  to wait, and a tap gives the sim's own reason ("Needs 75 energy (40)"). A selection with any worker shows the
  worker card and no spell. Automatic abilities have no button: they are trait lines in the info and hold cards
  ("Weld: ..."), with the caster's energy ("Energy 75 / 150") and the statuses on the unit ("Braced 8 s").
- **Deploy button** (Deep Tier M5): slot 4 (D), between Attack and the spell, the picture of the form the unit
  switches to with a turning-arrows badge. The utility units' passives (Burrs, Ring, the Jackrig's
  Self-anchoring) are trait lines, and a switch in progress shows "Anchoring: 1 s" in the cards and a ring filling
  round the unit on the map.

### 4.3 Info card and hold card

Both are one element, `#inspect`, a floating card 260x(auto) px (240 on phones). Its body is the content of today's
single-selection panel (name, owner, HP and shield bars, armor, damage, range, targets, carrying, construction %,
remaining resource, description). Factor that HTML out of `Hud.updatePanel` into `entityCardHTML(e)`, so the panel
and the card share it.

- **Where it goes:**
  - It is anchored 64 px above the finger, so the finger does not cover it.
  - It is clamped inside `viewRect()` (5.1).
  - It flips below the finger if there is no room above.
  - It is never taller than `viewRect()` (A4 review): its body scrolls (a scroll bar shows) while the "A tap here"
    line and the action buttons stay in view. A Lumen base on Full on a phone held sideways (844x390) had its
    Autonomy button off the screen before; an e2e step checks it.
- **Info card** (hold an enemy or allied entity, `INSPECT`):
  - It follows the entity under the finger while the finger moves (scrubbing). Moving onto ground keeps the last
    entity.
  - After release it stays 1.5 s, then hides. A touch while it shows closes it and is consumed (2.3.4).
  - It has no buttons.
- **Hold card** (hold an own entity or a resource and lift without moving, `CARD`):
  - The same body, plus a line **"A tap here: Select"** (or "Crew", "Help build", "Gather", "Rally"), from
    `tapIntent` for this target and the current selection, so the player learns the rule.
  - Below it, a row of 44 px action buttons for the orders a plain tap does not give, from the current selection:

    | Target | Buttons (shown only when they apply) |
    |---|---|
    | own structure, workers selected | **Repair** (damaged, `canRepair`), **Return cargo** (drop structure, some W carrying), **Select** |
    | own unit or mech, workers selected | **Repair** (damaged, `canRepair`), **Select** |
    | own unit, other selection | **Select**, **Select type** (all of that type on screen) |
    | own structure, other selection | **Select** |
    | own finished structure, any selection | also **Dismantle** / **Reabsorb** / **Recall** last (two taps, 3.4), or **Stop** while it runs |
    | resource, structures selected | **Rally here** |
    | resource, units selected | **Gather** (W), **Move here**, **Select** |
    | own unit on Patrol or Guard (A1) | also its status line ("Patrol · 4 points · walking", "Guarding Walker · following") and **Stop patrol** (**Stop guarding**), which stops it and the selected units on patrol with it |
    | own main building (A2) | also its Autonomy lines when on, and **Autonomy**, which selects the building and opens the same sub-card as the hub card (not in the tutorial or a Chapter 1 battle). Full takes two taps (A4) |

  - A button sends the same command the mouse right click or the card would (`commandAt` with the target forced,
    or `setSelection`), then closes the card.
  - It stays until a touch outside it (consumed, 2.3.4) or 6 s.
- **Selection is unchanged** while either card is open. So "look at that enemy tower" no longer attacks it.
- **It works in fog** exactly as picking does: only visible entities, and remembered structures through
  `vision.memory`, labelled "Last seen".
- **Lie low (H1, `AUTOMATION.md` 4.4, Deep Tier):** an enemy lying low that your team does not detect cannot be
  picked or held (`isVisibleEnt` asks `seenBy`). Where it stands in a tile you see, its faint shimmer answers a hold
  (`holdAsAt` returns `inspect` over a shimmer, `pickShimmer`, at least 22 px round it) with the **shimmer card**
  (`#inspect`, kind `shimmer`): "Lying low. Towers, main buildings, Fitters, Grafters and Cantors reveal it." and "Anything of
  yours within 3 tiles reveals it too, and it shows itself when it fires." It names no entity (no id is kept, so the
  card's refresh and the range ring skip it) and hides 1.5 s after release like the info card. The mouse gets the same
  card while the cursor is over a shimmer. With units of yours selected, a tap on a shimmer **attack-moves** them to that
  point (`commandAt` with `shim`; the same for a right click, whose cursor turns to the attack cross over a shimmer; no
  id is sent, and Confirm orders names it "Attack"), so they fire as soon as the hidden units show; a plain move walked
  them into the ambush (H1 review). With none, the tap opens the same card. Lie low itself is the existing **Hold** button (44 px); its hold tooltip adds the Lie low
  line in a Deep Tier game when a selected unit can lie low, naming the selection's own types. Your own unit lying low
  says "Lying low: hidden until it moves, fires, casts or is hit" on its card and hold card. The one-time tip has no
  map point, so a phone's one-lane strip shows it (a message with a point goes to the Alert dot there). An enemy's info
  card closes when that enemy goes into hiding.

### 4.4 Selection panel, info strip, tap hint and the top bar

- **Tablets** (`desk` and `compact` layouts) keep the selection panel. On touch, selection icons work like this:
  - Tap selects that one unit, as today.
  - Hold opens a small menu (an overlay) with **Only this type** and **Remove type**. This gives tablets the
    Ctrl+click and Shift+click actions.
  - Queue items in the panel cancel on tap, as today. They are 44x44 on touch, up from 38.
- **Phones** replace the panel with the **info strip** `#strip` (5.4, 5.5), which is always shown:
  - **Nothing selected:** the hint (below).
  - **Single selection:** a 36 px portrait, the name, an HP bar, and the production queue as 40 px items (tap
    cancels).
  - **Multiple selection:** type chips (icon and count; tap narrows, hold removes the type), scrollable sideways
    (`touch-action: pan-x`, and the strip is not a child of a `touch-action: none` element, 6.2).
  - An **ⓘ** button opens the full panel content as a sheet above the strip, at most 60% of the height, scrollable
    (`touch-action: pan-y`). A touch outside closes it and is consumed.
  - This brings back the HP, info and queue cancel that phone portrait lacks today.
  - It also carries the phone's failure lines (3.2) for 2 s.
- **Standing tap hint.** On touch, the panel (tablets) or the strip (phones) ends with one muted line from
  `tapHint(sel)` (3.1), for example:
  - Riflemen: "Tap map: Move · Tap enemy: Attack".
  - Engineers: "Tap map: Move · Ore: Gather · Pump: Crew".
  - Barracks: "Tap map: Rally".
  - Engineers with Gather armed: the mode bar text instead.
  With a mouse it is not shown (the cursor preview does this job).
- **Empty selection hint**, by `input.last`:
  - Mouse: "Select units or structures. Drag a box, or click." (today).
  - Touch: "Tap a unit. Hold the ground, then drag, to select several."
- **Top bar items:** tapping Ore, Flux or Supply shows one plain sentence in the panel, strip or lane. For example:
  "Supply: used / limit. Build a Habitat for 10 more." With supply blocked: "Supply blocked: build a Habitat." This
  matches CAMPAIGN 8.2, where every header element can be tapped. Tapping the clock shows the objective (5.1).
- **Pause menu help** (`index.html` `.keys` line): two paragraphs, `.keys-mouse` and `.keys-touch`, shown by
  `html[data-input]`. The touch text: "Tap: select or order · Hold the ground, then drag: select several · Hold
  anything: info · Two fingers: zoom, or tap to clear · Rail: Select, Army, Idle, Alert, Queue, Rings, Clear."
  The mouse text ends "· Alt: tower rings".

### 4.5 Coach marks (players who skip the tutorial)

Gestures are taught by the tutorial and campaign tips, but a player who starts with a skirmish or an online game
would never meet them. So the **first touch battle that is not a campaign battle** shows three one-time coach marks,
one at a time, as a small bubble with a dismiss ✕ in the message lane (lowest lane priority after alerts, 5.1):

1. "Hold the ground until the ring fills, then drag: select several." Done when the player makes a touch box.
2. "Hold any unit or building: details." Done when a card opens.
3. "Tap with two fingers: clear the selection." Done on a two-finger tap or Clear.

Each mark shows after the previous one is done or dismissed, at most one every 20 s, never in the first 10 s.
Progress is stored in `rift.touch.v1` as `coach: [1, 2, 3]`. Campaign battles skip them (the tutorial and the
`touch` tip cover the same ground). Logic: `createCoach({ seen })` in `src/client/coach.js`, pure apart from
storage, tested in Node.

---

## 5. HUD layouts

All of section 5 applies only under `html.touchui`. Without it, today's CSS stands.

### 5.1 Common rules

- **Canvas.** The canvas fills the whole window, edge to edge, under notches and the home indicator. Every HUD
  element sits inside the safe area.
- **Safe areas.** Defined once in `:root`:

  ```css
  :root { --sat: env(safe-area-inset-top, 0px); --sar: env(safe-area-inset-right, 0px);
          --sab: env(safe-area-inset-bottom, 0px); --sal: env(safe-area-inset-left, 0px); }
  ```

  Every fixed HUD element adds them to its offsets. The list: `#topbar`, `#bottom`, `#groups`, `#rail`, `#strip`,
  `#lane`, `#modeBar`, `#placeBar`, `#inspect`, `#tip`, `#alerts`, `#commsStack`, `#radioTicker`, `#tutPanel`,
  `#objective`, `#chatWrap`, `#resumeBar`, `#commsLog`, and the `.screen` padding. The variables are used on every
  layout (they are 0 on a desktop), so this part is not scoped. Tests override the four variables to simulate a notch
  (8.3). In landscape both side insets are used, because the notch side changes with rotation.
- **The clear map rect.** `GameUI.viewRect()` measures the rectangle of map not covered by **fixed chrome**: the
  bounding rects of `#topbar`, `#bottom` (or the phone columns and dock), `#groups` and `#rail`. It does not count
  elements that come and go (`#strip` contents, `#tutPanel`, `#inspect`, the lane), so the view centre does not jump
  when a selection appears. It is measured on the first frame after `#hud` becomes visible (today `GameUI` is built
  before layout, so the constructor cannot measure), then on `resize` and on layout change. Without `touchUI` it
  returns today's constants, so desktop behaviour is unchanged. It replaces three hard-coded constants:
  - `centerOn()` (`clientHeight - 150`)
  - `drawMarks()` (`130/160/210`)
  - `tutorialContext()` in `tutorial-ui.js` (`- 150`)

  It is also used for the edge scroll, `#placeBar`, `#inspect` and the tutorial camera nudge (7.2).
- **The action rail** is `#rail`, shown when `touchUI`. Seven buttons, each 44 px or more, each with a 10 px text label
  under its icon on every layout. The rail has its own tint (slate background, blue-grey border) and a 2 px divider
  separates it from the command card where they share a column, so rail and card buttons are not confused.

  | Id | Icon / label | Action |
  |---|---|---|
  | `boxBtn` (moved from the top bar, same id) | dashed square / Select | box toggle |
  | `armyBtn` | three small figures (inline SVG) / Army | select army, twice: centre |
  | `idleBtn` | a helmet with "z", plus a count badge / Idle | next idle worker, dimmed at 0 |
  | `alertBtn` | ! (red dot while an alert is under 15 s old) / Alert | last alert, or the main building |
  | `queueBtn` | ⇉ / Queue | Shift toggle, glows while on |
  | `ringsBtn` | two overlapping rings round a dot (inline SVG) / Rings | every known tower's range ring, as holding Alt; glows while on, dimmed while the Range rings setting is not All (DESIGN 4, Range rings) |
  | `clearBtn` | ✕ or ↩ / the Clear label of 3.3 | `GameUI.clear()` |

  No rail icon repeats a card icon: Army is not the crossed swords of Attack, and Idle is not the pick of Gather.
  With a mouse only (`!touchUI`), the rail is hidden and the Select button is hidden, as today.
- **Chat button.** In online sessions, the top bar gets `#chatBtn` (a speech bubble, 44x44) next to ✉. Tapping it
  calls the same `openChat()` as Enter (`main.js`), which shows `#chatForm` and focuses its input; the keyboard
  handling of 5.6 keeps the canvas size. It is hidden offline and in replays.
- **The message lane** (`#lane`, new; `src/client/lane.js`). Several things want the band under the top bar: the
  mode bar, the tutorial panel in its alt position, the Radio ticker and touch story card, tips and coach marks,
  alerts, and the objective. On touch they are arbitrated by one pure function:

  ```js
  // lane.js
  export const LANE = ['mode', 'tutorial', 'story', 'tip', 'warn', 'alert', 'coach'];  // priority, high first
  export function arbitrate(wants, layout)  // wants: { mode: bool, tutorial: bool, ... } -> { show: Set, held: Set }
  ```

  - **Phones (`phoneL`, `phoneP`): one item at a time.** The highest wanting item shows in the lane; the others wait.
    A held story line keeps its place in the director (its timer pauses while held, 7.1); a held tip waits in its
    slot; held alerts are not shown in the lane at all but light the red dot on **Alert** (tap it to jump); a held
    coach mark waits. Own-action failures ("Not enough ore") go to the info strip instead of the lane (3.2).
    The objective is not in the lane: tapping the clock shows it for 4 s in the lane at `story` priority, and it
    also shows there for 4 s at battle start and whenever it changes.
  - **Tablets (`desk`, `compact`): a stack.** Top to bottom: the mode bar **or** the ticker/story card (the mode bar
    replaces it while armed; the story line is held as on phones), then alerts (now tappable when they carry a
    location), then the tutorial in its alt position. `#objective` stays top right under the top bar, and
    `#commsStack` (radio card, tip slot) stays under it on the right, as today. Nothing in the stack overlaps the
    objective: the stack is centred and its width is `min(560px, 100vw - 760px)`, which leaves 380 px on each side
    for the objective and the comms stack. When that width is under 320 px (iPad portrait, small windows), the
    tablet falls back to the phone rule: one item at a time, and the objective behind the clock.
  - Each component asks with `lane.want(id, bool)` and shows itself only when `lane.shows(id)`. The arbitration
    runs at the HUD rate (120 ms).
- **Fonts and text:**
  - HUD text is at least 13 px on touch.
  - Tutorial and radio text is 15 px.
  - Top bar numbers are 15 px bold.
  - Set `-webkit-text-size-adjust: 100%` so iOS does not inflate text in landscape.
- **Minimum targets** on `touchUI`: everything is 44x44 (phones under 380 px: card buttons 40x44, 5.5). That covers
  command buttons, chips, rail, top bar buttons, tutorial chevron, Continue, Skip, Skip tutorial, queue items,
  selection icons and type chips, pause menu speed buttons, home screen links, skirmish dropdowns, and the star map
  controls. Where a button looks smaller, its hit area is padded (`::after` with `inset: -6px`) rather than drawn
  bigger.

### 5.2 `desk` layout (tablet landscape, touch laptops)

Today's layout (`#bottom` 200 px high: minimap 192, panel 150, card 290x172) stays. Under `touchui` it adds:

```
┌──────────────────────────────────────────────────────────────────── top bar (44) ─┐
│                              ore  flux  supply  0:00  [chat] [✉ Log] [☰ Menu]     │
│            ┌ lane: mode bar / ticker / story ┐                    objective ─┐     │
│            └ alerts · tutorial (alt) ────────┘                    comms stack┘     │
│                                   map                                              │
│ ┌ tutorial (touch, collapsed 52) ┐                                                 │
│ └────────────────────────────────┘ [1][2]…[9][0]      [Sel][Army][Idle][!][Q][R][Clr]│  chips 10 × 44x44, rail 7 × 44
│ ┌minimap┐ ┌ selection panel ─────────────────────────┐ ┌ card 5 × 3 (52x50) ──┐   │
│ │  192  │ │                    tap hint line ...     │ │                      │   │
└─┴───────┴─┴──────────────────────────────────────────┴─┴──────────────────────┴───┘
```

- **Group chips** are 44x44, up from 44x30: one row of ten (1 to 9, 0; 476 px), or two rows of five below 1140 px.
  They sit at `left: calc(216px + var(--sal))` and `bottom: calc(162px + var(--sab))`, just above the panel top.
- **The rail** is a row of seven 44x44 buttons (icon over label) with 4 px gaps (332 px), right-aligned above the card
  at `bottom: calc(184px + var(--sab))`.
- **Top bar buttons** are at least 44 px tall on `touchUI`, with labels where there is room.
- **The touch tutorial panel** docks bottom left above the chips. Its bottom edge is computed from the chips' rect
  in JS (7.2) rather than from a constant.
- On iPad landscape the bottom HUD is 24% of the height and the clear map is 76%.

### 5.3 `compact` layout (tablet portrait, small windows)

iPad portrait gets tablet sizes, not phone sizes. Today it falls under the 900 px rule and gets 36x39 buttons.

- **`#bottom`:**
  - Columns `168px 1fr 268px`, height 184 px.
  - Minimap 168x168.
  - Panel 140 px high.
  - Card 5x3 of 48x48 buttons.
- **Chips and rail** go above the panel and the card, as in `desk`. The rail stays 332 px wide over the 268 px card,
  and overhangs it to the left by 64 px. The chips are two rows of five 44x44 (four columns below 768 px wide).
- **Lane:** at 820 px wide the stack width rule of 5.1 falls under 320 px, so the lane shows one item at a time,
  centred, and the objective moves behind the clock as on phones.
- On 820x1180 the HUD is 16% of the height plus about 100 px of chips (two rows) and 52 px of rail. On 744x1133 the panel still gets about
  280 px of width.

### 5.4 `phoneL` layout (phone landscape)

The bottom strip goes. Panels move into two edge columns, which leaves the centre clear.

```
┌sal┬──────────────────────── top bar 40 ─────────────────────────────────────┬sar┐
│   │ ore 350  flux 0  12/25  3:41 (tap: objective)      [chat] [✉] [☰]      │   │
│   │      ┌ lane: ONE of mode / tutorial alt / story / tip / coach ┐┌ rail ──┐│   │
│   │                                                                │Sel Army││   │
│   │ [1][2]                                                         │Idle  ! ││   │
│   │ [3][4]                    map (clear centre)                   │Q   Clr ││   │
│   │ ┌minimap┐                                                      ├════════┤│   │
│   │ │  108  │ ┌ tutorial (collapsed 44: next action only) ┐        │card 3×n││   │
│   │ │       │ ├ info strip 44 (hint / selection / tap hint)┤ [ⓘ]   │        ││   │
└───┴─┴───────┴─┴────────────────────────────────────────────┴───────┴────────┴┴sab┘
```

- **Top bar:** 40 px plus `--sat`, full width inside the insets. It shows resources, clock, chat (online), ✉ and ☰,
  with icons only. The Select button moves to the rail.
- **Left column**, `left: calc(6px + var(--sal))`, bottom-aligned at `calc(6px + var(--sab))`:
  - Minimap 108x108.
  - Above it, the group chips 1 to 4 as a 2x2 grid of 52x44, and above chip 1 the **⋯ 5–0** chip with the filled
    groups among 5 to 0 beside it (2.2); ⋯ opens a strip of all six to the right of chips 3 and 4.
  - Total 206 px tall up to chips 1 and 2, 254 px with the ⋯ row, 302 px with a second row of filled groups (only
    from 380 px high).
- **Right column**, `right: calc(6px + var(--sar))`, bottom-aligned, 152 px wide:
  - The rail as a 3-column grid of about 49x44 (icon over label), 3 rows (the seventh button, Clear, alone in the
    last), above the card, with the 2 px divider and its own tint. (Until the Rings button it was 2 columns of 74x44
    with icon and label side by side; seven buttons in 2 columns would need a fourth row, too tall for 390 px.)
  - The **card as a 3-column grid of 48x44 that flows**. `.cmd.empty { display: none }` makes the slots flow in slot
    order, so units read Move, Stop, Hold, Attack, Gather, Return, Repair, Build, and Back or Cancel comes last.
  - The column is at most 3 + 3 rows plus gaps and divider, about 290 px. On a 340 px Safari landscape that sits under
    the 40 px top bar.
  - **Invariant:** `cardSlots` yields at most 9 non-empty slots in every state, including the touch placement (2
    slots) and the Forge build submenu (8 structures plus Back). A Node test asserts this for every faction and
    selection (8.2), so the card never needs a fourth row on a phone.
- **Info strip:** bottom centre between the columns, 44 px, always shown (4.4).
- **Tutorial panel:** collapsed to one line (44 px) just above the info strip, between the columns, showing only the
  next action (7.3). It moves into the lane (alt) when a highlight is under it.
- **The lane:** between the columns, under the top bar, one item at a time (5.1).
- **Space check, 844x340 Safari with 47 px insets:** the clear centre is about 470 x 210 px with the lane and the
  collapsed tutorial line showing, more than 55% of the screen with the map visible behind the translucent panels.
  The audit measured 38% of the height lost today.
- **Smaller phones** (667x375, Safari ~320 high): if the height is below 300 px, or the right column would not fit
  under the top bar, the rail collapses to one row of three (Select, Army, Clear), and Idle, Alert, Queue and Rings move to a
  **⋯** popover (an overlay). The Alert dot shows on ⋯ when it is collapsed.

### 5.5 `phoneP` layout (phone portrait)

**Decision: portrait battles are supported, but landscape is recommended.**

- Battles are not blocked behind a "rotate" overlay. Many players keep rotation lock on, and iOS Safari cannot lock
  the orientation (`screen.orientation.lock` fails), so a blocking overlay would lock them out.
- Instead, the first portrait battle of a page session shows a dismissible hint in the info strip: "Tip: turn your
  phone sideways for a wider view." It is remembered in `rift.touch.v1`.
- Menus, the star map, the briefing and the debrief are designed for both orientations (CAMPAIGN 8.2 bottom sheet).

```
┌────────────── top bar 44 (+sat) ──────────────┐
│ ore  flux  12/25  3:41      [chat] [✉] [☰]    │
│ ┌ lane: one item ─────────────────────┐        │
│                                         ┌rail┐ │
│                                         │Sel │ │
│               map                       │Army│ │  rail: vertical, 7 × 44, right edge
│                                         │Idle│ │
│                                         │ !  │ │
│                                         │ Q  │ │
│                                         │Rng │ │
│ ┌ tutorial (collapsed 44) ────────────┐ │Clr │ │
│ ├ info strip 44 ──────────────────────┴─┴────┤ │
│ ┌minimap┐ [1] [2] [3] [4] [5]                 │  chips 5 × 2 (≈49x44)
│ │       │ [6] [7] [8] [9] [0]                 │
│ │  112  │ card 5 × ≤2 rows (48x48)            │
└─┴───────┴─────────────────────────────────────┴sab┘
```

- **Dock** (bottom, inside `--sab`):
  - The info strip (44 px, full width).
  - Then a grid of `112px 1fr`: the minimap 112x112 on the left, and on the right the group chips as two rows of
    five (each about 49x44, 1 to 5 over 6 to 0) over the card.
  - The card has 5 columns of 48x48 with 4 px gaps (256 px) and flows like `phoneL`. At most 9 slots means at most
    2 rows.
- **Narrow phones** (`max-width: 379px`, iPhone SE and mini at 375): the minimap is 100x100 and the card uses 5
  columns of 40x44 with 4 px gaps (216 px). Total width 100 + 6 + 216 + 2 × 6 padding = 334 px, which fits 375 px
  with the side insets. The cost label shows the ore number only.
- **Rail:** vertical on the right edge above the dock, 48 px wide, 7 x 44 with 4 px gaps (332 px), icon over label.
  That is within reach of the right thumb when the phone is held in one hand. Below 700 px of visible height (375x667,
  and 548 px in Safari) the rail and dock do not both fit beside the map under the top bar, so the rail switches to
  the 3-button row plus ⋯ (5.4), placed on the right above the strip.
- **Space:** the dock is about 210 px of a 660 px visible height (32%). The clear map is about 330 x 400. On
  375x667 it is about 375 x 290.
- **Tutorial panel:** collapsed one line above the info strip, left of the rail. Alt position: the lane.

### 5.6 Orientation, resize and initial zoom

- **Listeners:** `resize`, plus `visualViewport` `resize` while no text field is focused. Focusing the chat or
  room-code field raises the keyboard and shrinks the visual viewport, and the canvas must not re-layout for that.
  `orientationchange` schedules one more resize after 150 ms, because iOS reports the old size during the event.
- **On resize, keep the world point at the centre of the clear map rect in place:**
  - Read it before resizing with `toWorld` at the old `viewRect` centre.
  - Re-centre on it afterwards.
  - Today `resize()` only clamps, so rotating the phone throws the view somewhere else.
- **Layout changes are pure CSS.** After a layout change, `play.js` re-measures `viewRect()`, the tutorial
  re-docks its panel, `Radio` re-docks, and the lane re-arbitrates.
- **Initial zoom.** Today `play.js` starts at zoom 32 and drops to 24 only when `innerWidth < 700`, so a phone in
  landscape (844 px wide) starts at 32 and sees about 15x8 tiles. Replace the check with
  `layoutClass()` being `phoneL` or `phoneP` (or, without the touch UI, the old width rule): those start at 24.
  `ZMIN` stays 14; the hit slop (2.4) and the pick flash cover low zoom.

---

## 6. Browser and platform handling

### 6.1 Viewport meta

```html
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
```

- Keep the tag as it is. `user-scalable=no` works on Android Chrome. iOS ignores it (since iOS 10), so 6.2 does the
  work there.
- `viewport-fit=cover` is needed for `env(safe-area-inset-*)`.
- Do not add `interactive-widget=resizes-content`. The default (`resizes-visual`) keeps the canvas size when the
  Android keyboard opens for chat.

### 6.2 Zoom, scroll, selection, callout (`style.css`, `main.js`, `play.js`)

```css
html, body { height: 100%; overscroll-behavior: none; -webkit-tap-highlight-color: transparent;
             -webkit-text-size-adjust: 100%; touch-action: manipulation; }
#game { width: 100vw; height: 100vh; height: 100dvh; }         /* dvh where supported; vh fallback */
#hud #topbar, #hud #bottom, #groups, #rail, #modeBar, #placeBar, #inspect, #tutPanel, #commsStack,
#radioTicker, #alerts, #objective, #lane { touch-action: none; }  /* no pinch or double-tap zoom on battle HUD */
#strip .chips { touch-action: pan-x; overflow-x: auto; }       /* sideways type chips */
#sheet, #commsLogList { touch-action: pan-y; overflow-y: auto; }  /* the scrolling panels in battle */
#hud, #hud * { -webkit-touch-callout: none; }
#hud img, .screen img { -webkit-user-drag: none; pointer-events: none; }  /* taps reach the button; no Save Image */
```

- **`touch-action: manipulation` on body** removes double-tap zoom and the click delay on menus, but keeps pinch zoom
  and scrolling there for players who need to enlarge menu text.
- **Battle HUD panels use `none`.** Today `#card`, `#bottom`, `#topbar` and `body` use `auto`, so pinching the HUD
  zooms the page on iPhone and iPad.
- **Scrolling panels must not sit inside a `none` element**, because the effective `touch-action` is the
  intersection with the ancestors. `#strip` and `#sheet` are therefore children of `#hud`, not of `#bottom`, and
  their parents set no `touch-action`.
- **iOS page pinch in battle.** While a battle runs (`GameUI` exists), `main.js` adds
  `document.addEventListener('gesturestart' | 'gesturechange' | 'gestureend', e => e.preventDefault(), { passive: false })`
  and removes it in `destroy()`.
- **Trackpad pinch zoom (hybrid iPad, Mac Safari).** iOS Safari fires `gesturechange` for two-finger **touch**
  gestures too, and some versions also send `ctrlKey` wheel events for a trackpad pinch. To avoid zooming twice:
  - `gesturechange` drives zoom (by the ratio of `e.scale` to the previous event) only while the gesture machine is
    idle (no touch or pen pointer down) and no `ctrlKey` wheel event arrived in the last 100 ms.
  - A `wheel` with `ctrlKey` zooms by `k = exp(-deltaY × 0.01)`, clamped to 0.5..2 per event, so a pinch is smooth.
    A plain wheel keeps today's fixed ×1.12 step (`play.js` wheel handler), so mouse wheels do not change.
- **If the page is already zoomed when a battle starts** (`visualViewport.scale > 1.01`, after pinching a menu), set
  the viewport meta again (remove and re-add `maximum-scale=1`). Safari resets the zoom when the tag changes. Check
  this on a device.
- **The canvas keeps `contextmenu` preventDefault** (as today), and so does the minimap.
- **Text selection.** `user-select: none` is already on `html, body`. Re-enable it only on the comms log text.

### 6.3 Pointer Events: migrate touch and pen, keep mouse

**Decision:** canvas and minimap input for **touch and pen** moves from Touch Events to **Pointer Events**. **Mouse**
input keeps today's `mousedown/mousemove/mouseup/dblclick/wheel` handlers unchanged.

**Reasons:**

- **Per-event `pointerType`** is the only reliable way to tell finger, pen and trackpad apart on a hybrid iPad (1.3).
- **`pointerId` plus `setPointerCapture`** give per-finger tracking. Drags keep working when the finger slides onto
  the HUD. `pointercancel` reports system interruptions (incoming call, Control Centre, Stage Manager) in one place.
- **Pen** gets its own slop and hit size for free.
- **Mouse handlers stay** because they work and carry the most behaviour (button 1 pan, right-click orders,
  Shift/Ctrl modifiers, edge scroll, hover). Rewriting them risks desktop regressions for no player benefit. The
  pointer handlers return early when `e.pointerType === 'mouse'`.

**Details:**

- Bind `pointerdown`, `pointermove`, `pointerup` and `pointercancel` on `#game`, and `lostpointercapture` as a
  cancel.
- On `pointerdown` for touch or pen: call `preventDefault()`, which suppresses compatibility mouse events, and
  `canvas.setPointerCapture(e.pointerId)`.
- Keep `touch-action: none` on `#game` and `#minimap`. Without it Safari cancels the pointers to pan the page.
- Keep a `touchstart` and `touchmove` listener on `#game` and `#minimap` with `{ passive: false }` that only calls
  `preventDefault()`. This is belt and braces against iOS page scroll, double-tap zoom and the callout. Pointer events
  still fire.
- Also bind `touchcancel` to the reset, for iOS versions that send it without `pointercancel`.
- Window `blur` and `visibilitychange` to hidden also reset the gesture state.
- **Minimap:** touch and pen get Pointer Events too. Down and drag centre the camera, as today. With Move or Attack
  armed, a tap orders, as today. There is no hold behaviour.
- **Command card:** one delegated Pointer Events listener (4.2).
- The group chips (`hud.js`) already use Pointer Events. Add `pointercancel` there (today only `pointerleave` clears
  the timer).

### 6.4 Audio

- **Unlock.** `unlockAudio()` runs inside the home screen button clicks (today). Extend it: after `ac.resume()`, play
  a one-sample silent buffer in the same call stack, which is needed on iOS. Re-run the unlock on the first
  `pointerdown` of every battle and after `visibilitychange` to visible, whenever `ac.state !== 'running'`. iOS
  reports `suspended` or `interrupted` after a call or after switching apps.
- **Suspend while hidden.** On `visibilitychange` to hidden, call `ac.suspend()`. Resume on the next gesture.
- **Silent switch.** On iPhone the hardware silent switch mutes Web Audio. That is acceptable. On `touchUI`, next to
  the Sound toggle, add the hint "No sound? Check the silent switch."

### 6.5 Background, visibility and auto-pause

- **Local games** (skirmish against the computer, campaign, tutorial; not online, not replays): on `visibilitychange`
  to hidden, set `session.paused = true` and show the existing `#resumeBar` ("Resume battle") when the page comes
  back. The campaign already autosaves on `hidden` (`play.js` `initCampaign`). Add the pause beside that for all local
  sessions in `GameUI.bind()`. As built: only while the touch UI is on; a mouse desktop runs on as before (1.1 #7,
  Appendix B "Review fixes").
- **Online games** keep running. The server paces them and the client catches up. rAF stops by itself while the page
  is hidden.
- **Real time, not frame counts.** The simulation already advances from real elapsed time (`session.update(dt)`,
  `dt` capped at 250 ms). That makes the 30 fps cap of iOS Low Power Mode harmless to game speed. Keep every timer in
  this design (`HOLD_MS`, double tap, the hold on chips, banners, Queue idle) on `performance.now()`, never on frames.

### 6.6 Resolution, frame rate and battery

- **Pixel cap.** `resize()` today caps devicePixelRatio at 2, with an adaptive drop to 1. Add a backing-store cap of
  2.6 megapixels: `dpr = min(2, devicePixelRatio, sqrt(2.6e6 / (cssW × cssH)))`. Examples:
  - iPad 1180x820 at 2x would be 3.9 MP, so it gets dpr about 1.64.
  - An 844x390 phone at 3x gets dpr 2 (1.3 MP).
  - On `touchUI` with a short side under 500 px, cap at 1.5. Phones have small physical pixels, and the GPU-less
    rules of the renderer already favour fill rate.
  - Re-run `resize()` when `matchMedia('(resolution: Xdppx)')` changes, which happens when a window moves between
    screens.
- **Low Power Mode.** Today `frame()` drops to dpr 1 when `slowAvg > 30`. At a steady 30 fps cap, `slowAvg` is about
  33, so an iPhone in Low Power Mode drops resolution after 3 s. That is acceptable and saves power. Keep it.
- **Battery saver** (pause menu → Controls → Battery saver, in `rift.touch.v1`):
  - Render every second frame when `dt < 25 ms`, which gives about 30 fps. The simulation is unaffected.
  - Set dpr to 1.
  - Cap `effects.perfQ` at 0.6.
  - It is off by default. The first time a phone battle runs below 40 fps for 20 s, a one-time tip suggests it.

### 6.7 Full screen and home-screen play

- **Fullscreen button.** In the pause menu: "Full screen" / "Exit full screen". It is shown only when
  `document.fullscreenEnabled || document.webkitFullscreenEnabled`: iPad Safari, Android, desktop. iPhone has no
  element fullscreen.
  - It calls `document.documentElement.requestFullscreen()`, or `webkitRequestFullscreen()`, from the tap handler.
  - Use the root element, **not the canvas**, so the DOM HUD stays visible.
  - Listen to `fullscreenchange` and run `resize()`.
- **Home screen (iPhone's way to play without browser chrome):**
  - Add `public/manifest.webmanifest`:

    ```json
    { "name": "Rift Command", "short_name": "Rift", "start_url": "./", "scope": "./", "display": "fullscreen",
      "orientation": "landscape", "background_color": "#0b1016", "theme_color": "#0b1016",
      "icons": [ { "src": "favicon.svg", "sizes": "any", "type": "image/svg+xml" },
                 { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
                 { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" } ] }
    ```

    Use relative URLs, because the game is served under `/rift/`. `orientation` is honoured only by installed
    Android apps, where a battle in landscape is what the player wants. iOS treats `fullscreen` as `standalone`.
  - Add to `index.html`:

    ```html
    <link rel="manifest" href="manifest.webmanifest">
    <link rel="apple-touch-icon" href="icon-180.png">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="apple-mobile-web-app-title" content="Rift">
    ```

  - **PNG icons:**
    - iOS does not accept SVG touch icons, so PNGs are needed (180, 192 and 512 px).
    - The art stays procedural: a new `scripts/icons.mjs` renders `favicon.svg` in headless Chrome (through
      `scripts/cdp.mjs`, as `shots.mjs` does) and writes the PNGs, which are committed.
    - Add them and the manifest to the public file list in `build.mjs` (line 44, the source tarball).
    - Add `'.webmanifest': 'application/manifest+json'` to the MIME table in `server.js`.
  - The **How to play** page (`about.html`) gets a "Play on a phone or tablet" section: landscape, Add to Home Screen
    for full screen, the touch controls table (2.2, short form), and the silent-switch note.

### 6.8 Other

- **Haptics.** Call `navigator.vibrate(8)` where it exists (Android) when a hold fires, and when a group is replaced.
  iOS Safari has no vibration API, so skip it there.
- **Keyboard on iPad.** An external keyboard sends normal `keydown` events. Every hotkey keeps working, and hotkey
  labels appear after the first key press (1.3).

---

## 7. Campaign and tutorial on touch

CAMPAIGN.md section 8 already says "Everything works with a mouse and with touch. Nothing depends on hover, tap
targets are at least 44 px". This design implements that for the battle HUD. Below, each point is either
**consistent** (no change needed) or a **change**, to be made in CAMPAIGN.md and in `src/campaign/story.js` /
`tutorial.js` when the corresponding step of section 8 ships.

### 7.1 Section 8 (interface)

- **8.1 Entry and flow:** consistent. Menus get 44 px targets and safe-area padding through `.screen` (5.1).
- **8.2 Star map:**
  - The bottom sheet of at most 55% and "the map redraws above the sheet" are consistent.
  - **Change:** `starmap.js` reads `matchMedia('(pointer: coarse)')`. It should use `input.touchUI` for layout and
    `input.last` for wording.
  - The sheet and the header add `--sab` / `--sat` padding.
  - "Drag does nothing" stays.
  - The 44 px disc targets are consistent.
- **8.3 and 8.4:** consistent. Buttons are at least 44 px.
- **8.5 In-battle messages:**
  - The touch ticker under the top bar, and the two-line story card that stays 12 s or until tapped, are consistent.
    The tap that dismisses the story card does nothing else (2.3.4).
  - **Change:** the ticker and story card live in the message lane (5.1). On phones only one lane item shows; a story
    line held by a higher item waits and is not cut short.
  - **Change:** the card must not cover the rail or the right column. In `phoneL` it spans the gap between the
    columns. In `phoneP` it spans the width minus the rail.
  - **Change:** `Radio` gets `setTouch(b)`, and the director (`src/campaign/director.js`) gets
    `setStoryMinMs(ms)` and `hold(b)`. Today `storyMinMs` (the 12 s touch hold) is fixed when `createDirector` runs
    (`play.js` near line 96). `GameUI` calls both setters from an `input.on` listener, so a hybrid device that
    switches input re-docks the Radio and changes the pacing from the next line. `hold(true)` pauses the current
    line's timer while the lane shows a higher item.
- **8.5 Pause menu:** consistent. **Add:** a Controls row (Confirm orders, Battery saver, Full screen) and the
  touch help paragraph (4.4).

### 7.2 Section 7.2 (tutorial presentation)

- **Change, control line:** "the touch text when `matchMedia('(pointer: coarse)')` matches" becomes "the touch text
  when the last pointer was touch or pen (`input.last`)", re-read on every render. `TutorialUI.touch` becomes a
  getter.
- **Change, collapsed touch line shows the next action only** (7.3). The full touch line stays behind the chevron.
- **Change, panel placement:** "docked at the bottom left above the command card" becomes this per-layout table.

  | Layout | Normal position | Alt position (when a highlight is under it) |
  |---|---|---|
  | `desk`, `compact` | bottom left, above the group chips (bottom edge from the chips' rect + 8 px) | the lane (5.1) |
  | `phoneL` | bottom centre between the columns, above the info strip | the lane, between the columns |
  | `phoneP` | bottom, above the info strip, left of the rail | the lane |

  The audit found two problems. On iPad, `#tutPanel.touch { bottom: 166px }` sits on top of all four chips. On phone
  landscape the panel covers the Engineer of step 3 in both positions.
- **Change, camera nudge (new rule):** if a **map ring** highlight lies under the panel in both positions, the
  tutorial pans the camera so that the ring sits at the centre of `viewRect()`, once per step.
- **Change, overlap check:** the overlap check that drives the alt position includes the group chips, the rail, the
  info strip and `#placeBar` as "never cover" rects, not only the step's highlights.
- **Change, hold-to-box gate:** `TutorialUI` sets `ui.touchOpts.holdBox = false` while steps 0 to 3 run, and true
  from step 4. Step 1 is then a pure pan, and an early resting finger cannot box.
- **Change, placement hint:** `TutorialUI` passes `placeHint(type)` to `GameUI` (2.5), from `spot()` and `freeVent()`
  in `tutorial.js` (both already exported or to be exported), so the touch ghost appears on the marked spot.
- The e2e check at phone size, which "fails on an overlap", runs at all six sizes (8.3).

### 7.3 Section 7.4 (tutorial steps): touch texts to change

**Next-action line.** On touch, the collapsed panel shows one short micro-action computed from UI state, not the
whole control line. The build steps reuse `buildState(ctx, type)` in `tutorial.js`, which already returns
`'select' | 'build' | 'pick' | 'place'` for the highlights. A new pure export `touchNow(i, ctx)` returns the key of
the current micro-action, and story.js holds the words in a new `now` field. Steps without `now` show their touch
line. `touchNow` adds `'confirm'` for the touch placement (`ui.place` set), and `'place'` stays for the case where
the ghost is not on the mark.

| Step | `now` (micro-actions, in order) |
|---|---|
| 4 Select several | `toggle`: "Tap Select (left of Army)" → `drag`: "Drag a box around them" |
| 6 More Engineers | `select`: "Tap the Yard" → `train`: "Tap the Engineer button" |
| 7 Supply | `select`: "Tap an Engineer" → `build`: "Tap Build" → `pick`: "Tap Habitat" → `confirm`: "Tap ✓" |
| 8 A flux pump | `select`: "Tap an Engineer" → `build`: "Tap Build" → `pick`: "Tap Flux Pump" → `confirm`: "Tap ✓" |
| 9 Barracks | `select`: "Tap an Engineer" → `build`: "Tap Build" → `pick`: "Tap Barracks" → `confirm`: "Tap ✓" |
| 10 Pump crew | `select`: "Box three Engineers" → `order`: "Tap the pump" |
| 11 Riflemen | `select`: "Tap the Barracks" → `train`: "Tap the Rifleman button" |
| 13 Save the squad | `save`: "Tap chip 1" → `clear`: "Tap Clear" → `recall`: "Tap chip 1 again" |
| 15 Repair | `select`: "Tap an Engineer" → `arm`: "Tap Repair" → `order`: "Tap the building" |
| 16 Attack-move | `recall`: "Tap chip 1" → `arm`: "Tap Attack" → `order`: "Tap the nest on the minimap" |

Each micro-action is at most about 30 characters, which fits the 470 px `phoneL` line at 15 px. The highlight of
each step already follows the same states.

**Step texts.** Varga's instruction (`text`) is shown on touch too, so the steps that name mouse actions get a
`textTouch` field in `story.js` `TUTORIAL` and in the `LOCAL_TEXT` fallback of `tutorial.js` (that fallback went on
2026-12-28: `story.js` is the only table); `TutorialUI` uses it when `input.last !== 'mouse'`.

| Step | Field | Today | New touch text | Why |
|---|---|---|---|---|
| 2 The minimap | `textTouch` | "…Click it to jump there. Then jump back…" | "The minimap shows the whole yard. Tap it to jump there. Then jump back to the Command Yard." | mouse word |
| 4 Select several | `touch` | "Tap Select in the top bar, then drag a box." | "Tap Select, then drag a box around them." Highlight `#boxBtn` (now on the rail; same id). `extra` on touch: "Or hold the ground until the ring fills, then drag." | the button moved; teaches hold-to-box, which turns on at this step |
| 6 More Engineers | `doneTouch` | (mouse only) "With the Yard selected, right-click an ore node…" | "With the Yard selected, tap an ore node. New Engineers will go straight to work." | right-click on touch |
| 7 Supply | `touch` | "Tap an Engineer, tap Build, tap Habitat, tap the marked spot." | "Tap an Engineer, tap Build, tap Habitat, then tap ✓." | the placement flow (2.5); the ghost appears on the mark |
| 8 A flux pump | `touch` | "Engineer, Build, Flux Pump, tap the vent." | "Engineer, Build, Flux Pump, then tap ✓. It snaps to the vent." | same |
| 9 Barracks | `touch` | "Engineer, Build, Barracks, tap the marked spot." | "Engineer, Build, Barracks, then tap ✓." | same |
| 10 Pump crew | `touch` | "Select three, tap the pump." | unchanged | works once the tap intent (3.1) is in; **broken today** |
| 11 Riflemen | `doneTouch` | (mouse only) "Right-click the ground with the Barracks selected…" | "Tap the ground with the Barracks selected to set where new soldiers gather." | right-click on touch |
| 12 Select a whole squad | `touch` | "Tap Select, then drag a box around them." | "Double-tap a Rifleman." (same as the mouse line; double tap already works on touch). Keep the box as `extra`: "Or hold the ground and drag a box." | shorter, teaches a new skill |
| 13 Save the squad | `touch`, `textTouch` | "Tap group chip 1, tap empty ground, tap chip 1 again." / "…so one key brings them back." | "Tap group chip 1, tap Clear, then tap chip 1 again." Highlight chip 1, then `#clearBtn`. Text: "Save them as group 1, so one tap brings them back." | "tap empty ground" moves the squad on touch |
| 14 Defend | `textTouch` | "Right-click the ground to move your Riflemen…" | "Tap the ground to move your Riflemen between the bridge and the Command Yard. They fire at anything in range." | mouse word |
| 15 Repair | `textTouch` | "Engineers repair. Select one, press R, then click the damaged building." | "Engineers repair. Select one, tap Repair, then tap the damaged building." | mouse words |
| 16 Attack-move | `touch` | "Tap chip 1, tap Attack, tap the nest on the minimap." | unchanged | works |

The step tests (7.3, `tutorial.js`) need no change. Step 13 still checks `ctx.used.group1recall`. Step 6 completes by
touch because a tap on the Yard now always selects it (3.1); the e2e run checks this (8.3 step 13).

### 7.4 Section 7.6 (tips): touch variants

Touch texts never say "right" for a place: the rail is "the rail".

| Tip | Today's touch text | New touch text |
|---|---|---|
| `idle` | "Idle Engineer. Tap it and send it to mine." | "Idle Engineer. Tap Idle on the rail to find it, then tap an ore node." |
| `alert` | "Tap the alert at the top to jump there." (cannot work: `#alerts` has `pointer-events: none` and alerts fade in 2.6 s) | "Tap Alert (!) on the rail to jump to the latest alert." |
| `touch` | "Use the Select button to drag a box, and the Attack button to attack-move. The minimap takes orders too." | "Hold the ground and drag to select several. Hold a unit to see its details. Attack, then tap the minimap, sends an army across the map." |
| `repair` | (mouse only) "Engineers repair. Right-click a damaged building or Walker." | touch: "Engineers repair. Select one, tap Repair, then the building or Walker." |
| `amove` | (mouse only) "Attack-move (A) fights everything on the way…" | touch: "Attack-move fights everything on the way. Tap Attack, then the target point. A plain tap walks past enemies." |
| `double` | (mouse only) "Double-click a unit…" | touch: "Double-tap a unit to select every unit of that type on screen." |
| `groups` | "Tap a group chip to save your selection." | unchanged |
| new `army` | | touch only, battle start in the second campaign battle: "Army on the rail selects every soldier you have. Tap it twice to jump to them." |

**Choosing the variant per tip.** Today `createTips({ touch })` is given one flag at battle start (`campaign.js`).
Change the tips API so the caller passes the flag when a tip is shown: `tips.text(id, touch)` (or the tip object
carries both `text` and `touch` and `campaign.js` picks with `input.last !== 'mouse'` at show time). The constructor
flag goes away.

---

## 8. Implementation plan

The steps are ordered so each can ship on its own and keeps `tools/check.sh` green. Other engineers are working in
`src/client/campaign.js`, `starmap.js`, `comms.js`, `tutorial-ui.js` and `public/` right now. Steps that touch those
files (2, 5, 7, 9) should be scheduled with them, and the `index.html` and `style.css` edits should be kept in clearly
marked blocks (`/* ---- touch ---- */`) to ease merging.

### 8.1 Steps

**Step 1: Viewport hygiene** (`style.css`, `index.html`, `main.js`, `play.js`)

1. Add the `--sa*` variables and apply them to every fixed HUD element and `.screen` (5.1). Change `#game` to `100dvh`.
2. Add the touch-action, callout, user-drag, tap-highlight, text-size-adjust and overscroll rules (6.2).
3. Add the `gesturestart/change/end` prevention during battle (in `startUI` in `main.js`, removed on quit).
4. Scale `ctrlKey` wheel zoom by `deltaY` (6.2). Plain wheel unchanged.
5. Add `GameUI.viewRect()` (today's constants when `!touchUI`) and use it in `centerOn`, `drawMarks` and
   `tutorialContext`. Measure on the first visible frame. Keep the centre on resize (5.6).

Ships alone: the desktop is unchanged, and iOS stops page zoom and notch overlap.

**Step 2: Input mode** (new `src/client/input-mode.js`; `main.js`, `play.js`, `tutorial-ui.js`, `campaign.js`,
`starmap.js`)

- Add `initInputMode()` in `main.js` at boot, and `layoutClass()`.
- Replace every `matchMedia('(pointer: coarse)')`. Use `input.last === 'mouse'` for the edge-scroll guard.
- Set `html.touchui`, `html.kbd` and `data-input`. Hide hotkey labels with CSS only.
- `#boxBtn` visibility follows `touchUI`.
- Initial zoom from `layoutClass()` (5.6).

**Step 3: Gestures and picking** (new `src/client/gestures.js`, `src/client/picking.js`; `play.js`)

- `gestures.js` is a pure state machine (2.3). It has no DOM and no timers, and time is passed in:

  ```js
  export const G = { SLOP: { touch: 10, pen: 6, ghost: 4 }, HOLD_MS: 450, INSPECT_MS: 350, HOLD_FEEDBACK_MS: 150,
    DOUBLE_MS: 300, DOUBLE_PX: 30, TWO_TAP_MS: 250 };
  export function createGestures(cfg = G) {
    return {
      down({ id, x, y, t, type, holdAs, on, boxNow }),  // holdAs 'none'|'box'|'hold'|'card'|'inspect'; on 'map'|'ghost'
      move({ id, x, y, t }), up({ id, x, y, t }), cancel(t), tick(t),
      state(),  // 'idle' | 'pending' | 'held' | 'pan' | 'box' | 'inspect' | 'ghost' | 'pinch'
    };  // each method returns an array of events:
  }
  // { k:'tap', x, y, n } · { k:'panStart' } { k:'pan', dx, dy } { k:'panEnd' }
  // { k:'holdFeedback', x, y, f, label: 'box'|'info' } · { k:'held', x, y }
  // { k:'boxStart', x, y } { k:'box', x0, y0, x1, y1 } { k:'boxEnd', x0, y0, x1, y1 } · { k:'card', x, y }
  // { k:'inspect', x, y } { k:'inspectEnd' } · { k:'ghostStart', x, y } { k:'ghost', x, y } { k:'ghostEnd' }
  // { k:'pinchStart', mx, my, d } { k:'pinch', mx, my, d } { k:'pinchEnd' } · { k:'twoTap', x, y } · { k:'cancel' }
  ```

- `picking.js` has three pure functions:
  - `rankPick(cands, ctx)` (2.4). Each candidate is `{ id, kind: 'unit' | 'building' | 'resource', rel: 'own' |
    'ally' | 'enemy' | 'neutral', exact, d, r, intent }`, where `intent` is the `tapIntent` result for it (used to
    drop slop-only selects while units are selected).
  - `tapIntent(sel, target, ctx)` (3.1). It returns `'select' | 'order' | 'none'`, from plain flags (`hasWorkers`,
    `hasCombat`, `canHitTarget`, `targetCrewRoom`, `targetUnfinished`, `stayBuilders`, `targetGatherable`).
  - `tapHint(sel, ctx)` (4.4): the standing hint line.
- **`play.js`:**
  - Replace `onTouch` with `onPointer(e, phase)` (6.3), which checks `overlayOpen()` first (2.3.4), computes
    `holdAsAt()` (2.3) and feeds `createGestures`. Call `gestures.tick(now)` at the top of `frame()`.
  - Map the events to actions:
    - tap: placement → move the ghost; armed mode → `modeClick`; else `tapIntent`, then `setSelection` (with the
      pick flash) or `smartAt`.
    - n = 2: `selectSameType`.
    - pan and pinch: camera.
    - box: `boxSelect` with `add = queue` and the touch empty-box rule (2.3.1).
    - inspect: `hud.inspect(e, x, y)`; card: `hud.holdCard(e, x, y)`.
    - twoTap: `clear()`.
    - cancel: drop box and pending state.
  - `pick(sx, sy, kind)` gathers candidates for `rankPick`.
  - Draw the hold feedback ring and its label on the canvas, as `drawMarks` does.
  - The minimap gets Pointer Events for touch and pen, with no hold behaviour.
- `boxBtn` keeps working, as `boxNow`.

**Step 4: Action rail, mode bar, Clear, Queue, chat button** (`index.html`, `style.css`, `hud.js`, `play.js`,
`main.js`)

- Add `#rail` with the six buttons, icons and labels (5.1), and move `#boxBtn` into it (same id).
- Add the `GameUI` methods:
  - `selectArmy()` (F2 on the keyboard, a second call within `PAIR_MS` centres).
  - `jumpAlertOrHome()` (Space keeps the alert-only behaviour; Backspace goes home).
  - `clear()` with its own order (3.3); never `hud.hotkey('Escape')`.
  - `this.queue`, which `commandAt`, `modeClick`, `boxSelect`, the group chips (add) and the train button read as
    `shift || this.queue`, and the Queue switch-off rules.
- Add `#modeBar`, including the Queue line. Make a card press while its mode is armed disarm it, for non-mouse
  presses only.
- Add the delegated card listener (4.2), with `lastPressType`, deferred rebuilds and the two-tap guard state kept in
  `Hud` (3.4). Add the Surrender confirm.
- Add `#chatBtn` for online sessions (`main.js` shows it and binds it to `openChat`).
- `Hud.updateRail()` runs from `frame()` at the HUD rate (120 ms): the idle count, the alert dot, the Clear label.
- `render.js`: waypoint numbers on `touchUI`.

**Step 5: Information without hover** (`hud.js`, `style.css`, `index.html`; new `src/client/coach.js`)

- Show costs on button faces (4.2), and the lock glyph.
- Add the hold tooltip on `.cmd` for non-mouse pointers through the delegated listener. Suppress the click after a
  hold. Move `showTip` to `pointermove` with mouse only, and hide the tip on non-mouse `pointerdown`.
- Use input-aware tooltip text.
- Factor out `entityCardHTML(e)` and add `#inspect` with `Hud.inspect(e, sx, sy)`, `Hud.holdCard(e, sx, sy)` and
  `Hud.uninspect()`. Overlay registry for 2.3.4 (`GameUI.overlayOpen()` / `closeOverlays()`).
- Add the tablet selection-icon hold menu and 44 px queue items on `touchUI`.
- Add the input-aware empty hint, the standing tap hint, and the pause-menu help paragraphs.
- Top bar items become tappable for explanations; the clock shows the objective.
- Add the coach marks (4.5).

**Step 6: Touch placement** (`play.js`, `hud.js`, `card.js`, `index.html`, `style.css`)

- Add `this.place`, `#placeBar` with `#placeOk` / `#placeCancel`, and `opts.placeHint` (2.5). The last valid spot is
  remembered per type.
- Factor `ghostAtTile(type, tx, ty)` out of `ghostAt`, with the free-vent snap.
- Ghost drag uses `on: 'ghost'` in the gesture `down`; no hold during placement.
- `cardSlots` returns only ✓ (13) and ✕ (14) during a touch placement.
- Queue keeps the mode and advances to the next spot.
- `frame()` passes `place` to the renderer as `ghost` for touch placements. Add a red outline when the whole ghost
  is invalid.

**Step 7: Layouts and the message lane** (`style.css`, `hud.js`, `tutorial-ui.js`, `comms.js`, new
`src/client/lane.js`)

- Add `desk`, `compact`, `phoneL` and `phoneP` under `html.touchui` (1.2, 5.2–5.5). Keep today's 900, 600 and 480
  px rules for the mouse layout.
- Add `.cmd.empty { display: none }` and the flowing grids on phones; the narrow-phone card. Chips 52x44. Rail
  placement, tint and divider per layout; the ⋯ popover.
- Add the info strip `#strip` (child of `#hud`; `Hud.updateStrip`, sharing the panel's signature check) and the ⓘ
  sheet.
- Add `#lane` and `lane.js`; make the mode bar, Radio ticker and story card, tip slot, alerts, coach marks, objective
  and tutorial alt position ask the lane (5.1). Alerts with a location become tappable: `Hud.message(text, kind, at)`
  gains an optional world point, passed in `play.js` `handleEvents` for `attacked` and `built`.
- Tutorial panel placement per layout, from rects. Add the camera nudge, the never-cover rects, the hold-to-box gate
  and `placeHint` (7.2).
- Add `Radio.setTouch()` and the director setters `setStoryMinMs()` and `hold()` (7.1).
- Add the portrait hint.
- Make menu and screen controls 44 px on `touchUI`. The audit list: home links 16 px tall, dropdowns 35 px, speed
  buttons 38 px, the tutorial chevron 32 px. On phone landscape the skirmish Start button goes into a sticky footer
  of the screen card, so it is never below the fold.

**Step 8: Platform** (`audio.js`, `main.js`, `play.js`, `index.html`, `server.js`, `build.mjs`, new
`scripts/icons.mjs`, new `public/manifest.webmanifest` and icons, `about.html`)

- Audio unlock and suspend (6.4). Auto-pause on hidden for local sessions (6.5).
- The dpr pixel cap and the phone cap (6.6). The battery saver and Confirm orders settings in a new pause-menu
  Controls row, stored in `rift.touch.v1`.
- `gesturechange` trackpad zoom with the double-zoom guard (6.2).
- Fullscreen (6.7). The manifest, the meta tags, the PNG icons and their script, the MIME type, and the build file
  list.
- The How to play section.

**Step 9: Texts and docs** (`src/campaign/story.js`, `src/campaign/tutorial.js` `LOCAL_TEXT`, docs)

- Add the touch variants of step texts (`textTouch`), done tips (`doneTouch`), next-action words (`now`) and tips
  (7.3, 7.4). Add `touchNow(i, ctx)` to `tutorial.js`. `TutorialUI` picks `touch` / `mouse` per render.
- Change the tips API to pick the variant per tip at show time (7.4).
- **Docs:**
  - `REQUIREMENTS.md` U4: extend it to "…box select by hold or toggle, a placement ghost with confirm, deselect and
    cancel controls, the action rail, hold for info, safe areas; playable on phones in landscape and portrait and
    on tablets".
  - `CAMPAIGN.md`: the changes listed in 7.1–7.4.
  - `TEST_PLAN.md`: item 3 points to 8.3 and 8.4 here.
  - `DESIGN.md`: the client input line names `gestures.js`, `picking.js`, `input-mode.js`, `lane.js` and `coach.js`.
  - `BACKLOG.md`: remove "not yet tested on real phones" once 8.4 has been run.

### 8.2 Node tests (run by `npm test`, so in CI)

**`test/gestures.test.js`** drives `createGestures` with synthetic times and points:

1. Down, then up after 200 ms and 9 px gives `tap n=1`. An 11 px move at 100 ms gives `panStart` and `pan`. The up
   gives `panEnd` and no tap.
2. Two taps 250 ms and 20 px apart give `n=2`. At 400 ms apart, or 40 px apart, they give `n=1`.
3. With `holdAs 'box'`: `tick(449)` gives no `boxStart`. `tick(450)` gives `boxStart`. A move past the slop gives
   `box`. The up gives `boxEnd`.
4. With `holdAs 'inspect'`: `tick(350)` gives `inspect`. Moves give further `inspect` events. The up gives
   `inspectEnd`, with no tap and no box.
5. With `holdAs 'box'`, a move past the slop **after** the hold fired resizes the box. It is not a pan.
6. With `holdAs 'none'` (mode armed or placement): an up at 900 ms without moving gives `tap`, and no hold event
   ever fires.
7. With `boxNow`: `boxStart` comes on down, and a move gives `box`.
8. A second finger while pending gives `pinchStart`, and no tap when the fingers lift. A second finger during a box
   gives `cancel` and `pinchStart`.
9. After the pinch, lifting one finger and moving the other gives `pan` (rebased), never a tap or a box.
10. Two fingers down and up within 250 ms, both inside the slop, give `twoTap`. At 300 ms they give no `twoTap`.
11. `cancel()` during a box gives `cancel` and no `boxEnd`. A later down starts fresh.
12. A pen uses a 6 px slop. On a ghost, a 4 px move gives `ghostStart`, and the up gives `ghostEnd` with no tap.
13. A third finger is ignored. The pinch continues on the first two.
14. `holdFeedback` events start at 150 ms with `f` rising from 0 to 1 by 450 ms (350 ms for `inspect`), carrying the
    label.
15. **Slow tap:** with `holdAs 'box'`, down, `tick(600)` (box started), up 5 px away gives `tap n=1` and no `boxEnd`.
16. **Rest, then drag:** with `holdAs 'box'`, a 300 ms rest and then a 40 px move gives `panStart`, not `boxStart`.
17. **Held, then move:** with `holdAs 'hold'`, `tick(450)` gives `held`; a move past the slop gives `boxStart` at the
    down point and `box`; the up gives `boxEnd` and no `card`.
18. **Held, then lift:** with `holdAs 'hold'`, `tick(450)` then an up inside the slop gives `card` and no tap.
19. With `holdAs 'card'`, `tick(450)` gives `card`; later moves and the up give nothing.

**`test/picking.test.js`:**

- **`rankPick`:**
  - An exact hit on a structure beats a slop hit on a unit.
  - With no selection, an own worker 18 px away beats an enemy unit 12 px away.
  - With own riflemen selected, an enemy within slop beats an own unit nearer.
  - With own riflemen selected, a tap 15 px from an own rifleman on open ground returns no candidate (so the tap
    moves the group); an exact hit on that rifleman returns it.
  - Resources lose to the structure on top of them.
  - Fogged entities are absent.
- **`tapIntent`:** every row of the table in 3.1. This includes:
  - workers plus an own extractor with room gives `order`; with a full extractor, `select` (step 10);
  - carrying workers plus the own hub gives `select` (step 6);
  - workers plus a damaged own Barracks gives `select`;
  - Forge stay-builders plus an own unfinished structure gives `order`; riflemen plus the same gives `select`;
  - workers only plus an enemy gives `select`, and structures only plus an enemy gives `select`.
- **`tapHint`:** riflemen, Engineers, a Barracks and an empty selection each give the expected line.

**`test/input-mode.test.js`:** a fake `window`, with `addEventListener`, `matchMedia` and `documentElement`.

- `pointerdown` touch sets `last` and `touchUI`.
- A mouse move over 4 px switches `last` back to `mouse`.
- `keydown` in an INPUT does not set `keyboard`.
- Listeners fire once per change.
- `layoutClass()` returns `'mouse'` without the touch UI, whatever the size, and the four classes with it.

**`test/card-slots.test.js`:**

- Extract the slot logic of `Hud.buildCard` into a pure `cardSlots(game, seat, sel, sub, place)` in
  `src/client/card.js`, without icons. `buildCard` adds the icons.
- For every faction, assert that a worker selection, the build submenu, every production structure (with research),
  an unfinished structure and a touch placement each yield at most 9 non-empty slots (5.4). The placement yields
  exactly slots 13 and 14.

**`test/lane.test.js`:** `arbitrate` shows exactly one item on phones, in priority order; a held story item comes back
when the mode bar goes; alerts on phones never show in the lane but set the dot flag; on tablets the mode bar
replaces the story line and alerts stack below.

**`test/coach.test.js`:** the three marks come in order, at most one per 20 s, never in the first 10 s, never in a
campaign battle, and a seen mark never returns.

**`test/tutorial.test.js` (extend):**

- Every step that has `done` and is shown on touch has `doneTouch`. Every step whose `text` matches the mouse-word
  pattern has `textTouch`.
- `touchNow(i, ctx)` returns a key that exists in that step's `now` for each `buildState`, and `'confirm'` when
  `ui.place` is set.
- A lint over every touch text (`touch`, `textTouch`, `doneTouch`, `now` in `LOCAL_TEXT` and `story.js`
  `TUTORIAL`/`TIPS`) rejects `/\bclick|right-click|Shift|\bpress\b|\bkeys?\b/i`, and rejects "on the right" (use
  "on the rail").

### 8.3 Headless-Chrome touch e2e (`scripts/e2e.mjs`, `npm run e2e`, not in CI)

**Helpers.** These go next to the existing touch emulation steps:

```js
async function touch(type, pts) { await chrome.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i, radiusX: 4, radiusY: 4 })) }); }
const tap = async (x, y) => { await touch('touchStart', [[x, y]]); await sleep(60); await touch('touchEnd', []); };
const hold = async (x, y, ms = 550) => { await touch('touchStart', [[x, y]]); await sleep(ms); };
async function drag(path, ms = 300) { /* touchStart at path[0], touchMove through the points over ms, touchEnd */ }
async function pinch(cx, cy, d0, d1) { /* two points, touchMove in 8 steps, then touchEnd and touchCancel */ }
```

**Devices.** Use `Emulation.setDeviceMetricsOverride` (mobile, `deviceScaleFactor` 2 or 3) and
`Emulation.setTouchEmulationEnabled({ enabled: true, maxTouchPoints: 5 })` for these sizes:

- phone landscape 844x390
- phone portrait 390x844
- small phone portrait 375x667 (narrow card, rail row plus ⋯)
- iPad landscape 1180x820
- iPad portrait 820x1180
- a small phone landscape at 667x320

To simulate a notch, inject `:root { --sal: 47px; --sar: 47px; --sab: 21px }` in landscape and
`--sat: 47px; --sab: 34px` in portrait. If `Emulation.setSafeAreaInsetsOverride` exists in the Chrome in use, use it
instead.

**Desktop guard.** One extra run without touch emulation at 1280x600 (mouse only): `html.touchui` is absent, and the
`#bottom`, `#card` and `#groups` rects equal those recorded from today's build.

**Steps per device.** Use the `#debug` hooks, with the enemy computer player off and ore topped up as the audit did:

1. **Targets:** every visible `button`, `.cmd`, `.grp`, `select` and `a` in `#hud` and in the visible screen is at
   least 44x44 (40x44 for card buttons under 380 px wide), by bounding rect or padded hit area. This includes
   `#chatBtn` in an online session (use a local room through the debug hooks) and `#placeOk`.
2. **No overlap:** the rects of `#topbar`, `#bottom` children (or the phone columns and dock), `#groups`, `#rail`,
   `#strip`, `#tutPanel`, `#lane` and every visible lane item (`#modeBar`, `#radioTicker`, the story card,
   `#commsStack`, `#alerts`), `#objective`, `#placeBar` and `#inspect` do not overlap pairwise, with a mode armed,
   a placement up and a story line forced in turn. Every rect lies inside the injected safe area. On phones at most
   one lane item is visible.
3. **Clear map:** the area of `viewRect()` is at least 55% of the window on phones and 70% on tablets.
4. **Select:** with nothing selected, tap a worker at an offset of 1.5 × its drawn radius, and it is selected.
5. **Box:** hold the ground for 550 ms, then drag around four workers, and all four are selected. A plain drag pans:
   `cam` changed and the selection is unchanged. A 300 ms rest then drag pans. Hold on an own worker at the ore line
   and drag: a box, no card.
6. **Order:** with workers selected, tap ore. Each worker has a `gather` order and a click marker event is drawn. A
   slow tap (600 ms) on the ground with riflemen selected gives a move order.
7. **Inspect:** with riflemen selected, hold an enemy. `#inspect` is visible and the riflemen's orders are unchanged.
   The next tap on the ground closes it and gives no order.
8. **Hold card:** with Engineers selected, hold a damaged own structure and lift: the card shows Repair; tapping it
   gives repair orders. A plain tap on the structure selects it.
9. **Placement:**
   - Tap Build, then Habitat. A ghost is visible (`ui.place`) and inside `viewRect()`. The card shows only ✓ and ✕.
   - Pan by dragging elsewhere: no structure is placed. Hold elsewhere: no box, the builders stay selected.
   - Drag the ghost by 3 tiles, then tap ✓: a Habitat site exists at the new tiles.
   - Try ✓ on an invalid spot: no site, and a warning.
10. **Modes and Queue:** tap Attack, then tap Attack again, and the mode is null. Tap Attack, then ✕ on `#modeBar`,
    and the mode is null. A two-finger tap clears the selection. Turn Queue on: the mode bar shows the Queue line;
    after 10 s idle Queue is off. With Queue on, tap filled chip 1: the selection is added to group 1.
11. **Clear never cancels:** select an unfinished structure, tap Clear: the structure still exists and is
    deselected.
12. **Card hold:** hold the Engineer button for 600 ms while ore ticks (forcing a card rebuild). `#tip` is visible
    and the hub queue length is unchanged. A tap queues one. With Queue on, a tap queues five.
13. **Rail:**
    - Idle selects an idle worker and centres on it.
    - Alert centres on a forced `attacked` event (inject it through the session).
    - Army selects every non-worker.
14. **Rotate:** swap the metrics. The layout class changes, the world point at the view centre stays within 1 tile,
    and steps 1 and 2 pass again.
15. **Tutorial:** walk steps 1–16 as the existing phone check does, at all six sizes. The panel never overlaps a
    highlight rect, the chips, the rail, the strip or `#placeBar`. Then play steps 3, 4, 6, 7, 10, 13 and 15 **by
    touch** (tap, Select box, tap the Yard with mining Engineers selected, placement with ✓ on the mark without a
    drag, workers onto the pump, chip with Clear, Repair) and check that each step completes. The collapsed line
    never exceeds one line.
16. **Pinch last.** The audit found that once an emulated pinch has happened, Chrome may stop delivering touches to
    the page. Run the pinch check at the end of each device run, finish with `touchEnd` and `touchCancel`, and open a
    fresh target for the next device.

Screenshots of each step go to the e2e output directory, as today.

### 8.4 Real-device checklist (manual, in TEST_PLAN.md)

These depend on iOS versions and cannot be emulated:

- **iPhone in Safari:**
  - landscape with the notch on each side (rotate both ways)
  - portrait with the Dynamic Island; an iPhone SE or mini (375 px wide)
  - the iOS 26 compact tab bar
  - Low Power Mode (30 fps)
  - the silent switch
  - an incoming call during a box drag (`pointercancel`)
  - pinching the HUD does not zoom the page; a finger pinch on the map zooms once (not doubled by `gesturechange`)
  - long-press shows no callout
  - online chat through the chat button with the keyboard up
- **iPhone from the home screen:** the standalone window, the status bar style, and the safe areas.
- **iPad:**
  - landscape and portrait
  - a Stage Manager window resized during play
  - Split View at 1/3 width (`phoneP` layout)
  - Magic Keyboard trackpad: hover, two-finger click as a right click, pinch to zoom (once, smooth), hotkeys and
    their labels appearing, B then H with a finger last uses the touch placement
  - Apple Pencil taps and holds
  - fullscreen from the menu
- **Android Chrome phone:** landscape and portrait, an installed app forced to landscape, and the keyboard opening
  for chat not resizing the canvas.
- **Windows touch laptop:** mouse and finger in the same battle. The wording switches, and the rail stays.

---

## 9. Open questions

1. **Hold timing on real hands.** `HOLD_MS` 450 / `INSPECT_MS` 350 are estimates. They should be checked on an
   iPhone and an iPad with two or three players (8.4); the constants are in one place.
2. **Phone portrait at 375x667.** The map is about 375 x 290 there. If it feels too small in playtests, the next
   step is a collapsible dock (minimap hidden behind a button) rather than smaller targets.
3. **Coach marks in online games.** They are shown in the first non-campaign touch battle, which may be an online
   match where a bubble is a distraction. Alternative: only in skirmish against the computer.
4. **Director hold.** Pausing a story line's timer while a higher lane item shows (7.1) changes `director.js`
   pacing on phones. The campaign owners should confirm that a held line may run late rather than be dropped to the
   log.
5. **Extractor capacity.** `targetCrewRoom` needs the extractor's crew limit; if the simulation has no explicit
   limit, the client treats every finished own extractor as crewable (order) and this row simplifies.

---

## Appendix A. Review points rejected or changed

Revision 2 accepts nearly every point of the player and engineering reviews. These were rejected, or accepted only
in part:

1. **An opt-in setting for a minimap hold-to-order fast path** (player 4). Rejected. Minimap orders through an armed
   Move or Attack cost one extra tap, are taught by step 16, and never fire by accident. Another setting would add
   a mode the player can forget is on, and tests for it, for little gain.
2. **"An empty box wipes the army selection"** (player 3). The claim is not quite right: today `boxSelect` returns
   early for an empty box and keeps the selection. What does happen is that a structures-only box replaces the army
   selection; 2.3.1 now blocks that on touch while units are selected. The other fixes of that point (450 ms box
   hold, slow tiny box = tap, tutorial gate, test) are in.
3. **"The camera starts at zoom 32 on every device"** (player 12). Not quite: `play.js` already starts at 24 below
   700 px width, so phone portrait is covered. Phone landscape (844 px) was not; 5.6 now keys the zoom on the layout
   class.
4. **"Reduce alerts to the red dot on !"** (player 8), applied to all alerts. Changed: location alerts become the dot
   on phones, but failures of the player's own action ("Not enough ore", "Cannot build there") are direct feedback
   to a tap and must be seen, so they go to the info strip (phones) or the lane (tablets) (3.2).
5. **Only enemy and neutral entities scrub the info card** (player 2) versus enemy and allied (engineer 3). Chosen:
   enemy and allied units and structures scrub. Neutral resources use the hold-and-lift card instead, because ore
   nodes sit in the middle of the mining Engineers, where boxes start.
6. **A 4-column, 3-row card below 380 px** (player 12, first option). Not chosen: the second option (narrower
   40x44 buttons in the same 5-column, 2-row grid) keeps the dock short on a 548 px-high screen and keeps the slot
   order identical to wider phones. 40 px wide with a 44 px height and padded hit areas is a small, deliberate
   exception to the 44x44 goal (1.1 item 6).
7. **"Two-finger tap" as the only "clear" shown in the empty hint** (implied by player 10). The hint stays about
   selecting (the first thing a new player needs); two fingers are taught by coach mark 3 and the pause help.
8. **Keeping the director's touch pacing fixed and documenting it** (engineer 12, first option). Not chosen: a setter
   is a few lines in `director.js` and makes hybrid devices consistent, so 7.1 adds `setStoryMinMs()`.

---

## Appendix B. Implementation notes

### Stage 1: steps 1 to 3 of 8.1

Done: the safe-area variables on every fixed HUD element that exists today and on `.screen` / `.confirm` / the
campaign screens, `100dvh`, the 6.2 touch-action, callout, user-drag, tap-highlight, text-size-adjust and
overscroll rules (a `/* ---- touch ---- */` block at the end of `style.css`), the page pinch block, `ctrlKey` wheel
scaling, `GameUI.viewRect()` (used by `centerOn`, `drawMarks` and `tutorialContext`), keep-the-centre on resize and
rotation, `input-mode.js` (`input`, `initInputMode`, `layoutClass`, plus the pure `clearRect` behind `viewRect`),
`html.touchui` / `html.kbd` / `data-input`, CSS-only hidden hotkey labels, the initial zoom, `gestures.js`,
`picking.js` (`rankPick`, `tapIntent`, `tapHint`, `HIT`) and `GameUI.onPointer` for touch and pen on the canvas and
the minimap. Node tests: `test/gestures.test.js`, `test/picking.test.js`, `test/input-mode.test.js`. The e2e run has a
desktop guard (1280x600, no `touchui`, `#bottom`/`#card`/`#groups` rects as before) and a phone landscape touch run
(safe areas, tap with slop, pan, hold-to-box, rest then drag, tap on ore, double tap, two-finger tap, pinch).

Choices made while implementing, where this document left room:

- **Initial `input.last`.** Before any pointer event, a device whose primary pointer is coarse starts as `touch`,
  so a phone shows touch wording from the first screen. Events correct it as described in 1.3.
- **Edge scrolling** needs `input.last === 'mouse'` **and** `(any-pointer: fine)`. With only the first test,
  headless Chrome (which reports `pointer: none`) edge-scrolled from a stale mouse position; real desktops and an
  iPad with a trackpad match `any-pointer: fine`.
- **`ctrlKey` wheel.** Only small pixel deltas (`deltaMode` 0, `|deltaY| < 50`, a trackpad pinch) are scaled.
  Ctrl plus a mouse wheel notch (deltaY around 100) keeps the old ×1.12 step, so desktop mouse zoom is unchanged.
- **Keep the centre on resize** applies only with the touch UI; a desktop window resize behaves as before.
- **The gesture listeners for iOS** (`gesturestart/change/end`) are registered in `GameUI.bind()` and removed by
  `destroy()`, which covers every way out of a battle.
- **`tapIntent` with no target.** Producers selected: rally (order). Own units: move (order). Anything else selected
  (a Habitat, an inspected enemy): the tap deselects (`'select'` with no target). Nothing selected: `'none'`.
- **Extractor crew (9, question 5).** The simulation has no crew limit (workers queue at the pump), so
  `targetCrewRoom` is true for every finished own extractor on a vent.
- **Double tap** selects the same type only on an own unit, or on an own entity a tap would select; a second tap on
  a pump with workers selected stays a crew order.
- **Until step 5 lands** (superseded by stage 2; no `Hud.inspect` / `Hud.holdCard` yet): a hold on an enemy or ally does not fire
  (`holdAs 'none'`, so a resting finger is a tap), and a hold and lift on an own entity falls back to a tap. The
  `card`, `inspect` and `inspectEnd` events already call those methods when they exist.
- **`GameUI.clear()`** exists with the 3.3 order for what exists today (overlay hook, armed mode, build submenu,
  selection); the two-finger tap calls it. Step 4 adds the placement and Queue.
- Not done in this stage: edge scroll while dragging a box (2.1 `EDGE_PX`), palm and edge rejection (3.7), the
  `visualViewport` resize filter (5.6), `touchOpts.holdBox = false` in the tutorial (7.2, step 7).

### Stage 2: steps 4 to 6 of 8.1

Done:

- **Step 4.** `#rail` (Select, Army, Idle with its count badge, Alert with a 15 s dot, Queue, Clear with the
  3.3 label: Close / Cancel / Back / Queue off / Clear). `GameUI.clear()` order: overlay, placement, armed mode,
  build submenu, Queue, selection; it never cancels anything in the simulation. `#modeBar` (the armed mode's
  `tapHint`, ` · Queue`, ✕ `#modeX`), Queue on taps (`commandAt`, `modeClick`, build, train ×5, chips add to a
  group with "Group n: +k"), Queue off on a new selection, on Clear and after `queueIdleMs` (10 s) without input.
  A second tap on the armed mode's button disarms it (touch only; a desktop A, A still re-arms). The command card
  is one delegated listener in `Hud.bindCard` and is not rebuilt while a press is in progress (and for 350 ms
  after), so a tap's click lands on the button it started on. `#chatBtn` in online games. Waypoint numbers
  (`renderer` `wpNums`) and paths while Queue is on. F2 (Army) and Backspace (Alert / home) are new desktop keys
  that did nothing before.
- **Step 5.** Costs on the card faces (`.cost .or/.fx`, red when short; flux hidden in buttons under 48 px by a
  container query), 🔒 for missing tech, a hold on a card button shows the tooltip (no press, kept 2 s after the
  release, the next tap outside closes it and is consumed), guarded buttons (Cancel construction, Cancel last)
  need two taps within 2 s on touch. `#inspect`: the info card (enemy, ally, neutral: held, scrubbable, 1.5 s after
  the release) and the hold card (own entity: "A tap here: X" plus `holdActions` buttons, 6 s).
  Overlay registry: `Hud.overlayOpen()` / `closeOverlays()` / `inOverlay()`, a window capture `pointerdown` closes
  them and swallows that touch and its click. Icon menu `#selMenu` (hold a portrait: Only this type / Remove this
  type). The panel's tap hint line. Coach marks (`coach.js`, `rift.touch.v1`), skirmish only: not online, not in a
  campaign battle or the tutorial, not for spectators. Mark 1 is learnt by a hold-box, 2 by any hold card, 3 by the
  two-finger tap or Clear. Top-bar items explain themselves on a tap (touch UI only). Surrender asks first.
- **Step 6.** Touch placement: Build then a structure (pressed by a non-mouse pointer) starts `ui.place` with the
  ghost at `suggestPlace` (the `placeHint` hook, the tutorial sets it; the last valid spot if on screen; a free vent
  for an extractor; next to the nearest builder; the view centre). The ghost is dragged with a grab offset (edge
  scroll near the clear map's border), a tap on the ground moves it, a pan or a hold elsewhere never builds or
  boxes. `#placeBar` (✓ Place `#placeOk` and ✕ `#placeCancel`) sits beside the ghost inside `viewRect`. The card
  is the two-slot card (`card.js`: only slots 13 ✓ and 14 ✕). ✓ on an invalid spot warns ("Cannot build there" /
  "Not explored"), flashes the ghost red and builds nothing. With Queue on, ✓ orders the building and moves the
  ghost to the next free spot; pending spots are drawn dashed. `ghostAtTile(type, tx, ty)` is the testable core.
  The tutorial highlights `#placeOk` in its building steps.

Node tests: `test/card-slots.test.js` (every faction and selection fits 9 slots, placement shows 13 and 14 only),
`test/coach.test.js`, `tapLabel` / `holdActions` in `test/picking.test.js`, a vertical rail in `clearRect`
(`test/input-mode.test.js`). e2e: a phone landscape step (rail, Attack twice, ✕ on the mode bar, Queue idle off,
Queue + chip, Clear on an unfinished site, two-tap Cancel construction, card hold, Queue ×5, Idle, Alert, Army,
Surrender confirm) and an iPad landscape step (coach mark 1, info card, the consumed tap, hold card Repair,
placement: ghost in view, ✓ ✕ card, pan and hold during placement, ghost drag, ✓, invalid ✓, ✕). The online step
checks that a desktop shows neither `#chatBtn` nor `#rail`.

Choices and deviations:

- **Desktop unchanged.** Everything new is under `html.touchui` or behind `input.last !== 'mouse'`: the rail, the
  mode bar, the chat button, the top-bar explanations, the Surrender confirmation, the two-tap guard, the hold
  tooltip, the ghost outline and the two-slot card. A mouse Build still uses the old click-to-place flow; a mouse
  click during a touch placement ends it and places as before. The desktop guard rects are unchanged. Withdraw (the
  campaign) keeps its single click: the existing e2e step depends on it.
- **Rail placement is interim** until step 7's layouts: a row right-aligned above the card in landscape, a column
  at the right edge on a portrait phone (`clearRect` now treats a column much taller than wide at a side as a side
  column). The mode bar and the coach bubble sit at the top centre for now (no lane yet).
- **Mouse vent snap.** The build ghost now snaps only to a free vent (no extractor, not empty, not already ordered),
  as 5.x describes, for mouse and touch alike.
- **Hold card actions** are what a tap does not give: Repair (workers, damaged own), Return cargo (workers carrying,
  own drop), Select; Select type (own unit); Rally (producers, neutral); Gather (workers, ore only), Move, Select
  (units, neutral). Enemy and ally cards have no buttons.
- **Not done:** the "Last seen" memory card for a structure under fog, a hold-card button for Attack on an ally,
  edge scroll while dragging a box, palm and edge rejection (3.7), the `visualViewport` resize filter (5.6), the
  layouts and the dock of step 7, the tutorial and tips touch texts of step 8.

e2e notes: `ONLY=<regex> npm run e2e` runs the matching steps (plus the home page). The step-4-to-6 touch steps run
before the stage-1 phone gesture step, because its emulated two-finger touches upset later CDP touches. Each touch
step boots a fresh page (`about:blank` first) with `rift.touch.v1` seeded, the enemy computer player off and the
session's `send` wrapped (`window.__sent`). The desktop "right click issues a move order" step now aims at bare
ground: under load the worker could stand where four tiles to the right was the Command Yard.

### Stage 3: steps 7 to 9 of 8.1

Decisions on the open questions (9): the hold times stay 450 / 350 ms; the 375x667 portrait map (about 375 x 290) is
accepted, with no collapsible dock yet; coach marks only in single-player skirmish (not online, not the campaign);
a story line held by the lane may run late on phones (the director's `hold()` pauses its timer, it is never
dropped); `src/sim/game.js` has no extractor crew limit, so `targetCrewRoom` is true for every finished own
extractor on a vent (the "room for crew" row reduces to "workers selected: crew").

Done:

- **Step 7, layouts.** `html[data-layout]` (from `layoutClass()`) drives `desk`, `compact`, `phoneL` and `phoneP`,
  all under `html.touchui`; the 900 / 600 / 480 px rules still apply to the mouse layout only. Phones: the bottom HUD
  becomes two columns (`phoneL`: minimap and 2x2 chips left; rail 2x3 and a flowing 3-column card right) or a dock
  (`phoneP`: strip, minimap, two rows of five chips over a 5-column card; the rail is a column on the right edge).
  `.cmd.empty { display: none }` on phones. Narrow phones (`max-width: 379px`) get the 100 px minimap and 40x44 card
  buttons with the ore cost only. The rail folds Idle, Alert and Queue behind **⋯** (`#moreBtn`, an overlay popover;
  the Alert dot moves to ⋯) below 360 px height in landscape and 620 px in portrait. (Later: the Rings toggle joined
  them, the landscape rail became 3 columns, and portrait folds below 700 px.) Menu and screen controls are
  44 px on `touchUI`; the skirmish Start row is a sticky footer on phones (landscape and portrait); the pause menu has two columns on
  a landscape phone (Resume, speed and sound left; Controls, Surrender and Quit right), so everything fits 390 px.
- **Info strip and sheet** (`#strip`, `#sheet`, children of `#hud`): `Hud.updateStrip` (empty hint, one entity with
  portrait, HP and queue, type chips with tap to narrow and hold to remove, the tap hint) and the ⓘ sheet (the
  panel's HTML, an overlay). Phone failures ("Not enough ore") and one-off lines (the portrait hint, the battery
  tip) show in the strip (`Hud.stripMessage`).
- **Message lane** (`#lane`, `lane.js` `arbitrate` / `laneMode`). `Hud.updateLane` (HUD rate) moves the mode bar, the
  tutorial panel in its alt position, the Radio card / ticker, the objective (phones: 4 s at battle start and when
  the clock is tapped; it is set once per battle, so there is no change to flash on), the tip slot, alerts and the coach bubble into the lane and hides the held ones.
  Phones and narrow tablets show one item; alerts never take the lane there but light the Alert dot. Tablets stack;
  the objective and the comms stack keep their places (the objective is placed under the touch top bar and narrowed
  so it never reaches the centred stack). Location alerts (`Hud.message(text, kind, ms, at)`, passed for `attacked`
  and `built`) are tappable in the tablet lane and centre the camera.
- **Tutorial docking** (`TutorialUI.dock`): per-layout normal position from the chips', strip's and rail's rects;
  alt = the lane; never-cover rects (chips, rail, strip, `#placeBar`); the camera nudge for map rings under the panel
  in both positions; `touchOpts.holdBox` off in steps 0 to 3; the collapsed phone line shows `now` (one line).
- **Radio and director:** `Radio.setTouch(b)` and `Radio.hold(b, now, slot)`; director `setStoryMinMs(ms)` and
  `hold(b, now, slot)`. `GameUI.inputChanged` calls the setters from the input listener; `GameUI.laneHeld` passes the
  lane's held story / tip to both.
- **Step 8, platform.** Audio unlock with a silent buffer, re-unlocked on the first battle press and on return to the
  page; suspended while hidden; the silent-switch hint in the pause menu. Local battles pause on `hidden` and offer
  Resume battle. The backing store: with the touch UI at most 2.6 MP and 1.5 device px per CSS px on a phone (short
  side under 500 px); re-run on a `resolution` change and on `fullscreenchange`. Battery saver (draws every second
  fast frame, dpr 1, `perfQ` at most 0.6; a one-time strip tip after 20 s under 40 fps on a phone). `gesturechange`
  trackpad zoom with the double-zoom guard. Full screen (root element) in the pause menu where the browser has it.
  Home-screen play: `public/manifest.json`, `icon-180/192/512.png` (rendered by `scripts/icons.mjs`), the apple /
  mobile web app meta tags; `build.mjs` cache-busts the manifest and puts the new files in the source tarball. The
  How to play page has a "Play on a phone or tablet" section.
- **Confirm orders** (3.5): pause menu → Controls → Confirm orders (`rift.touch.v1` `confirm`). The first order tap
  (smart order or armed mode) leaves a dashed marker "Verb? Tap again"; a second tap within 40 px and 2.5 s gives the
  order; Clear drops the marker (Clear label "Cancel"). Pure core: `confirmStep` in `picking.js`.
- **Left over from stages 1 and 2, now done:** edge rejection (`rejectTouch` in `gestures.js`: a touch starting within 8 px of the
  screen edge; pens never; the 60 px palm check was removed after it broke drags on a real iPad, see 3.7), edge scroll while a finger drags a box
  (the first corner is kept in the world), and the keyboard filter of 5.6 (with the touch UI, a resize that keeps the
  width while a text field has focus is skipped; the map re-lays when the field loses focus; `visualViewport`
  resizes re-lay only when no field has focus).
- **Double tap.** The second tap of a double tap reuses the unit the first tap picked: that tap selected it, so on
  its own the second would need an exact hit (2.4), and a finger a few px off (or a unit nudged by its neighbours)
  gave a move order instead.
- **Step 9, texts.** `textTouch`, `doneTouch`, `extraTouch` and `now` in `story.js` `TUTORIAL` and the `LOCAL_TEXT`
  fallback; `touchNow(i, ctx)` in `tutorial.js` (with `'confirm'` while `ui.place` is up). Tips carry both variants
  and `campaign.js` picks with `input.last` when a tip shows (the `createTips` touch flag is only a default). The new
  `army` tip. The lint of 8.2 runs in `test/tutorial.test.js`.

Deviations:

- **`manifest.json`, not `manifest.webmanifest`.** `server.js` was outside this stage's files, and its MIME table
  already serves `.json`; browsers accept a JSON manifest. Renaming it later needs the `.webmanifest` MIME entry.
- **Clear map share.** 8.3 step 3 is checked on the map not covered by fixed chrome, sampled every 8 px (phones
  63 to 78%, tablets 78 to 84%). The single largest clear rectangle (`viewRect`, used for centring) is smaller
  (33 to 69%) because the phone columns and the tablet chips and rail cut into it. The 375x667 phone is held to
  40% (the accepted 375 x 290 map).
- **Not done:** the "Last seen" card for a remembered structure under fog, an Attack button on ally cards. The docs
  outside this file (REQUIREMENTS U4, CAMPAIGN 7.1 to 7.4, TEST_PLAN item 3, DESIGN's client input line, BACKLOG)
  belong to the campaign engineer and still need the changes listed in 8.1 step 9.

Tests: Node `lane.test.js`, director `setStoryMinMs` / `hold`, Radio `setTouch` / `hold`, the tutorial touch texts,
`touchNow` and the text lint, tips variants, `confirmStep` (`picking.test.js`), `rejectTouch` (`gestures.test.js`).
e2e: the six devices of 8.3 (phone 844x390, 390x844, 375x667, 667x320; iPad 1180x820, 820x1180), each with 44 px
targets, no overlap, the injected safe areas, one lane item on phones, the clear map share, a mode armed and a
placement up, ⋯ where it folds, and the tutorial walked through steps 1 to 17 (panel never over a highlight, the
chips, the rail, the strip or the placement bar; a one-line collapsed line; a forced story line); rotation keeps the
view centre; the 375x667 phone: portrait hint, strip, ⓘ sheet and its consumed closing tap, type chips, failures
in the strip, alerts on the dot, the phone dpr cap, battery saver, Confirm orders, auto-pause and Resume, the pause
menu's touch controls and help, the manifest and icons served; the iPad: a tappable location alert in the lane; the
tutorial played by touch at 844x390 (steps 3, 4, 6, 7, 8, 9, 10, 13 and 15, including the Yard tap with mining
Engineers selected, ✓ on the mark without a drag, and the tap that crews the pump). The desktop guard (1280x600,
mouse) is unchanged.

e2e notes: `tapEl` scrolls a control into view first (the pause menu scrolls on the smallest phones). The dpr checks
accept 1 once `lowRes` is set: a loaded test machine draws slowly enough for the adaptive resolution drop. The
tutorial-by-touch step forces each step (`state.step`, a fresh `mark`), tops up ore, and finishes construction
sites by sending a helper and advancing `prog` (test shortcuts; the simulation code is untouched).

### Touch pass (a touch-only audit on five emulated devices)

A touch-only run on iPad 1180x820 and 820x1180 (dpr 2) and phones 844x390, 390x844 and 375x667 (dpr 3): a
skirmish (pan, pinch, tap and box select, Clear, gather, Habitat and Barracks with the ghost and ✓, train, costs by
hold, an enemy inspected, attack-move, Queue, groups, minimap, Idle, Army, Alert, pause), the whole tutorial, and the
campaign star map with one battle. The script drives CDP touch only (no `click()`); it speeds the game up while
waiting, tops up ore before training, and wins the campaign battle with the debug `winBattle()`. Fixes:

- **A pinch that starts on the command card** let the first finger's hold timer fire the tooltip overlay, which
  then consumed the next tap (the ☰ menu did not open). `Hud.bindCard`: a second finger cancels the hold and
  suppresses the click; a finger that slides past the touch slop cancels the tooltip timer; a press older than 5 s
  counts as stale. e2e: the phone gesture step pinches on the card and then opens the menu.
- **Tutorial, abandoned sites (steps 9 and 11).** After ✓ the builder stays selected, and building the pump (or
  boxing the Barracks builder into the pump crew) re-tasks it: the Habitat or Barracks site is left with nobody on
  it, and the step waited forever while the hint said "almost done". `stalledSite(h, t)` (a placed, unfinished site
  of that type with no worker ordered to build it, none finished) switches the hint to "Nobody is building your
  Habitat. Tap an Engineer, then tap the Habitat to finish it.", marks the site and a free Engineer, and the line
  reads "Tap an Engineer" / "Tap the Habitat" (same for the Barracks). Step 8's 'select' state marks a free Engineer
  (not the one building the Habitat).
- **Tutorial loan failsafe** never fired once the pump had a crew: their flux `gather` counted as mining, so with
  10 ore and idle Engineers step 11 hung. Only ore jobs (a `gather` on an ore node, or a `return` carrying ore) count.
- **Tutorial Defend (14).** Step 12 completes with two Riflemen in group 1, so recalling the group sent two; the
  wave (out the moment the fourth Rifleman existed) beat them and the stragglers, then razed the yard (the drill
  restart). The touch text and line now say "Tap Army on the rail, then tap the ground there" (Army is marked until
  every Rifleman is selected), and the wave waits 15 s after the fourth Rifleman (60 s at most) so it can join.
  Measured with the sim: four Riflemen at the mark win with two left; two or three lose.
- **Tutorial Attack-move (16)** with the squad lost said "Tap chip 1" over an empty group: it now says "Train more
  Riflemen" below three, else "Tap Army on the rail" when group 1 has nobody left.
- **Star map on a landscape phone:** the bottom-sheet card left the chart a strip about 110 px tall with the
  systems' labels piled on each other. With `sm-narrow` and a window under 500 px tall and at least 1.5 times as
  wide, the card docks on the right at full height (`sm-side`) and the chart fits the left part.
- **Briefing and debrief on phones:** Begin and Continue sat below the dialogue (y = 607 on a 390 px screen); the
  button row is sticky at the bottom like the skirmish Start.

- **Tutorial marks hidden by the HUD.** A map ring whose centre sat under the card, the strip or the rail was drawn
  on the canvas below the chrome, and it got no edge arrow because it was "on screen": the Defend mark (step 14) on
  a 375x667 phone and on a landscape phone showed nothing at all. `drawMarks` (touch UI) now also gives the arrow to
  a ring whose centre is more than half its radius outside the clear map, and an arrow never sits under the docked
  tutorial panel (it steps past the panel). The landscape phone's `viewRect()` now leaves out the strip
  (`CHROME.phoneL`), so centring, arrows and the nudge stay above it (viewRect share 58% to about 50%).
- **Rings clipped at the start of a step.** The camera nudge only ran for rings under the panel. 0.4 s into a step,
  if the camera has not moved since the step began, rings that touch the screen while none is whole in the clear
  map are now centred once too (the ore field of step 5 under the top bar of a 375x667 phone, the Defend mark cut
  by the rail on an upright iPad). Both nudges now fit the rings together with the selected units within 18 tiles (the Riflemen and the Defend
  mark, rather than the mark alone in unexplored dark). This one centres them above where the panel docks (early in a step the panel may
  still sit in the lane), and the panel's own nudge can still follow. Not on steps 1 and 2, whose goal is the
  camera move itself; rings wholly off screen keep the edge arrow. The e2e tutorial-panel check re-measures once
  after 0.7 s when a mark (a walking Engineer) has just met the panel, as the panel moves away at the HUD rate.
- **Map edges under the side columns.** `clampCam` kept the camera within 2 tiles of the map's edges measured on the
  whole canvas, so on a landscape phone the left column (114 px, almost five tiles at zoom 24) hid the first columns
  of the map for good: the Ember Basin start's ore line and the Habitat ghost suggested there sat under it. With the
  touch UI the clamp now uses `viewRect()` (2 tiles past the clear map's edges; a map smaller than the rect is
  centred). The mouse clamp is unchanged. e2e (phone landscape): both map corners can be centred in the clear map.
- **A ghost half under the HUD.** `startPlace` centred the camera only when the ghost's centre was off the clear map;
  it now centres when any part of the ghost is outside it.

- **e2e race on the campaign finale reload.** "win through" waited for `#btnCampaign` right after `location.reload()`,
  which the old page could still answer; the click then hit the new page before it was built ("no #btnCampaign"),
  and the online step after it inherited a touch page (chat button and rail on a desktop). It now waits for a page
  without a marker set before the reload.

Deviation: the Defend wave timing and the tutorial marks are pacing changes in `tutorial.js` (allowed: pacing), not
text only. The 15 s grace is touch only (see the review fixes below); the desktop gets the stalled-site hint in its
mouse wording.

### Review fixes (after the touch pass)

- **Auto-pause is touch only.** 6.5 asked for the hidden-page pause in every local session, but that changed desktop
  play (a tab switch came back paused under a Resume battle bar). `visibility()` now pauses, and suspends audio, only
  while `input.touchUI` is on. A mouse desktop runs on as before (rAF stops while hidden, `dt` capped at 250 ms).
  e2e: the desktop guard hides and shows the page and expects no pause and no bar.
- **The Resume battle bar goes whenever the battle runs again.** `GameUI.frame` hides `#resumeBar` once
  `session.paused` is false, so the pause menu's Resume or a speed button no longer leave it over the running map
  (the campaign Continue path had the same gap). e2e: phone portrait auto-pause, then ☰ and Resume.
- **The star map's side card (`sm-side`) is touch only:** `layout()` requires `input.touchUI` and the CSS is scoped
  under `.touchui`. A short mouse window keeps the bottom sheet (1.1 #7).
- **Touch guard** (`createTouchGuard` in `gestures.js`, used by `GameUI`; Node tests in `gestures.test.js`). Two
  fall-throughs gave orders: (1) a two-finger tap on an open overlay: the capture listener ate the first finger only,
  so the second started a fresh tap and moved the selection. A consumed pointer is now remembered until it lifts, and
  every other canvas touch that starts while it is down, or within `TWO_TAP_MS` after, is part of it. (2) A double
  tap on a control that hides itself (✓, ✕, a hold-card button, the menu's Resume): the second tap hit the canvas,
  and on ✓ its smart order replaced the build order. A canvas touch within `DOUBLE_PX` of a HUD press, lift or click
  less than `HUD_GUARD_MS` (400 ms) ago is dropped. A consumed pointer whose lift never came is forgotten after 5 s;
  blur and a hidden page reset the guard. e2e (iPad): a two-finger tap on the hold card, a double tap on ✓.
- **Chips and type chips ignore slides.** A touch is captured by the element it starts on, so a finger sliding off a
  group chip still lifted "on" it: a recall or save, or after 550 ms the hold that replaced the group. A move past the
  slop now cancels the hold and the tap (group chips), and the hold timers of the strip's type chips and the panel's
  icons (their taps are clicks, which the browser already drops after a slide).
- **Ordered spots expire with their order.** `pendingSites` kept a confirmed spot "reserved" for 30 s even after the
  build failed (not enough ore on arrival) or was cancelled: the ghost stayed red there and suggestions skipped it.
  `prunePending()` (every HUD tick and before ✓) keeps a spot only while an own worker still holds a build order for
  those tiles, with a 2 s grace for the command to reach the simulation.
- **Phone portrait strip text wraps** to two lines (`.shint` and `#stripHint`, 12 / 11 px) instead of an ellipsis
  that cut "then drag, to select several" and "Pump: Crew".
- **`Hud.message` keeps 20 entries on every path** (the phone strip and the lane's location alerts pushed without
  trimming).

### Chapter 2's client (CHAPTER2.md C4, 2026-12-26)

Chapter 2's screens follow the rules above; checked by `test/starmap2.test.js` (Node) and the e2e steps "Chapter 2
... touch phone 360" (all through `#debug&ch2` while the release switch is closed).

- **The wheel's discs are the tap targets:** `HIT_R` 22 px (44 px across) and `wheelLayout` keeps every pair of system
  centres at least 44 px apart at 360 x 570 (portrait under the header and Voices row), 412 x 640, 408 x 860 (the
  iPad's portrait column), 322 x 374, 640 x 656, 844 x 390 (a phone on its side) and 1000 x 700. A tap picks the
  nearest disc within `HIT_R`; a tap outside closes the card. Labels use short names whenever the wheel is under
  560 px and always sit inside the canvas, clear of every disc and label (asserted at the same sizes).
- **Phones:** the header is one row of icon chips with numbers (pips hidden, the Endings button goes once the Draw
  chip shows: the chip opens the Endings); every chip, Voice, sheet row and footer button is at least 44 px tall.
  Held sideways (`sm-side`, touch only, like Chapter 1's star map) the chips, Voices row and footer stack in a left
  column and the target card docks on the right; the wheel lays out in the canvas left of the docked card.
- **Sheets** (target and system card, Orders, Workshop, Endings, a Voice, Stand by) are bottom sheets on a phone held
  upright and side cards otherwise; Esc or the close button (44 px) shuts them; a confirm (Buy, Post, a Compact, the
  Hearing) is a second tap on a dialog that repeats the effect. The Workshop's rows never shrink (a wrapped Helps
  line once made them overlap at 360 px) and the list scrolls past six.
- **In battle:** the goal line and bar sit under the objective and, on a phone, flash into the lane when a target or
  guard falls; a roster-locked card slot shows the lock and a tap names the unit ("Jackrig: not available in this
  battle") instead of doing nothing.
- **Checked in Chrome at four sizes** (e2e, completeness pass): 844 x 390, 1180 x 820, 820 x 1180 and 360 x 740, the
  wheel, the target card, Orders, the Workshop and a Voice sheet: every control at least 44 px tall, inside the
  screen, none overlapping (a control in a sheet's scrolling body counts where the body shows it). On a desktop with
  the mouse the chips are 40 px (mouse sizes); the map hint and the enemy-phase caption use words for both inputs.
- **Tokens and lamps never cover a label:** labels avoid the relay lamps, and *Patience* and the Detachment sit beside
  their disc where no label, disc or lamp is (`tokenBox`).
- **Review fixes (C4):** labels also keep clear of a strike's arrow and its S box (placed per strike shown); a token
  carries a name tag where there is room (`tokenLabelBox`, slid inside the canvas) and a tap on it (16 px larger than
  the token) opens its system's card, which lists it; a header chip's note opens over the map (44 px tall, wraps,
  starts with the chip's name; a tap or 6 s closes it) instead of the two-line footer; on a phone held upright the
  wheel slides up above the bottom sheet so the selected disc, label and marks stay in view (`sheetShift`); goal
  entities carry a mark in battle (not only on the ~100 px minimap); a roster-locked research slot shows the lock
  and names the research like the build and train slots.

### Chapter 2: the Detachment and requests (CHAPTER2.md C6, 2026-12-26)

Checked by `test/starmap2.test.js` (the views) and two e2e steps through `#debug&ch2`: "touch: Strand's Detachment
and a request on a phone 360 px" and "Strand's Detachment by mouse at desktop size".

- **Two ways to give an order, both two taps:** Orders, then the "Strand's Detachment" row (it says where the token
  stands: "At Gall Barrow.", resting, or ordered this turn), then an order; or a tap on a system, whose card lists the
  orders that act on it ("March to Gall Barrow", "Rest at Gall Barrow", "Take Quillfen"). Every order is a full-width
  button at least 44 px tall with its result on a second line (the band, how many lanes, the battles it could join,
  "Hale's quiet word"); the groups (Take, Raid, March, Rest) are headings, not buttons. An order is free and has no
  confirm (it changes only the token or one weak system, and the result was printed on the button).
- **Requests are cards** in the report (when one opens) and in the Orders sheet: who asks, the ask, the deadline
  ("last turn" in the warning colour on its last turn), the reward and what ignoring it costs, and a 44 px "Go to"
  button that opens the pinned system's card (from the report it closes the report first).
- **Why?** on a target card opens the same two-column list as Chapter 1's card (your kit and each ally's, theirs
  beside), a 44 px toggle.
- **Mouse and keyboard:** the same buttons by click; Esc closes the sheet; the wheel's arrow keys and Enter are
  unchanged.
- At 360 px the Orders sheet's Detachment row and its orders, and Gall Barrow's card with Post, Dark, March and Rest,
  pass the e2e's 44 px / inside the screen / no overlap check.
- **Completeness pass (C6):** an order that cannot be given is still shown where it matters: a Hard or Desperate
  target is a disabled Raid button with its reason in the warning colour ("Hard: too strong for it (Take needs
  Favourable, Raid Even).", 5.8), on the Orders sheet and on that system's card; before Take and Raid open, the
  Detachment row carries a line saying when ("Take and Raid open on turn 7." or "...next turn." while the teaching
  order holds them a turn). The e2e step checks that every disabled Detachment order carries its reason.
- **Review fixes (C6):** the Hard or Desperate reason now reads "Hard: too strong for Strand. Take needs Favourable
  odds, Raid needs Even." and the group headings say which band each order takes ("Take: a Favourable target (it
  holds the system; no joining this turn or next)"). A system an open request asks you to fight for is a disabled
  Take with who asked ("Burl asked you to fight here yourself."); a Take of a Thornkin or Lumen system prints its
  trust cost on its second line ("Favourable: yours at Garrison 1 · Costs Burl's trust."). Rest lists "Rest here"
  and, elsewhere, only a rest that answers Hale's quiet word: at 360 px the section had 13-15 buttons, every march
  target repeated as a Rest. "Take and Raid open soon." replaces "...next turn." while the teaching order holds them.
  The 360 px e2e step loads the `detach-walk` fixture (Cullet Pit, the Hungry Walk open) and checks the disabled
  Spindlewood Take and its reason, the trust line on Take Quillfen, and the 44 px targets again.
