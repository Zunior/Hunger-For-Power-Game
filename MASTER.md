# Hunger for Power: the overlay's design system, "Painted banners"

This file is the single source of truth for how the overlay looks and moves: the bar, the
captains' banners, the notices, the village signs, the battle banner, the order wheel, the menus
and the screens around a game. The 3D world (the island, the stone table, the sky) is not part of
it and stays as it is. Every value the overlay uses is a custom property in the `:root` block of
`src/ui/style.css`, named as below.

## The theses (approved 2026-12-13)

**Visual thesis.** The overlay hangs in a painted hall, and every panel is hand-painted cloth with
frayed edges and brush strokes. The big pieces hang from a wooden pole with gold knobs: the
captain banners, the battle banner and the menus. Villages get small wooden signs, and behind the
menus is a grey stone wall painted with darker joints and a smith's hammer in every stone. Only the overlay's look
changes; the layout, the 3D island, the stone table and the sky stay as they are.

- Colours: cream cloth with dark brown-black text carries most panels. Gold marks what you act
  on: Continue, Resume, the chosen option, and a band on the selected captain. Leader colours keep
  their job of showing who owns what, unchanged. An alarm is the one notice on black cloth, edged
  in the attacker's colour.
- Type: Pirata One for titles and names, a blackletter shaped like painted sign lettering that
  stays readable from about 20 px up; Alegreya Sans for everything that is read, clear at 11 to
  13 px on a phone. Both ship as files in the game.
- Spacing: today's positions stay (bar height, captain column width, small map size). Panels keep
  to the corners; the middle stays free for the island. Banners get extra room at the bottom for
  their forked tail.
- Shapes: no rounded corners on cloth. Panels are flat cloth with a soft shadow under them. The
  order wheel is round cloth discs with wooden rims.

