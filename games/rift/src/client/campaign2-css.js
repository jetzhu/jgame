// Chapter 2's screen styles (docs/CHAPTER2.md 10), injected by campaign2.js when the chunk loads, so a Chapter 1
// player downloads none of it. The star map reuses public/starmap.css's console skin (.starmap, .sm-*); these rules
// add the wheel's own parts: the Voices row, the sheets' rows, the recap and picker, and the choice cards.
// Touch targets are at least 44 px (TOUCH.md 6.1).
export const CSS2 = `
.sm2 { grid-template-rows: auto auto minmax(0, 1fr) auto; }
.sm2-voices { display: flex; gap: 6px; padding: 4px 8px; background: #0b1118; border-bottom: 1px solid #ffffff10; z-index: 3; overflow-x: auto; scrollbar-width: none; }
.sm2-voice { flex: none; display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 2px 10px 2px 4px; border-radius: 22px; cursor: pointer;
  border: 1px solid #34465a; background: linear-gradient(180deg, #18222df0, #0c1218f0); color: inherit; font: inherit; }
.sm2-voice img { width: 32px; height: 32px; border-radius: 50%; border: 2px solid var(--ring); box-shadow: 0 0 0 1px #000; }
.sm2-voice.silent img { filter: grayscale(.7) brightness(.8); }
.sm2-voice.hostile { border-color: #e0503f88; }
.sm2-voice .vn { font-size: .85rem; }
.sm2-voice .tp { display: inline-flex; gap: 2px; }
.sm2-voice .tp i { width: 8px; height: 8px; border-radius: 50%; border: 1px solid #5a6a7a; background: #0a1017; }
.sm2-voice .tp i.on { background: var(--ring); border-color: #fff8; }
.sm2-chip .ic { font-size: 1rem; line-height: 1; }
.sm2-note { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); z-index: 4; width: min(420px, calc(100% - 24px)); min-height: 44px;
  box-sizing: border-box; padding: 9px 12px; cursor: pointer; font-size: .9rem; line-height: 1.35; border: 1px solid #3c4b5c; border-top: 2px solid var(--fac);
  border-radius: 6px; background: #111922f6; box-shadow: 0 10px 28px #000c; }
.sm2-note b { display: block; text-transform: uppercase; font-size: .74rem; letter-spacing: .06em; color: var(--fac); margin-bottom: 2px; }
.sm2:not(.sm-narrow) .sm2-chip .n { display: none; } /* the chip's words carry the number on a wide screen */
.sm2-chip.k-draw .ic { color: #ffb36a; text-shadow: 0 0 6px #ff9a3a; }
.sm2:not(.sm-narrow) .sm2-chip.k-road .k { display: inline !important; }
.sm-narrow.sm2 .sm2-chip.k-road .k { display: none; } /* a phone: the road's short word only (C7 review: it read "Charter road Charter road") */
.sm-togs .sm-tog small { display: block; color: var(--muted); font-size: .76rem; }
.sm-togs .sm-tog small.why, .sm2 small.why, .c2card small.why, .c2recap small.why { color: #ffb36a; font-style: italic; }
.sm2-fields { font-size: .84rem; color: #cfdbe6; padding: 4px 8px; border-left: 2px solid #9fe0ff; background: #0b1118; border-radius: 3px; }
.sm2-badge { font-size: .7rem; padding: 1px 4px; border: 1px solid #ffd76a; color: #ffd76a; border-radius: 3px; vertical-align: middle; }
.sm2-list { display: flex; flex-direction: column; gap: 6px; }
.sm2-list > * { flex: none; }
.sm2-cap { max-height: calc(6 * 56px); overflow-y: auto; }
.sm2-orow, .sm2-wrow { display: grid; grid-template-columns: 1fr auto; text-align: left; gap: 2px 8px; min-height: 48px; padding: 6px 10px; border-radius: 5px; cursor: pointer;
  border: 1px solid #ffffff14; background: linear-gradient(90deg, #121b25, #0b1118); color: inherit; font: inherit; }
.sm2-orow:hover, .sm2-wrow:hover { border-color: var(--fac); }
.sm2-orow b, .sm2-wrow .nm { grid-column: 1; }
.sm2-orow small, .sm2-wrow small { grid-column: 1 / 3; color: var(--muted); font-size: .78rem; }
.sm2-orow .chev { grid-column: 2; grid-row: 1; color: var(--fac); }
.sm2-orow[aria-disabled="true"] b { color: var(--muted); }
.sm2-wrow .nm { display: flex; justify-content: space-between; gap: 8px; grid-column: 1 / 3; }
.sm2-wrow .nm em { font-style: normal; color: #ffd76a; font-variant-numeric: tabular-nums; }
.sm2-wrow.locked { opacity: .65; }
.sm2-wrow.on, .sm2-orow.on { border-color: var(--fac); }
.sm2-items { display: flex; flex-direction: column; gap: 4px; padding-left: 10px; }
.sm2-it { display: flex; flex-direction: column; align-items: flex-start; text-align: left; min-height: 44px; }
.sm2-it small { color: var(--muted); font-size: .76rem; }
.sm2-det { padding: 4px 10px 8px; font-size: .84rem; display: flex; flex-direction: column; gap: 6px; }
.sm2-det p { margin: 0; }
.sm2-buy { min-height: 44px; }
.sm2-done { color: var(--muted); font-size: .82rem; padding: 6px 10px; border-top: 1px dashed #ffffff1a; }
.sm2-end { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 5px; background: #0b1118; border-left: 3px solid #5a6a7a; font-size: .86rem; }
.sm2-end.open { border-left-color: var(--pro); }
.sm2-end.closed { border-left-color: var(--con); opacity: .8; }
.sm2-proj { font-size: .8rem; color: var(--muted); }
.sm2-h { margin: 8px 0 2px; font-size: .74rem; text-transform: uppercase; letter-spacing: .1em; color: var(--fac); }
.sm2-req { font-size: .84rem; padding: 6px 8px; border-left: 2px solid #e8c96a; background: #0b1118; border-radius: 3px; display: flex; flex-direction: column; gap: 4px; }
.sm2-rq b { color: #f2e2a8; }
.sm2-terms { display: grid; grid-template-columns: auto 1fr; gap: 1px 8px; margin: 0; font-size: .8rem; }
.sm2-terms dt { color: var(--muted); }
.sm2-terms dd { margin: 0; }
.sm2-go { align-self: flex-start; min-height: 44px; }
.sm2-ig { margin: 6px 0 0; font-size: .72rem; color: var(--fac); text-transform: uppercase; letter-spacing: .06em; }
.sm2-orow small.st { color: #9cc9f5; }
.sm2-dact { display: flex; flex-direction: column; align-items: flex-start; text-align: left; flex-basis: 100%; }
.sm2-dact small { color: var(--muted); font-size: .76rem; }
.sm2-trust { color: #cfdbe6; }
.sm2-hear { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.sm2-hb { display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 4px; background: #0b1118; border: 1px solid #34465a; font-size: .76rem; }
.sm2-hb.off { opacity: .6; }
.sm2-hb small { color: var(--muted); }
.sm2-ordersBtn { flex: none; min-height: 44px; min-width: 96px; }
.sm-narrow.sm2 .sm2-voice .vn { display: none; }
/* a phone: one row of icons with numbers (10.2); the Draw chip is the Crown's glow and opens the Endings, so the
   header's Endings button goes once it shows */
.sm-narrow.sm2 .sm2-chip .pips { display: none; }
.sm-narrow.sm2 .sm2-chip { padding: 2px 6px; gap: 3px; min-width: 44px; }
.sm-narrow.sm2 .sm-chips { flex-wrap: nowrap; gap: 4px; }
.sm-narrow.sm2.has-draw .sm2-ends { display: none; }
.sm-narrow.sm2 .sm2-voice { padding-right: 6px; }
/* a phone on its side (sm-side, touch UI): the chips, the Voices row and the footer stack in a left column, so the
   wheel gets the full height (10.2 "the map scales to the height"; 44 px between systems at 844 x 390) */
.sm2.sm-side { grid-template-columns: 176px minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr) auto; }
.sm2.sm-side .sm-head { grid-column: 1; grid-row: 1; flex-direction: column; align-items: stretch; box-shadow: none; }
.sm2.sm-side .sm-chips { flex-wrap: wrap; }
.sm2.sm-side .sm-hbtns { justify-content: flex-start; }
.sm2.sm-side .sm2-voices { grid-column: 1; grid-row: 2; flex-wrap: wrap; border-bottom: 0; }
.sm2.sm-side .sm-body { grid-column: 2; grid-row: 1 / 5; }
.sm2.sm-side .sm-foot { grid-column: 1; grid-row: 4; flex-direction: column; align-items: stretch; box-shadow: none; }
.sm2.sm-side .sm-advice { display: none; }
.sm2.sm-side .sm-foot > button { width: 100%; }
@media (max-width: 480px) { .sm2-hear { grid-template-columns: 1fr; } .sm2 .sm-foot { gap: 6px; padding: 6px; } .sm2-ordersBtn { min-width: 80px; } }
/* C8 layout pass (BACKLOG: wide screens left empty bands). A desktop: the side sheet grows with the screen (360 px at
   1440, 480 at 1920, at most 520), so the bands beside the height-bound wheel shrink and the rows read wider. */
.sm2:not(.sm-narrow):not(.sm-tall) .sm-body { grid-template-columns: minmax(0, 1fr) clamp(360px, 25vw, 520px); }
/* A tablet held upright (sm-tall, starmap2.js layout()): the sheet was a column beside a squeezed wheel, with empty
   bands above and below it. Now the wheel takes the full width on top and the sheet is a panel under it, always
   40 % of the height (the wheel keeps its size as sheets open and close); lists flow in columns and the target card
   puts its lines beside its toggles. */
.sm2.sm-tall .sm-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) 40%; }
.sm2.sm-tall .sm-card { border-left: 0; border-top: 2px solid var(--fac); }
.sm2.sm-tall .sm-ov { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); align-content: start; }
.sm2.sm-tall .sm-ov h3 { grid-column: 1 / -1; }
.sm2.sm-tall .sm2-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); align-items: start; }
.sm2.sm-tall .sm2-list .sm2-items { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
.sm2.sm-tall .sm2-list .sm2-ig { grid-column: 1 / -1; }
.sm2.sm-tall .sm-cbody.c2wide { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px 16px; align-content: start; grid-auto-flow: row dense; }
.sm2.sm-tall .c2wide > * { grid-column: 1 / -1; align-self: start; }
.sm2.sm-tall .c2wide > .sm-lines, .sm2.sm-tall .c2wide > .sm-lose { grid-column: 1; }
.sm2.sm-tall .c2wide > .sm-togs, .sm2.sm-tall .c2wide > .sm2-fields { grid-column: 2; }
.sm2.sm-tall .sm-whybox { grid-column: 1 / -1; }
/* the choice cards (light or dark, the Hearing, a Compact, Patience's refit) on a wide screen: wider, the choices side
   by side so they compare at a glance instead of stacking in a narrow column */
@media (min-width: 1000px) and (min-height: 560px) {
  .c2card.card.brief { width: min(1040px, calc(100% - 48px)); }
  #c2card .c2choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); align-items: stretch; }
  #c2card .c2choice { justify-content: flex-start; }
}

.c2menu .c2drill { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; background: #10202c; border: 1px solid var(--line); }
/* C8 completeness: the display above beat the hidden attribute, so a profile that finished Kettle Yard saw an empty box */
.c2menu .c2drill[hidden] { display: none; }
.c2menu .c2drill p { margin: 0; flex: 1; font-size: .86rem; }
.c2menu .c2drill .tb { min-height: 44px; }
.c2recap .c2rbody { display: flex; flex-direction: column; gap: 10px; }
.c2recap .c2recap-lines { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
.c2recap .c2rfoot { flex-wrap: wrap; align-items: center; }
.c2link { min-height: 44px; text-decoration: underline; }
.c2picks { display: flex; flex-direction: column; gap: 8px; }
.c2pick { display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 2px; }
.c2pick .c2ph { display: flex; gap: 8px; align-items: center; }
.c2pick .c2ph em { font-style: normal; font-size: .72rem; font-weight: 700; padding: 2px 7px; border-radius: 3px; background: #f4f8fc; color: #0b2233; box-shadow: 0 0 0 1px #0006; } /* solid: readable on the blue primary card (C4 review) */
.c2pick .c2pl { font-weight: 400; font-size: .9rem; }
.c2knob { display: flex; flex-direction: column; gap: 4px; }
.c2knob > span { color: var(--muted); font-size: .82rem; }
.c2knob .seg { flex-wrap: wrap; }
.c2knob .seg button { min-height: 44px; }
.c2knob .seg button:disabled { opacity: .35; text-decoration: line-through; }
.c2count { text-align: right; }
.c2card .c2choices { display: flex; flex-direction: column; gap: 8px; }
.c2choice { display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 4px; }
.c2choice ul { margin: 0; padding-left: 18px; font-weight: 400; font-size: .82rem; text-align: left; }
.c2choice ul.gains { color: #8fe39a; } .c2choice ul.costs { color: #ff9a8f; }
.c2choice small.cost { color: #cfdbe6; }
.c2choice:disabled { opacity: .7; cursor: default; }
.c2after { margin: 4px 0; color: #cfdbe6; font-size: .9rem; }
`;