**First screen.** The island at rest, untouched. Along the top a cloth strip carries the balance of
power in leader colours, with a gold pin at the two-thirds goal. Captain banners hang down the
left edge in the player's colour, with real names and numbers. Notices hang as cloth strips on the
right, and wooden signs sit over the villages. On a phone held sideways the poles, tails and fray
shrink, and every number stays beside its name. A captain banner there is taller than the plate it
replaced (64 px against 46) and the banners stand two to a column, so four of them cover about the
area the old plates did (kept so at the player's word, 2026-12-13).

**Interaction thesis.** Cloth hangs and swings; it never floats. A banner that appears drops from
its pole and swings once to rest (480 ms); the attack choices under it follow, 60 ms apart; a new
notice slides in from the right edge (260 ms); with a mouse, a banner lifts 2 px under the pointer
(140 ms) and a press pushes it back (80 ms). Nothing sways while idle, and nothing moves on scroll.
The only loops are the two already in the game: the gold arrow bobbing over the chosen army, and
the power shares sliding over 0.6 s. With reduced motion everything only fades in (160 ms), and
the arrow stands still.

**The one motion.** When a fight starts, its banner drops onto the bottom of the screen and swings
to rest. Before that the bottom of the screen shows only the island. With reduced motion the
banner fades in over 160 ms.

**Allowed patterns:** frayed cloth edges, brush texture, slight tilts up to 2.5°, wooden poles
with gold knobs, forked banner tails, wooden village signs, the painted wall behind the menus,
soft shadows under hanging cloth, one swing on arrival, and the existing arrow bob.

Set aside: dark see-through panels in the system font (the overlay before this, and the usual
strategy-game look); bare text with no frames (its opposite); a scribe's chronicle; a
cartographer's chart; a woodcut; leaded glass. Kept: painted banners, the player's pick.

Known reflexes this thesis keeps on purpose: a warm light ground (here the cream cloth,
named above; the wall behind it is grey), and one looping animation (the gold arrow, which reports the chosen army).

## Colour

| Token | Value | Job |
|---|---|---|
| `--cloth` | `#f3e8cf` | Undyed cloth: notices, the readout, buttons, signs of the wheel |
| `--cloth-shade` | `#e6d6b4` | Cloth pressed, or a quiet choice |
| `--ink` | `#2a231e` | Text on cloth; the edge of the focus ring |
| `--ink-soft` | `#5a4a3c` | Second lines on cloth (what a choice means, a detail) |
| `--on-dye` | `#f3e8cf` | Text on dyed cloth and on wood |
| `--on-dye-soft` | `#ffd98a` | Second lines on dyed cloth and wood (a note, the date's note) |
| `--gilt` | `#d6a23a` | What you act on: the main button, the chosen option, the selected captain's band. Also a captain's stripes: small bars beside his name, too small to read as a band |
| `--gilt-light` | `#f3d27a` | Knobs, the focus ring |
| `--gilt-deep` | `#a87818` | The shaded side of knobs and pins |
| `--gules` | `#a4302a` | The main menu's banner |
| `--azure` | `#2b4d8a` | The battle banner; every menu but the first and Paused |
| `--vert` | `#3c6a3a` | The Paused banner |
| `--sable` | `#2a231e` | An alarm notice; shortcut keys |
| `--player` | `#b7352d` | The captain banners (the player's colour, as `src/render/owners.ts` has it) |
| `--wood` | `#6b4526` | Signs, poles, the bar's buttons, wheel rims, the small map's frame |
| `--wood-light` | `#8a5c36` | The lit side of a pole |
| `--wood-dark` | `#4f3119` | The shaded side of a pole |
| `--wall` | `#cfcdc7` | The grey stone of the painted wall behind the menus before a game, and while an island is made; shown under the tile and until it loads |
| `--posture-0` | `#3c6a3a` | No killing / spares everyone |
| `--posture-1` | `#7f5a0e` | They yield / stronger |
| `--posture-2` | `#a4302a` | No mercy / strongest |
| `--morale` | `#6fa8e8` | An army's heart, on its sign |
| `--food` | `#e0473c` | An army's food, on its sign |
| `--track` | `#2a231e` | The groove the morale and food bars run in |
| `--dim` | `rgb(42 35 30 / .16)` | Behind the order wheel |
| `--shroud` | `rgb(42 35 30 / .55)` | Behind a menu over a game |

Leader colours stay where the game sets them (the power strip, the dots on signs, the edge of a
notice, the ending's band). Text set on a leader colour takes `--ink` or `--on-dye`, whichever
has the higher contrast: the teal rival (`#1aa6a0`) needs ink.

Measured contrast (WCAG): ink on cloth 12.7; ink-soft on cloth 7.0; cream on gules 5.7, on azure
6.8, on vert 5.2, on sable 12.7, on wood 6.9; on-dye-soft on azure 6.1, on gules 5.1, on vert 4.7,
on wood 6.2; ink on gilt 6.7; posture colours on cloth 5.2, 5.1 and 5.7, and cloth on them the
same; cream on the player's red 4.9; ink on teal 5.2. The focus ring (gilt-light on an ink edge)
reads 10.5 against ink and 12.7 for the ink edge against cloth.

## Type

| Token | Value |
|---|---|
| `--face-title` | `'Pirata One', 'Alegreya Sans', Georgia, serif` |
| `--face-text` | `'Alegreya Sans', 'Segoe UI', Roboto, system-ui, sans-serif` |

Files: `src/ui/fonts/`, woff2, latin and latin-ext, loaded with `@font-face` and
`font-display: swap`; each family's `OFL.txt` sits beside its files. Pirata One 400; Alegreya Sans
400, 500 and 700.

| Token | Size | Used for |
|---|---|---|
| `--size-2xs` | 11px | Power shares, wheel names, shortcut keys |
| `--size-xs` | 11.5px | Lines on a captain banner, what a choice means |
| `--size-sm` | 12.5px | Village signs, the date, the battle banner's lines |
| `--size-md` | 14px | Notices, the readout, menu text |
| `--size-lg` | 16px | Menu buttons |
| `--title-sm` | 19px | Captain names, the wheel's title |
| `--title-md` | 26px | The battle banner, the ending |
| `--title-lg` | 36px | Menu titles |
| `--title-xl` | 52px | The main menu's title |

Lines: `--line-text` 1.35, `--line-title` 1.05. Weights: 400 to read, 500 for notices on dyed
cloth, 700 for buttons and numbers that matter. Figures keep `font-variant-numeric: tabular-nums`
where the old styles had it (the bar's buttons, the wheel's numbers, the field); Alegreya Sans has
tabular figures (measured in the game: "1111", "0000" and "8888" all 30.4 px wide at 700 16px).

## Space and shape

| Token | Value | |
|---|---|---|
| `--space-1` … `--space-7` | 2, 4, 6, 8, 12, 16, 24 px | Gaps and padding |
| `--bar`, `--plate`, `--map` | as before | Unchanged, with their media rules |
| `--pole` | 9px | Thickness of a pole; it sticks out 10 px each side |
| `--knob` | 13px | The gold knobs on a pole's ends |
| `--tail` | 14px | Depth of a banner's forked tail (10 px on a low screen) |
| `--fray` | 16px | How far in from the edge the cloth frays (10 px on a low screen) |
| `--radius-sign` | 2px | Wooden signs and boards |
| `--hang` | `drop-shadow(0 3px 3px rgb(40 25 10 / .38))` | Shadow under hanging cloth |
| `--hang-deep` | `drop-shadow(0 8px 10px rgb(40 25 10 / .42))` | Shadow under a menu banner |
| `--sign-shadow` | `0 2px 2px rgb(0 0 0 / .45)` | Shadow under wood |
| `--tilt-1`, `--tilt-2`, `--tilt-3` | .6°, 1.2°, 2.5° | Each piece hangs a little askew, never animated, the other way from the piece before it; a notice or a captain banner is marked `is-other` by the script when it comes and keeps its tilt while it hangs, so one that leaves or comes does not turn the rest: tilt-1 for signs, notices, menu buttons and choices and the wheel's strips; tilt-2 for captain banners and pennants; tilt-3 for the frame-rate sign |

## Material

The drawn material is four small image files in `src/ui/art/`, made once from SVG noise (the
source is kept with the theme's scratch work, not in the game):

- `cloth-edge.png` (2.6 KB): the frayed edge, used as a mask on a piece's `::before`, sliced
  32 px at twice the size (`-webkit-mask-box-image: url(cloth-edge.png) 32 fill / var(--fray)
  round`). Chromium (the Android app and Chrome) and Safari draw the fray; Firefox draws a
  straight edge.
- `brush.webp` (32 KB): brush strokes laid over a dye: `background: url(brush.webp), var(--dye)`.
- `wood.webp` (1 KB): oak grain.
- `wall.webp` (8.5 KB): one tile of the painted wall, 256 × 140 px: two courses of grey stones
  128 × 70, the second offset by half a stone, darker joints, and a smith's hammer (oak handle,
  iron head) in every stone, tilted one way and the other. It meets itself on every side.

A banner's forked tail (`--tail` deep) and a pennant's point (1.5 × `--tail`) are cut with `clip-path` on the same `::before`. A pole is the piece's `::after`: two gilt knobs and a strip shaded from `--wood-light` to `--wood-dark`, its centre `--space-2` below the cloth's top so it covers the frayed edge. A dye set on a banner must not reach the pieces on it: every cloth piece sets its own `--dye`. `--dye` is registered as a colour (`@property`, starting `transparent`), so that it can fade. The
mask and the cut sit on the `::before`, never on the element itself, so the element's text, its
focus ring and its shadow are not cut. Nothing is filtered live: no SVG filter runs while the game
plays.

## The pieces

- **Bar.** Menu, pause and speed buttons are small wooden boards with cream icons; the pause
  button, while the game is held, is dyed gilt with an ink icon. Pressed, a board goes to `--wood-dark`. The date is a wooden board with
  the day in cream and its note in `--on-dye-soft`.
- **Power strip.** A cloth strip; each leader's share is painted in his colour with brush strokes,
  the free share is the bare cloth with ink writing, and the goal is a 3 px wooden peg with a gold knob (`--space-4` across) standing above the strip.
- **Captain banners.** Each hangs from its own pole in `--player`, forked tail, name in
  `--face-title`. Selected: a gilt band, `--space-3` high and `--space-4` below the top, under the pole. Fighting: a black hem, 3 px, `--space-5` inside the edge (any shallower is eaten by the fray).
  Stripes are gilt bars, 4 by 12 px, each with a 1 px `--wood-dark` shadow under it.
- **Readout.** Undyed cloth, ink text in `--size-md` (`--size-sm` on a low screen), hanging
  straight. On a low screen it is a button: one line until it is pressed, by the pointer or by
  Enter or Space once the keyboard has reached it, with the gold focus ring; elsewhere it is
  only text.
- **Village signs.** Wooden boards, cream writing; an owned place carries its owner's dot ringed
  in cream; an army's sign has its morale and food bars in an ink groove. They tilt by
  `--tilt-1` alternately (`--sign-tilt`). The script writes the tilt as `rotate()` at the end of
  the transform it sets for every picture, so a sign turns about its own middle; the `rotate`
  property would turn it about the window's corner and carry it 10 to 17 px off its spot.
- **Arrows.** The gold arrowhead over the army that takes the orders and the arrow that drops on
  the spot an army was sent to keep their look. With reduced motion the arrowhead stands still
  and the dropped arrow does not come down: it stands with its point on the spot and fades.
- **Notices.** Cloth strips with the leader's colour as a painted stripe down the left edge
  (`--space-3` wide, half `--fray` in from the edge, where the fray leaves it whole; `--ink-soft`
  for nobody's doing). An
  alarm is black cloth with cream writing, padded `--space-6`, ringed 2 px in the attacker's colour `--space-5` inside its edge like the fighting hem (in `--on-dye` when nobody attacked, as in a revolt), without the stripe. A notice that can be pressed lifts under the pointer; pressed, its cloth goes to `--cloth-shade` (an alarm stays black).
- **Battle banner.** Azure, on a pole, forked tail; title in `--face-title`; the note in
  `--on-dye-soft`. The three ways to fight are cloth pennants with a point, the name in the
  posture colour. Chosen: dyed in the posture colour, cream writing. Pending: cloth with light
  stripes of the posture colour and a dashed stitch. The shortcut key is a black tab. The outer
  pennants tilt by `--tilt-2`, each its own way; the middle one hangs straight. The banner is
  centred with `margin: auto`, so its swing can own `transform`; in a window under 900 px wide it
  starts beside the small map, `left: calc(var(--map) + 8px)`. On a low screen the title is
  `--title-sm` with the note (`--size-2xs`) on the same line after it, what a way means
  `--size-2xs`, the names `--size-sm`; the paddings and the pending stitch close in so the
  banner stays at the old panel's height, level with the readout's foot.
- **Order wheel.** Round cloth discs with a 4 px wooden rim; the hovered one dyed gilt over `--lift-time` (it does not lift), pressed `--cloth-shade` over `--press-time`, as any cloth piece (ink on `--gilt-deep` read only 3.95:1); one that
  cannot be used is faded. The centre disc is dyed in its posture colour with cream writing, and lifts under the pointer like any other piece (the orders alone do not). The
  title and the caption are cloth strips, askew by `--tilt-1` each its own way (the tilt at the
  end of the transform that places them); the title in `--face-title` `--title-sm`, the note in
  `--ink-soft`. The caption is 280 px wide; on a low screen the strips close in and the caption
  widens to 400 px, so a long caption takes two lines inside the window instead of three. The
  shortcut keys are black tabs on the rim. The wheel appears at once, as before: it does not hang,
  so it does not swing.
- **Small map.** A wooden frame, 6 px, with brass studs at the corners. The frame lies inside the
  map's box (`--map`), so nothing placed around the map moves; the picture in it is 12 px
  smaller (about 135 px on a desktop window 664 px high, 85 on a phone held sideways). The
  keyboard can reach the picture: it takes the gold focus ring, which lies over the frame, and
  there the arrows move the view an eighth of the island at a time, north up. A press with the
  mouse or a finger does not give it the keyboard, so the arrows go on sliding the view after one.
- **Frame rate.** A small wooden sign in the lower right corner, as before: cream figures in 700
  `--size-2xs`, askew by `--tilt-3`.
- **Menus.** The card is a banner on a pole with a forked tail: gules for the first screen, vert
  for Paused, azure for the rest. Title in `--face-title`. Buttons are cloth patches with a 1.5 px dashed stitch in `--ink-soft`, `--space-4` inside the edge (in `--on-dye-soft` on a gules button, `--on-dye` on a quiet one); the main one is gilt; a quiet one is bare, with a cream stitch on the dye; one
  that asks again is dyed gules. Settings choices are small cloth patches, 58 by 48 px at least (48, the size Android asks for under a finger; 44 before 2026-12-14); the chosen one is gilt.
  The field is cloth with an ink stitch, 48 px high. Before a game, the menus hang on the painted wall; over a
  game, the island shows dimmed through `--shroud`.
  The banner itself never scrolls (it would carry its cloth and pole away): its list scrolls
  where the window is too low, standing out `--space-4` into the banner's padding so that the
  tilt, the lift and the focus ring of what is in it are not cut, and what is in it keeps its
  height. A pressed cloth button goes to `--cloth-shade`; a gilt or gules one keeps its dye. A
  line to read (credits, news) that leads nowhere has no stitch. The banner's swing is not held
  after it ends (`animation-fill-mode: backwards`): a banner left on the animation's layer, under
  its own shadow and its buttons', was seen to lose the writing of one button. On a low window the
  titles are `--title-md`, the banner's padding and the list's gap close in.
- **Ending.** A banner of undyed cloth on a pole with a forked tail, over the game dimmed through
  `--shroud`. A band in the winner's colour, `--space-7` high, runs across it under the pole
  (`--space-4` from the top). The title is in `--face-title` `--title-md`, the text in ink
  `--size-md`. The buttons are the menus' cloth buttons, the first gilt; the two share the width,
  the second askew the other way. The banner swings in once when the game is decided, not held
  after (as a menu banner's), and on a low window its padding closes in. The band only repeats
  what the title says, so a light leader colour (the yellow rival, about 1.9 against the cloth)
  needs no edge.
- **Loading veil.** The painted wall, with a banner of undyed cloth on a pole with a forked tail:
  "Making the island ready" in ink, `--face-title` `--title-md`. It does not swing: making the
  island holds the page as soon as the veil is first drawn, and a swing would stay at its first,
  empty frame. Its writing is ink so that it reads on the bare wall where the cloth's pictures
  have not come yet: a fresh page (the next island, trying again, a load) can draw the veil
  before them. Recorded on the built game: the bare frame lasted about 0.1 s, and the cloth, the
  wall and the face were all there before the island was made.
- **Models page.** The painted wall, which scrolls with the page (`background-attachment:
  local`). The head is an azure banner on a pole with a forked tail, as a menu is, holding the
  title in `--face-title` `--title-lg`, the lead in `--size-sm`, the Season and Leader choices
  (cloth patches, the chosen one gilt) and Back (a cloth button). Each kind of model is named on a
  wooden board in `--face-title` `--title-sm`, askew one way, with what it says of them on a
  cloth strip under it, askew the other. Each model hangs on a piece of undyed cloth, `--space-4`
  round its square, its name in 700 and its use in `--ink-soft`; one the game does not draw is on
  `--cloth-shade`. The model cards hang straight: the models are drawn upright into their
  squares on one picture laid over the page, and a card askew would no longer frame its model.
  On a low window the head's title is `--title-md` and its padding closes in.

## States

Every piece that can be pressed has five states:

- default;
- hover (with a mouse only, `@media (hover: hover)`): lifts 2 px, `--lift-time`;
- focus: a 2 px `--gilt-light` ring 2 px out, edged in `--ink` (`outline` plus a `box-shadow`
  ring), on cloth, dye and wood alike;
- active: pushed back to rest, `--press-time`, cloth goes to `--cloth-shade`;
- disabled: opacity .5, no lift.

## Motion

| Token | Value | |
|---|---|---|
| `--swing-time` | 480ms | A banner dropping from its pole and swinging once to rest |
| `--follow` | 60ms | The pennants under the battle banner, one after another, from 140 ms |
| `--follow-from` | 140ms | When the first pennant starts to swing, after its banner |
| `--follow-time` | 360ms | A pennant's own, smaller swing; ease-out |
| `--slide-time` | 260ms | A notice sliding in from the right edge |
| `--slide-ease` | `cubic-bezier(.2, .8, .2, 1)` | |
| `--lift-time` | 140ms | Hover lift, ease-out |
| `--press-time` | 80ms | Press, ease-out |
| `--fade-time` | 160ms | Everything, with reduced motion; ease-out |
| `--share-time` | 0.6s | The power shares (as before) |

The swing is one `@keyframes`: from `translateY(-26px) rotate(-4deg)` and transparent, through
`rotate(2deg)` at 50% and `rotate(-0.8deg)` at 78%, to rest; `ease-out`; `transform-origin` at
the middle of the pole. A pennant's swing is smaller: from `translateY(-8px) rotate(-3deg)` and
transparent, through `rotate(1.5deg)` at 60%, to rest, about the top of the pennant. It plays when a piece first appears: the battle banner when a fight
starts, a menu banner when the menu opens or changes screen (not when the same screen is drawn
again after a choice), a captain banner when that captain joins, the ending. Notices slide; they
fade out as before. Under `prefers-reduced-motion: reduce` every arrival is a 160 ms fade and the
arrow over the chosen army stands still.

Forbidden: idle sway, parallax, blur, a bounce on anything that is not hanging cloth, any new
loop.

## What needs code beyond the stylesheet (all in `src/ui/`)

- `menu.ts` and `screens.ts`: a screen names its dye (gules for the first, vert for Paused), and a
  screen drawn again after a choice is marked so its banner does not swing again.
- `roster.ts`: a captain banner that was already there is marked, so only a new one swings, and
  keeps its tilt.
- `feed.ts`: each notice is marked askew one way or the other when it comes.
- `labels.ts`: a sign's tilt goes at the end of the transform written for every picture.
- `wheel.ts`: the room kept above and below the ring follows the cloth strips' heights, and the
  caption's width comes from the style sheet, measured when the wheel opens.
- `arrow.ts`: with reduced motion the dropped arrow does not come down.
- `game.ts` (the readout's text, agreed 2026-12-13): a readout line breaks only after a "·", so
  what stands between two dots, a number with its name, stays together.
- `power.ts`: the writing on a share takes ink or cream by contrast, not by brightness.
- `ending.ts`: its buttons carry the menus' class, `menu-button`, so they take the menus' look and
  all five states. The card is a modal `<dialog>`, so Tab stays on its two buttons; Escape and a
  press beside them do nothing. Firefox and Safari's engine also stop on the card itself as Tab
  goes round, and it then takes the gold focus ring.
- `index.html`: the veil's words sit in a `<p class="veil-banner">`, so the cloth can hang
  round them.

## How this was reached

The design-system lookup (ui-ux-pro-max, dials: variance 6 from "every panel is hand-painted
cloth ... slight tilts"; motion 4 from "drops from its pole and swings once ... nothing sways";
density 7 from "panels keep to the corners and the middle stays free") proposed a hand-drawn
sketch style with a pink and violet palette, Kalam and Patrick Hand, hard offset shadows and a
`back.out` stagger. Kept: slight tilts on pieces, a 300 to 450 ms arrival with a 60 ms stagger,
reduced motion. Dropped: the palette, the faces and the hard shadow, which fight the approved
thesis (heraldic dyes, Pirata One and Alegreya Sans, soft hanging shadows), and the overshoot
easing, which the thesis keeps for hanging cloth only.
