# Hunger for Power: game plan

## 1. What we are building

Hunger for Power is an original real-time conquest game for one player against computer-controlled
rival leaders. The player starts with a small warband on a generated island and wins by gaining a
decisive share of the island's people and land.

It runs in the browser and as an Android app, from one codebase.

The genre ideas are the starting point: captains, food supply, order postures, delayed orders and
a living population. The name, world, interface, art and sound are our own.

## 2. Ground rules

- **Simulation and rendering are separate.** Code under `src/sim/` imports nothing from Three.js
  or the DOM. Rendering reads the simulation state and sends commands into it. This is what lets
  the graphics be replaced later without touching the rules.
- **The simulation is deterministic.** Fixed timestep, seeded random generator, no `Math.random`
  or `Date.now` inside `src/sim/`. The same seed and the same commands always give the same game,
  which makes tests and save/load straightforward.
- **Models are generated in code.** Terrain, buildings, trees and people are built from simple
  geometry at start-up, with no imported art files. Milestone 12 refines them. Since
  2026-11-24 they are kept in one place, `src/render/models.ts`, with a list, `IN_USE`, that
  says which of them the game draws. The owner chooses between them while the game is being
  built. Since 2026-11-29 a few are models others made, read from files, at the player's
  word, from a page of suggestions he chose from: the town hall, the swords, the bow, the
  scythe, the axe and the sickle, the sheep and the windmill. The GLB files are in `models/`;
  `scripts/import_models.py` (Python and Pillow) turns them into plain coloured triangles in
  `src/render/imported.ts`, which the game draws as it draws its own, and writes who made
  each and under what licence into `src/credits.ts`. Those under CC BY have to be credited:
  the main menu has a Credits screen for that, and it stays in every release.
- **One codebase for browser and Android.** The game is a web build. The Android app is that same
  build inside a Capacitor shell, with no platform-specific game code.
- **Input is abstracted.** Mouse, keyboard and touch are translated into the same game actions
  (select, open the wheel, pan, rotate, zoom) in `src/input/`. Nothing else reads raw input from
  the game surface or the keyboard. Overlay controls, such as the buttons of the command wheel,
  handle their own clicks.
- **Built for phone hardware from the start.** Villagers and soldiers are drawn with instancing,
  the render resolution can be scaled down, and frame rate is checked on a phone from milestone 1.

## 3. Technology

| Part | Choice |
|---|---|
| Language | TypeScript, strict mode |
| Rendering | Three.js |
| Build and dev server | Vite |
| Tests | Vitest, covering `src/sim/` |
| Interface overlay | Plain HTML and CSS over the canvas, no framework |
| Input | Pointer Events, mapped to game actions in one place |
| Android packaging | Capacitor, wrapping the same web build in a native app |
| Saved games | Simulation state serialised to JSON |

## 4. Project layout

```
src/
  sim/            game rules, no rendering
    world/        terrain generation, tiles, pathfinding
    entities/     settlements, villagers, armies, captains, messengers
    systems/      food, jobs, movement, combat, orders, seasons, rivals, victory
    commands.ts   commands from the player and from rival leaders
    campaign.ts   the ten islands of the campaign, and what is carried between them
    state.ts      serialisable game state
    rng.ts        seeded random generator
  render/         Three.js scene, terrain mesh, unit and building views, camera;
                  models.ts holds the models and says which are in use
  input/          mouse, keyboard and touch translated into game actions
  ui/             overlay: top bar, minimap, command wheel, readout, roster, menus
  storage/        saved games, settings and how far the campaign has got, kept on the device
  main.ts         where the page begins: the main menu, or straight into a game
  start.ts        how a game is begun: a new island, or a saved game read back
  shell.ts        what stands around a game: saved games, settings, menus
  game.ts         the game as played: fixed simulation ticks, interpolated rendering
  viewer.ts       the page of models: what the game is drawn with, to look at and choose
tests/            simulation tests
android/          Capacitor Android project, generated
```

## 5. Game rules for the first version

All numbers are first guesses, to be tuned by playing.

### World

- A grid of 128 x 128 tiles with a height per tile corner. The island shape comes from layered
  noise with a falloff toward the map edge. The seed is chosen when a new game starts.
- The land runs off the edge of the map in places, hills included, and is cut there; elsewhere
  the sea reaches the edge. The pull toward sea at the edges is mild on purpose.
- Terrain types: sea, shore, grassland, forest, hill, rock, river. Roads link settlements.
- Movement cost depends on terrain type and slope. Rock and sea cannot be crossed on foot.

### Time

- 10 simulation ticks per second. One game day lasts 10 seconds at normal speed, a season is
  30 days, a year is four seasons.
- Game speeds: paused, 1x, 2x, 4x.
- Seasons change food production (no farming in winter, less fishing and herding) and weather
  slows movement (rain, snow).

### Settlements

- Three sizes by population: hamlet (under 20), village (20 to 59), town (60 and over).
- Each settlement has an owner (the player, a rival, or nobody), a population, a food store,
  a loyalty value and, for most of them, one kind of item that can be made there.
- Villagers are individual entities. Each takes a job that suits the surroundings: farmer,
  fisher or herder, and delivers food to the settlement store.
- Population grows while food is in surplus and shrinks during starvation.

As built in milestone 2:

- About twelve settlements are founded on grassland, at least 14 tiles apart. Each draws a
  reach of 4 to 9 steps, which sets how much land it has and so whether it is a hamlet or a town.
- The ground a settlement stands on is levelled when it is founded: flat at the height of the
  centre as far as the houses reach, easing into the natural slope over the next three tiles.
  Coasts, rivers and rock keep their shape.
- Inside its reach a settlement has house plots near the centre and work sites around them: farms
  on grassland, fishing spots on the coast, pastures on hills. One villager works a site at a time.
- Every settlement has a town hall, its main building: a house of two floors, timber framing
  over stone, under a tiled roof (since 2026-11-29; before, stone walls, a slate roof and a
  tower), on the plot nearest the centre, at a corner of the square. It is drawn larger for a
  village than for a hamlet and larger again for a town. It holds no beds; houses fill the
  other plots.
- A settlement of 30 people or more has a windmill (2026-11-29, at the player's word): on
  open grass or a hillside two to five tiles from the centre, where nobody lives, works or
  walks to work, as near the middle of its fields as there is such a spot, and clear of
  houses where it can be. It goes up when the place reaches 30 people and comes down only
  when it falls below 20, so a few men gone to war do not pull it down. It is only drawn:
  it grinds nothing and changes nothing in the rules. People walk round it. On six islands
  tried, one to six of the twelve settlements have one at the start, mostly three; on forty,
  every settlement of 30 or more had a spot for it.
- House plots are ground nobody walks across. The row and the column through the centre stay free
  as lanes, so every way to work leads out between the houses and never through one.
- Villagers do not walk from tile middle to tile middle. Each aims for a random spot up to five
  tiles ahead on the way, as far as there is a clear straight line, so everyone crosses open
  ground on a line of their own, at any angle. At work they keep moving between spots of the site.
- A villager walks out to the free site that brings the most food for the time the trip takes,
  works there, and carries the food home. Food per trip by season (spring, summer, autumn,
  winter): farm 1, 4, 6, 0; fishing 3, 3, 3, 2; pasture 3, 3, 2, 2. In winter the farmers stay home.
- Once a day everyone eats one food. A settlement holding more than 45 days of food gains one
  villager a day, up to the smaller of its beds (four per house) and its good work sites. A site
  is good when a year of trips to it brings home at least what one person eats; sites too far
  away for that do not count, which keeps a settlement from outgrowing its land.
- A store holds at most 120 days of food. When it is empty, one villager dies for every ten who
  went unfed.
- A farm tile that has been worked within the last year is drawn as a field: earth-coloured
  ground with six rows of crops on it, which are low green shoots in spring, tall and golden
  in summer, pale stubble in autumn and all but gone in winter. Tiles are ploughed east to west
  or north to south in blocks of two by two, which gives a patchwork of strips. How fields
  look since 2026-11-26 is in the section on the visual direction.
- Owners, loyalty and garrisons came with milestone 4 and are described under Orders and
  posture. What a settlement can make, and the mines, come with milestone 7; the making is
  done by an army's own soldiers, not by the villagers.

### Armies and captains

- An army is a captain, soldiers, carried food and equipment.
- Each soldier eats 1 food per day. Carried food is capped by army size. A hungry army loses
  morale first and soldiers to desertion after that.
- The player leads one army directly. Further captains come from the bigger settlements he
  takes, each leading an army of their own.
- **Where captains come from** (built in milestone 6). A bigger settlement that a leader
  takes gives him a captain with a chance of one in two. Bigger means 40 people or more,
  counted when the place is taken, after the fight: a place cut down in the taking has
  nobody left who is fit to lead, which is one more reason to spare its people. A settlement
  is asked once, the first time it is taken at that size. A smaller one is not asked, and
  may still have a captain in it when it has grown. The captain comes forward by the square
  with no soldiers and food for himself for 20 days; his army is his to raise there, by a
  Recruit order. Every captain has a name, and no two the same. The figure of 40 is a first
  one: an island of twelve settlements starts with one to three that large and has up to
  five after a hundred days, which makes one or two captains in a game. By the game's own
  sizes a town is 60 people or more, and an island often has none of those for a long time.
- **What becomes of a captain whose army is beaten for good** (2026-11-29, at the player's
  word: "when one army is defeated, there is 60% chance that captain survives"; before, a
  captain was lost with his army every time). When an army is wiped out, or lays down its
  arms, its captain gets away six times in ten. He comes forward at once in the
  settlement of his leader's that has the most people, alone, the man he was: his name,
  his stripes, food for himself for 20 days, and an army still to raise there. Four
  times in ten he is lost with his men, and so he is where his leader holds no
  settlement for him to get away to. It is the same for a rival's captains. A leader who
  leads his army himself is another matter, and as before: he always gets away while he
  holds a settlement, and comes forward in it the next day, if no captain of his is in
  the field. An army that is only beaten back loses no captain: it runs. The feed tells
  the player of his own captains: "Aldric has got away to Fenton, alone, with an army
  still to raise.", marked on the small map, or, as bad news, "Aldric did not get away."
  `captainGetsAway` in `src/sim/captains.ts`, called where `src/sim/battles.ts` takes the
  beaten army out of the game.

As built in milestone 3:

- The player starts with a captain and 20 soldiers in the fields of one settlement, which is
  theirs from the start, carrying 30 days of food. An army can carry up to 60 days of food for
  everyone in it (30 until milestone 4, which left no room to gather).
- A Move order finds the quickest way on foot over the eight neighbours of each tile, never
  cutting diagonally past ground that cannot be crossed. Sea, rock and house plots cannot be
  crossed. An order for such a tile means the nearest ground within four tiles of it; with none,
  or no way there, the order is dropped.
- Speed in points per tick on level ground (100 points to a tile, 10 ticks a second): grass and
  shore 8, forest and hill 5, river 3. Every three height steps of slope across a tile take one
  point off, down to 2 at the slowest. The route is chosen by these speeds, so an army goes
  around a river when that is quicker and through a wood when going around would take longer.
- On the march an army does not turn at every tile: it heads straight for the furthest point of
  its route, up to eight tiles ahead, that it can reach without crossing slower ground than the
  route itself does.
- Once a day the captain and every soldier eat one food. On a day without food morale falls by
  20; on a day with food it recovers by 5. With no morale left, one soldier in ten leaves on every
  hungry day, until the captain stands alone.
- Soldiers are drawn as a loose crowd, not a formation. Each has an irregular spot of their own
  around the captain, shifts about it slowly, and closes up at their own pace, so the crowd
  strings out behind the captain on the march and gathers again when the army stops. Only an
  army that stands shifts about: on the march everyone keeps the spot he has, and none of
  them is quicker than the army (2026-11-28, at the player's word; before, a man shifting his
  footing on the march went nearly twice the army's pace for a moment). They keep
  off sea, rock and houses. This is how the army is shown only; the rules know one position
  for the whole army. In a fight every one of them has a man of his own: see "Who fights
  whom" in the section on the interface.

### Orders and posture

| Order | Effect |
|---|---|
| Move | Go to a place |
| Attack | Fight an army or take a settlement |
| Recruit | Take adults from an owned settlement into the army |
| Gather food | Take food from a settlement store |
| Leave food | Put food from the army's packs into an owned settlement's store |
| Produce | Have the army make the item the settlement knows how to make, one at a time, for as long as it stays there |
| Offer alliance | Propose peace to an independent settlement or a rival |
| Garrison | Leave soldiers in an owned settlement to hold it |
| Recall | Take soldiers of a garrison back into the army |
| Scout | Reveal an area and report what is there |

Every order carries a posture: passive, neutral or aggressive. For an order that moves food or
people, the posture says how much: a quarter, half or all. For an attack it says how the
attack is fought: without killing, until they yield, or without mercy.

| Order | Passive | Neutral | Aggressive |
|---|---|---|---|
| Gather food | Takes a quarter of the store | Takes half | Takes everything |
| Recruit | Takes a quarter of the able adults | Takes half | Takes all of them |
| Leave food, Garrison, Recall | A quarter | Half | All |
| Attack | No killing: three fifths strength; whoever is struck down is spared | They yield: nine tenths strength; one in two of those struck down is killed | No mercy: six fifths strength; everyone struck down is killed, and no surrender is taken |

Harsh treatment lowers a settlement's loyalty. Low loyalty causes desertions, and people who
will not take up arms for their lord. It does not cost him the settlement: that is his until
another army takes it (2026-11-29, at the player's word; before, a settlement with no loyalty
left and no garrison rose and was independent again). An attack on a village that is fought
without mercy to the end leaves no survivors at all, since everyone in it fights. The way an
attack is fought can be changed at any moment while the fight lasts.

How much food an army can gather differs from settlement to settlement. It is taken from the
settlement's store, and the store follows the land: more fields, fishing spots and pastures mean
more people and more food. This is already so since milestone 2; Gather food in milestone 4
builds on it and needs no separate rule for how much each settlement has.

As built in milestone 4:

- **Owners.** The settlement the player's army comes from is the player's from the start. Every
  other settlement is independent. The others are taken by force; see Combat.
- **Carrying out an order.** An order names a settlement. The army marches to its square and
  carries the order out on arrival, with the posture it was given. A Move order on the way
  cancels it. The army remembers its last posture and offers it again.
- **Gather food** works in the player's own settlements and in independent ones that are not
  hostile. The army takes the posture's share of the store, but never more than its packs have
  room for.
- **Fields.** When an army gathers food, the share of the food taken is the share of the
  settlement's fields stripped bare, nearest fields first. A stripped field gives nothing until
  its crop has grown back, which takes 15 days and does not happen in winter. So gathering
  costs the settlement twice: the food taken now, and the harvest lost while the fields recover.
- While fields grow back and the store still feeds everyone, farmers plough no new land; they
  wait or find other work, so a settlement keeps the fields it has. Only an empty store sends
  them out to break new ground.
- Stripped fields are drawn as bare earth with dark furrows. Their rows grow back taller and
  brighter day by day.
- **Recruit** takes the posture's share of the able adults, who are one villager in two. They
  leave the settlement and become soldiers.
- **Garrison** leaves the posture's share of the soldiers in the settlement. They put their
  share of the army's food into the store and eat from it from then on, before the villagers.
  **Recall** brings the posture's share of them back. **Leave food** moves the posture's share
  of the packs into the store, as far as the store has room.
- Recruit, Garrison, Recall and Leave food are only possible in the player's own settlements.
- **Loyalty** runs from 0 to 100 and says how the people of a settlement stand toward the
  player: hostile under 20, resentful under 40, wary under 60, content under 80, loyal from 80.
  The player's settlement starts at 70, an independent one at 50.
- Taking a quarter of a store, or of the able adults, costs 3 loyalty, half costs 10 and
  everything costs 30, with amounts in between pro rata. The cost follows what was really
  taken, so an army with little room in its packs is resented little. A store is counted as
  holding at least ten days of food, so taking the last scraps of an empty one is a small matter.
- Every day with enough to eat mends 1 loyalty, up to 100 in the player's settlements and up to
  50 in independent ones. Every day people go hungry costs 5.
- A hostile independent settlement hands over nothing. A settlement that has a lord keeps
  him, whoever he is, however little its people love him: "the conquered village can not
  stop belong to me, unless it is conquered by other army" (2026-11-29, at the player's
  word; before, a settlement of a leader's with no loyalty left and no garrison revolted at
  the next turn of the day and was independent again). It changes hands when an army
  takes it, and is nobody's again only when its lord is out of the game altogether. What
  no loyalty costs him: while the settlement is hostile one soldier in five of its
  garrison deserts every day, and its people do not take up arms for him when it is
  attacked. When the store is empty, one soldier of the garrison in ten leaves.
- The rules write a report for every result (food gathered, people recruited, an order
  refused, no way there, deserters). The interface words them for the event feed.

### Order delay

- Orders to the player's own army take effect at once.
- Orders to any other captain are carried by a messenger who travels from the player's army.
  The order takes effect when the messenger arrives, so terrain, distance and weather all add
  delay.

As built in milestone 6:

- Every leader has one army he is with in person: for the player, the one he starts with.
  A command for that army takes effect in the tick it is given. A command for any other
  army of his is given to a messenger, who sets out from the leader's army in that tick,
  wherever it stands by then, and the command takes effect in the tick he hands it over.
  That goes for every command: a march, an order at a settlement, an attack, and a change
  of posture, so the way a captain fights an attack cannot be changed in an instant.
- A messenger runs by the quickest way on foot, at three times the speed of an army over
  the same ground: 24 points a tick on grass, 15 through a wood. He hands the order over as
  soon as he is within a tile of the captain. A captain who has marched on is followed: the
  messenger looks every five ticks where the army has got to and turns after it. A captain
  standing beside the leader has his order in the same tick.
- Orders arrive in the order they were given, and a later one replaces an earlier. Nothing
  recalls a messenger who has set out.
- If there is no way on foot to the captain, no messenger is sent and the order is lost;
  the feed says so. A messenger whose captain's army is gone gives up. A leader with no army
  of his own left has nowhere to send from, and his commands arrive at once.
- The rules can tell in advance about how long a messenger will take between two armies as
  they stand. The wheel shows it before an order is given.
- For trying this out without first taking a bigger settlement, `?captains=2` in the address
  starts the game with that many captains of the player's, each with twelve soldiers, camped
  about 9, 20 and 31 tiles from his own army, and so on. The island is the same with or
  without them.

### Combat

- Resolved continuously while two sides are in contact.
- Strength of a side = soldiers x equipment factor x morale x terrain factor x fed factor.
  The defender gets a bonus for higher ground.
- Each tick a side loses soldiers in proportion to the enemy's strength. A side breaks when its
  morale falls under a threshold. The attacker's posture decides how many of the enemy are
  killed on the way there, and whether his surrender is taken.

As built in milestone 5:

- **Attack** is an order like the others. On a settlement that is not the army's own, the army
  marches for the square but does not get there. The fight begins where it comes within two
  tiles of the first of the place's people who is out at work (2026-11-27, at the player's
  word; before, only at the houses): it stops there, in their fields, and everyone comes
  running to meet it. On the islands tried that is three to seven tiles from the first
  house. It holds on land, and where the people will take up arms for the place at all: an
  army in its boats is not met from the shore, and the people of a lord they resent let
  it pass. Where nobody is out, as in winter or just after a fight, it begins as it always
  did: two tiles from the first house, on whichever side the army comes, at the edge of
  the village. A fight is fought out where it began, however far from the houses that is;
  only another order ends it. On an enemy army, the army goes after it, turns when it moves, and
  falls on it once it is within a tile; both then stand and fight. An army that is set upon
  drops whatever errand it was on.
- **Who defends a settlement.** Its garrison, and everyone who lives there. When the army
  comes up, every villager drops what he is doing, wherever he is, and comes running; what
  was being carried home is lost. People of a settlement that has a lord take up arms for him
  only from loyalty 40. Since the old and the young fight with the rest, a villager under arms
  counts for a quarter of a soldier and falls to half the blows a soldier takes. While the
  fight lasts nobody works and the settlement does not grow. Afterwards those who are left
  stay indoors for some seconds before anyone goes back to work. A deserted place is taken by
  walking in.
- **Strength** of a side = fighters x morale x fed x ground x press. Morale takes away up to
  half: with none left a side fights at half strength. An empty store, or empty packs, leave
  70%. Ground, between armies: a side standing in a river fights at 70%, an army attacked in
  a wood at 120%, and whichever side stands higher gains 5% for every step of height, up to
  50%. Ground, at a settlement: its defenders fight at 150%, for their own houses, and nothing
  else counts, since the two sides meet on the same ground. Press is the way the attacker
  fights: 60% without killing, 90% until they yield, 120% without mercy. What weapons add
  is under Production and weapons.
- **Three ways to fight an attack.** The attacker's posture is the way he fights. Passive is
  *no killing*: the soldiers hold back, at three fifths of their strength, and whoever they
  strike down is beaten, not killed. Neutral is *they yield*: nine tenths strength, and one in
  two of those struck down is killed. Aggressive is *no mercy*: six fifths strength, everyone
  struck down is killed, and no surrender is taken. Those who are attacked always strike to
  kill. So sparing the enemy costs the attacker more of his own men, and an enemy who is the
  stronger can only be beaten by killing.
- **Losses.** Every tick each side lands blows in proportion to its strength; a soldier at full
  strength strikes down one enemy in 400 ticks. Whoever is struck down is out of the fight,
  dead or spared. A side loses 2 morale for every hundredth of its starting number struck
  down, so a force in good heart breaks, at morale under 30, when a little over a third of it
  is down, and the people of a village when a little over a fifth are gone. A broken side
  fights at a quarter of its strength. Those who were spared stay with their village or their army, and
  are back on their feet when the fight is over. Armies get no morale back from meals while
  they fight; a hungry one still loses 20 a day.
- **The people of a settlement flee or fall one by one** (2026-11-29, at the player's word:
  "calculate for every villager if it will flee or be killed"; before, they were struck
  down by a pool of blows like soldiers, and gave in all together when their morale broke,
  once about a fifth of them were down, and a fight without mercy killed every one of them).
  Every tick of the fight each villager under arms is reckoned with for himself. The
  attackers spread over everyone who stands against them as evenly as they can, the
  soldiers of a garrison included: with more attackers, each villager has as many on him as
  the next or one more; with fewer, an attacker is on several and each of them has that
  share of him. A villager is struck down by what lands on him: the blows of one attacker
  (strength, swords, morale, food and the way of fighting all count) times the attackers on
  him, against 200 hundredths of a soldier's blows. Struck down, he is killed or beaten by
  the way of fighting: none killed without killing, one in two until they yield, all
  without mercy; the beaten run. Or he loses his nerve and runs before anybody has laid a
  hand on him: with 20, 25 or 30 chances in ten thousand a tick (no killing, they yield, no
  mercy) for every attacker on him, and that many times more again as six times the share
  of his people who have already gone. Once two in three of those who took up arms have
  fled or been killed, the rest run too, and their part in the fight is over. Whoever ran
  is alive, runs home to his own house, and lives there as before. His chances are drawn
  from the numbers of the fight, its tick and his place among those standing, not from the
  game's own run of them, so the rules can still fight it out in advance exactly. Soldiers
  do not run one by one: a garrison, like an army, fights on when its people have gone, and
  falls or yields whole. Measured over 108 fights on four islands, bands of 10, 20 and 40
  against a small, a middling and the largest free village of each, and set against the same
  fights before: the attacks that win take about as long as before without killing and
  until they yield (84 and 73 ticks against 73 and 61), and a quarter as long without mercy
  (51 against 212); they kill none of the people, about one in six, and about three in ten
  (before: none, one in nine, and all); and a stronger village still beats off a small band.
  `harry`, `land` and `rout` in `src/sim/battles.ts`.
- **The heart of a place lasts** (2026-11-29, at the player's word; before, its people took up
  arms at 70 every time). The people of a place take up arms with the morale they have: 70
  when they have not fought for a while. A fight leaves them with what it left them, a fight
  they won with 20 more, and they get 10 back every day nobody is fighting them, up to 70.
  So a place attacked again within a week of a fight meets the attack weaker; under 30 its
  people fight at a quarter of their strength. The wheel shows a place's morale while it is
  under 70: "30 people · store 400 · loyalty 50 · morale 12". Save format 5; a game saved
  before has every place rested.
- **Falling on an enemy who is fighting for a place** (2026-11-29, at the player's word: "my
  army should attack both parties. If I win, I should not get the village, but should attack
  it again to gain it. But it should have lower morale as it was in the battle already. If
  the opponent wins, he gets the village, as this was its primarily objective in that
  moment"). An army can be sent at an enemy army while that one attacks a settlement, as at
  any other. Once it has caught up, three are in the fight. Its men go for the enemy's, a man
  for a man, and whoever of them is left over falls on the people of the place, who fight
  him as they fight the enemy; those people fight the enemy with the rest of their strength.
  The enemy turns on each of the two as much of himself as that one's share of all who are
  on him. Every side lands blows by its strength as always, split in those shares, and the
  people of the place each flee or fall as above, by the way of fighting of whoever struck
  them. Where the place is the newcomer's own leader's, its people and the newcomer are on
  one side: every man of his is on the enemy, and nobody of the two strikes the other. How
  it ends: the enemy beaten (he yields to the newcomer, or is wiped out): the place is
  nobody's prize; its people go home as shaken as they are, and whoever wants it has to
  attack it. The newcomer beaten off: the place is the enemy's at once, unless it was the
  newcomer's own leader's, whose people fight on for it. The people of the place running
  first, two in three of them gone: the enemy has taken the place, as in any fight for it,
  and the newcomer and he fight on; beating him then does not give the newcomer the place
  either. An enemy who breaks while the newcomer is on him does not run from the place: it
  is the newcomer who takes his surrender, or goes on until he is no more. Measured: twenty
  of the player's against twenty raiders who fight a village of 30 without killing take the
  raiders' surrender and leave the village free, at morale 0; thirty against ten have so
  many men over that the village runs first, the raiders take it and then yield to the
  player. `fightArmies` and `fightForSettlement` in `src/sim/battles.ts`;
  `tests/threeway.test.ts`. The drawing pairs an army with one enemy only: the newcomer's
  men come up to the enemy's, but not every one of them to a man of his own.
- **How it ends.** If the attacker breaks, the attack has failed: the army runs eight tiles and
  will not attack again until its morale is back to 30. Where both sides break at once the
  attack has failed too, so equal forces do not win. If the other side's soldiers break they
  yield, and the attacker has won, unless he is fighting without mercy: then the fight goes
  on until nobody stands, and that can still be lost against a place or an army that is much
  the stronger. The people of a place do not yield: they run, as above, and a place whose
  people have all run or fallen, with no soldiers of a garrison left standing, is taken.
- **A beaten army gets away** (2026-11-29, at the player's word, who found that when he
  attacked another army "they instantly surrender": in his game his own army had fallen
  on a rival's, was beaten back after one tick with two dead, and in the next tick the
  rival fell on it and all of it laid down its arms; before, an army that had broken
  could be set upon in the same breath, and an army with morale under 30 yields the
  moment it is attacked). An army that has been beaten back, from an army or from a
  settlement, has a head start of 300 ticks, three days of the game and half a minute at
  the usual speed: for that long nobody can fall on it. It is the time it takes to run
  its eight tiles, and a little over to be marched on from where it stops. A fight
  another army had with it is broken off; an army that is sent after it keeps after it
  and can fall on it when the time is up; a rival's army lets it go and thinks again
  then. Fed, it gets 15 morale back in those days, which brings most beaten armies over
  30 again, so that what follows when it is caught is a fight and not a surrender on the
  spot. It is an army like any other when the time is up, and at once when it goes to
  fight again itself: one that is still broken then lays down its arms to whoever
  catches it, as before. The wheel says of such an army that it has just been beaten
  back and is running, and for how many more days nobody can fall on it. What has not
  changed: an army that is attacked and already broken, with no head start, yields in
  the tick it is attacked; and a small band against many is beaten in a few seconds
  (ten against thirty-four in five, two in one), sooner where there are archers, whose
  opening volley lands three seconds' worth of arrows at once. `fleeFrom`, `hasGotAway`
  and `HEAD_START_TICKS` in `src/sim/armies.ts`, `engage` and `fightArmies` in
  `src/sim/battles.ts`; `tests/headstart.test.ts`.
- **Changing it while the fight lasts.** The way an attack is fought follows the army's posture
  from tick to tick, so it can be changed at any moment. Against a stronger enemy the attacker
  starts without mercy, and eases off, first to *they yield* and then to *no killing*, as
  soon as the milder way is enough to win: every death weakens the enemy. Thirteen soldiers
  can take a village of 41 in only one way from start to finish, without mercy, which kills
  twelve of its people; by easing off they take it with four dead. Soldiers who have
  already broken yield the moment any mercy is shown, and from the tick mercy is shown no
  more of the people of a place are killed. When the milder way is enough the game does not say: the player judges it by
  who falls. See Foretelling.
- **A settlement taken** belongs to the attacker. Whoever was left of another lord's garrison
  is gone. Its loyalty is 40 at most, or what it stood at before if that was lower, minus the
  cost of its dead by the scale used for recruiting: a quarter of the militia 3, half 10, all
  30. Only the killed count; those who fled live there as before and can be recruited. Taken
  without killing, a village has lost nobody and stands at 40. Taken until they yield, it has
  lost about a sixth of its people, and without mercy about three in ten; never more than
  two in three, for then the rest have run (before 2026-11-29 a place taken without mercy
  had nobody left). The feed says how many fled: "Fendale is yours. 1 of yours died, none
  of theirs. 38 villagers fled."
- **An army beaten** lays down its arms once it yields: of everyone in it who is still alive,
  the spared with the rest, one soldier in two joins the victor with his rations, and the army
  is gone. So the fewer of them were killed, the more join. Fought without mercy to the end
  it is wiped out. Winning a fight adds 20 morale.
- **Breaking off.** A Move order, or any other order, ends an attack at once. A free settlement
  that was attacked and not taken has no loyalty left for the player: it is hostile and hands
  over nothing until that mends.
- **Foretelling.** The rules can fight any attack out in advance from the numbers of the
  moment: who wins, and how many would be killed on each side. The rival leaders choose
  their fights by it. The player is told none of it.
- **Nothing foretells a fight to the player, and nothing counts it while it lasts** (changed
  on 2026-11-23, at the player's wish; until then the wheel said, before an attack was
  ordered, who would win and who would die, and the battle panel said it for each of the
  three ways while the fight lasted). Before the attack the wheel says how many would take
  up arms against it and what the way of fighting means, and no more. Once the fight is
  on, the player sees how it goes on the field: the
  spirit of everyone killed rises in his side's colour, a soldier who is struck down and
  spared leaves the fight alive, with no spirit, and a villager who flees runs for his house. He steers by that. He may start without mercy, ease off
  when the first spirits of the enemy rise, and watch again. For as long as the fight lasts
  the side that is not his is not counted anywhere: not its soldiers, not its people, not
  its morale. His own numbers he keeps. When it is over the feed says who died. The rival
  leaders still reckon their own fights ahead.
- **Raiders.** There are no rival leaders before milestone 8, so the only enemy army is a band
  of raiders a game can be started with, for trying out a fight: `?raiders=30` in the address
  camps thirty of them near the player's army. Nobody leads them. They hold their camp and
  live on the 60 days of food they carry.

### Production and weapons

The rules the player asked for come first. The numbers and details that had to be filled in
to make them work follow under "As built"; they are the player's to change.

- **What a settlement makes.** Most settlements know how to make one kind of item, and only
  that one: bows, swords, boats or a cannon. Swords and cannon need a mine near the
  settlement. Some settlements make nothing.
- **Producing.** The player presses the main building of a settlement and orders the army to
  make what that settlement can. The army goes to the centre of the settlement and its
  soldiers set to work. The work goes on for as long as the army does not move; marching off,
  or any other order, ends it.
- **Fetching.** The soldiers fetch what is needed themselves, and are seen doing it: they
  walk out to the forest for wood, or to the mine for ore, and come back with it. At the
  tree, or in the mine, they spend about three seconds gathering before they turn for home.
- **Wood and ore run out.** The trees that were used for bows or boats are taken off the
  map. A mine has a limit too. How many swords and cannon can be made in all follows from
  the size of the island.
- **One at a time.** Items are made one by one, and each goes to one member of the army as
  soon as it is done, so the army is armed soldier by soldier. The captain is always served
  first, with a sword, a boat or the cannon. He never carries a bow.
- **The cannon** is one of a kind: an army can make only one, it takes much longer than
  anything else, and only the captain can have it.
- **Who carries what.** A soldier has a bow or a sword, never both. The captain can have a
  sword and the cannon. A boat is apart from all that: everyone can have one, whatever else
  he carries.
- **Bows** make soldiers archers. An archer shoots arrows, and stands where he is while he
  does: he does not run at the enemy.
- **Swords** give a soldier more attack power. That is a sword of steel, which has to be
  made. The wooden sword every soldier is drawn with until then adds nothing, and the
  rules do not know of it: see "What people have in their hands".
- **The cannon** is the only weapon that hurts several enemies at once.
- **Boats** let soldiers cross water. Where an army takes to the water, the soldiers who have
  no boat do not cross with it: they look for a way around by land. Where there is none they
  stay on the shore and keep trying.

As built in milestone 7:

- **Which settlement makes what** follows from its land, and is fixed when the island is
  made; the island itself is the same as before. A settlement with rock within nine tiles
  that can be walked to has a mine one time in three, and then makes swords, or the cannon
  if it has 40 people or more. Otherwise, with a wood within eight tiles: boats if it lies
  on the coast, bows if not. Otherwise nothing. Where that leaves the island without one of
  the four, a settlement that could make it is given it, as long as it makes nothing or
  makes what another place makes as well: the cannon goes to the biggest such place, the
  others to the one with the shortest way to fetch. On the island of seed 123, five places
  make bows, three boats, two swords, one the cannon and one nothing.
- **Boats on every piece of land** (2026-11-29, at the player's word: "on one map I am on the
  island, but don't have village with a boats"; before, boats were made somewhere on the
  island, and on 32 of 300 islands tried a leader, 20 times the player, started on a piece of
  land where none was made, while other settlements lay across the water). Where settlements
  stand on more than one piece of land, every piece with people on it has a place that makes
  boats: where none does, one is given them, one that makes nothing first, then one on the
  coast, then one whose item another place on the island makes too; with a wood within eight
  tiles, or failing that within 24 on the same land, so that it may be inland. On an island
  with limits to how many places make things, those places are kept first. The player starts
  from the settlement drawn for him unless its land has no place that makes boats while
  others are settled across the water; then from the next one, in order, whose land has one.
  Of 300 islands tried, 189 have people on more than one piece of land: no leader starts
  where he cannot leave, and 30 of 492 such pieces have no boats, those with no wood, or
  whose places all make what nobody else makes; nobody starts on them, and whoever comes
  comes by boat. A game saved before is read with a place that makes nothing on such land
  set to make boats, where it has one. `boatsOnEveryLand` in `src/sim/crafts.ts`,
  `startFrom` in `src/sim/state.ts`; `tests/boatyards.test.ts`. Save format 6.
- **Mines** are new on the map: a timbered opening in a bank of rock with a heap of ore in
  front, on the ground at the foot of the rock where the way from the settlement ends. A
  mine is driven into the hillside and looks out downhill. The heap shrinks as the mine is
  emptied, and is gone when the mine is worked out.
- **Where.** Only in the player's own settlements, like Recruit and Garrison.
- **How the work goes.** Where nothing lies ready to make an item from, a party of three
  soldiers goes for it first: out to the wood or the mine at ten ticks a tile, a stop of 30
  ticks (three seconds) at the tree or in the mine, and home again. Nothing is made while
  it is out. It brings enough for three items; the cannon takes a load to itself. Then the
  items are made one after another: a bow 20 ticks (about five hours), a sword or a boat
  40 (about ten hours), the cannon 600 (six days). When the load is used up the party goes
  again. Taken over many, an item takes its making and a third of a trip. At Corholm, whose
  mine is ten tiles off, a trip takes 23 seconds and a sword about 28 hours, and arming an
  army of twenty takes about three and a half weeks, during which the army eats; at
  Haldale, with the wood at its door, twenty bows would take about a week.
- **Leaving off.** The work counts only while the army stands in the settlement. An item
  that was begun when the army is sent elsewhere is lost, with what it was being made
  from, and a party that is out comes back with the army. What the party had taken by then,
  its stop at the tree or in the mine being over, is the settlement's all the same: it lies
  ready there for whoever makes things next, and so does what is left of a load when
  everyone has his item.
- **Trees.** Every load of wood is one tree felled: it is gone from the map, and a stump is
  left. One tree makes three bows or three boats, so twenty bows cost seven trees. A tile
  of forest has two trees. When both are down the tile is open grassland, quicker to march
  over and no cover in a fight, and the next party goes to the nearest wood that is left
  within eight tiles of the settlement. When there is none, the settlement can make no
  more. Trees do not grow back.
- **The mines' limit.** How many swords and cannon can ever be made on an island follows
  from its size: one sword to every 60 tiles of land, one cannon to every 2500. Land is
  every tile that is not sea. The ore for them is shared out evenly among the island's
  mines of each kind, the first having one more where it does not divide, and no mine is
  empty. So more mines do not make more swords, only more places to make them. The
  islands made so far have 6100 to 9800 tiles of land, which gives 102 to 163 swords and 2
  to 4 cannon. The island of seed 123 has 7294: 122 swords, 61 in each of its two sword
  mines, and 3 cannon. When a mine's share is fetched it is worked out for good, and the
  settlement can make no more.
- **When it stops by itself.** When everyone who can carry the item has one: every soldier
  without a weapon for bows and swords, with the captain for swords; everyone for boats;
  the captain for the cannon. A soldier who has a bow is not given a sword in its place, nor
  the other way round. The feed then says how many were made. It also stops when the mine
  is worked out or the wood is gone, and the feed says which.
- **Swords:** a soldier with a sword counts as one and a half soldiers in a fight. The
  captain's own sword adds as much, for as long as he has soldiers.
- **Archers** count as one soldier each, but they stand behind the others: blows fall on
  those in front first, and on the archers only when nobody else is left. When a fight
  begins, the archers of both sides loose a volley before anyone comes to blows, worth
  three seconds of their fighting, which nobody can answer.
- **The cannon** fires every five seconds of a fight, the first time after five seconds,
  and each shot strikes down three of the enemy at once. It cannot spare anyone: all three
  are dead. So it stays silent in an attack that is fought without killing. The cannon of
  an army that is attacked always fires.
- **Boats:** an army takes to the water as soon as its captain has a boat, and he is served
  first. Routes are then found over water as well as land, whichever way is quicker. On
  water an army moves at the pace of a march through a wood. Recruits come without boats.
  The boat of a soldier who is killed is lost.
- **Messengers** always have a boat, so an order reaches a captain across water.
- **Those left behind** where an army puts out are a band without a captain, on the shore
  where it left. It takes no orders. Once a second it looks for a way by land to where its
  army stands, or, while the army is on the water, to where the army is going, and sets off
  when there is one. Where there is none it waits and keeps looking. Once it stands within
  a tile of its army, the army being on land and not in a fight, the two are one army
  again, with their food and their weapons together. Their weapons part with them in
  proportion; the soldiers who cross are the ones with boats.
- **Hunger of those left behind.** Food is carried by the soldiers, so when an army parts at
  the water the food parts with it, by heads, the captain counting as one. Each part eats
  what it carries. When those left behind have eaten theirs, the ordinary rule for a hungry
  army holds for them: morale falls by 20 a day, and after that one in ten leaves every
  day. So they do not wait for ever. They wait for as long as their food lasts, and then
  they melt away. Their name tag shows how many days they have left, and the player can go
  back for them.
- If a band left behind is attacked, it defends itself like any army. If the army it
  belongs to is destroyed, it goes home and is gone.
- **Losing items.** A soldier who is killed, deserts or stays behind as a garrison takes
  his items with him. Deserters and garrisons are drawn among all, so armed and unarmed go
  in proportion. In a fight it is those in front who fall, with a sword or without, and the
  archers last. Soldiers who were struck down and spared keep what they carry. Recruits and
  soldiers who come over from a beaten enemy come with nothing.
- **Who else.** Villagers who defend their settlement have no weapons. Raiders have none.
  Rival leaders, from milestone 8, arm their armies by the same rules.
- **Foretelling.** Where the rules fight an attack out in advance, as the rival leaders do
  before they choose one, swords, the volley and the cannon count as in the fight itself.
- For trying this out without first making anything, `?bows=8&swords=6&boats=20&cannon=1` in
  the address starts the player's own army with those items. Where swords or boats are asked
  for, the captain has one too.

### Weather

What the player agreed to for milestone 9:

- Rain and snow slow a march. A messenger is slowed with everybody else, so an order to a
  distant captain takes longer in bad weather.

As built in milestone 9:

- **The sky** is the same over the whole island, and comes in spells. A clear spell lasts
  one to four days, rain or snow half a day to two days. When a spell is over the next is
  drawn by the season. Of a hundred spells, 35 bring rain in spring, 15 in summer and 50
  in autumn; in winter 50 bring snow and 10 rain. A game begins under a clear sky.
- **How much of the time.** Measured over ten years on three islands: it rains 14 to 24
  days in a hundred in spring, 7 to 9 in summer and 30 to 39 in autumn; in winter it snows
  on about 31 and rains on 7. The sky turns about 28 times a year, every four days or so.
  Wet spells can follow one another: the longest of those thirty years lasted fourteen
  days. Snow that began in winter may fall a day or two into spring.
- **What it does.** A march keeps three quarters of its pace in rain and three fifths in
  snow. That goes for armies, for soldiers left behind at the water and for messengers, on
  land and on water alike, and for the rivals' as for the player's. What is lost is
  spread evenly over the ticks, so the share is exact on every kind of ground and the
  march stays even. The way taken is the same as under a clear sky.
- **What it leaves alone.** Fights, the making of things and the parties that fetch for it,
  and the villagers at their work. The island lives the same with weather or without, but
  for how fast people march: the weather has its own run of chances.
- **Foretold.** The time a messenger is said to take, on the wheel and in the feed, counts
  the weather as it is at that moment. The rival leaders do not reckon with the weather.
- For looking at things without it, `?weather=0` in the address keeps the sky clear.

There is no trade in the game. It was planned for this milestone, as an order that swaps
food for goods at a settlement, and was dropped on 2026-11-23 at the player's wish.

### Sheep

Added on 2026-11-29 at the player's word: sheep here and there on the map, not many, and an
army that kills one gets some food.

- **Where.** An island of the usual size has twelve sheep; a smaller or larger one has its
  share by area. They graze in pastures of three: tiles of open grass, hillside or shore,
  with open grazing around them, at least seven tiles from the middle of any settlement,
  four from anywhere its people live, work or walk to work, and twelve from one another.
  On the islands tried there were four pastures each.
- **What they do.** A sheep stands grazing, and now and then ambles to another spot within
  1.3 tiles of the middle of its pasture, at a quarter of the pace of an army over grass.
  Sheep belong to nobody and do nothing else.
- **An army that comes upon one,** its captain within 0.7 tiles of it, on land, not in a
  fight, and with room in its packs, kills it: 40 food, a day's eating for forty, or as
  much as it has room for. One sheep a tick: standing in a flock it takes them one after
  another. An army whose packs are full lets them be. Any army does it: the player's, a
  rival's, a band left behind at the water. The player is told of his own in the feed:
  "Your army has killed a sheep: 40 food." There is no order for it; he sends the army
  to where the sheep are.
- **They come back.** On a day the island has fewer than its number, one comes back with a
  chance of 20 in 100, to the pasture with the fewest, and never to one with an army within
  four tiles. So a sheep killed is back in five days or so, and an army camped by a pasture
  does not live off it.
- They have a run of chances of their own: the island and all on it is the same with sheep
  or without, until an army eats one. A game saved before there were sheep (save format 3
  and older; sheep came with 4) is read with the sheep a new game on that island has. The rules
  are `src/sim/sheep.ts`, the tests `tests/sheep.test.ts`, the drawing
  `src/render/flock.ts`.

### Rivals

- One to three rival leaders, using exactly the same commands as the player.
- First version of their behaviour is a priority list: stay fed, recruit, take the nearest
  weakest settlement, keep away from stronger armies.

As built in milestone 8:

- **How many.** A game has two rivals unless its address says otherwise: `?rivals=1` for one,
  up to three, `?rivals=0` for none. They are called Tolgar, Maelis and Harrow, and wear
  purple, yellow and teal. The player is red. Raiders, who follow no leader, stay blue.
- **Where they start.** Each starts as the player does: himself and twenty soldiers with
  food for thirty days, in the fields of a settlement that is his from the start, at loyalty
  70. It is the free settlement furthest from every other leader's. Where the island
  allows, it is one he can march out of to at least three other settlements, and one at
  least half the size of the player's. Where a rival starts is not left to chance, so the
  island and the player's start are the same with or without rivals.
- **The same commands.** What a rival wants done is a command like the player's and goes the
  same way: his own army has it at once, a captain of his gets it by messenger. He gets
  captains as the player does, from bigger settlements he takes.
- **What an army of his does.** Every two seconds each of his armies is thought about, unless
  an order is on its way to it. The first of these that applies is what it does:
  1. Set upon by an army it cannot beat off, it gets away: to a settlement of his that is
     out of that army's sight, or straight away from it.
  2. In an attack of its own, it fights the mildest way that still wins, weighed again every
     two seconds: no killing before they yield, they yield before no mercy. When no way
     wins any more it breaks off and goes home.
  3. With food for fewer than eight days, and the days it takes to march to where food is,
     it fetches food from a settlement of his: the one that gives most over what the army
     eats on the way. It takes a quarter or half, never all, and only where that leaves the
     place twenty days of food and a loyalty of 40, from where people still take up arms
     for their lord. An army with under two days left is less careful: eight days, and a
     loyalty of 25. It takes nothing from free settlements or from another leader's.
  4. From an army within seven tiles that would beat it, it withdraws to a settlement of
     his that is out of that army's sight, where there is one.
  5. An army that has come within seven tiles of a settlement of his, or is fighting his
     people or his soldiers, it falls on, if it can win at the cost of at most three in ten
     of its soldiers, in the mildest way that wins. It lets go once that army is eleven
     tiles off. It does not hunt armies anywhere else, and leaves a captain who stands
     alone be.
  6. A captain with fewer than eight soldiers raises more.
  7. It takes a settlement. Of the five nearest it can march to that are not his, it picks
     the cheapest in marching and in soldiers lost, one soldier counting like a day and a
     half of marching. A free place comes before one that has a lord, which counts thirty
     days further off: a rival takes the free land around him before he goes to war over
     any. A place he could only take by killing everyone in it counts fifteen days further
     off. He leaves alone a place another army of his is out for, one that lies under the
     eyes of an army that would beat him, and any he cannot take at the cost of at most
     three in ten of his soldiers. He attacks in the mildest way that wins.
  8. He takes his time. After a leader has taken a place, no army of his sets out for
     another for ten days.
  9. With nothing to take, it raises soldiers, then makes weapons where a settlement of his
     makes any, then fills its packs to thirty days, then goes home. Soldiers it takes only
     from a village that stays three quarters full, keeps at least ten people and a loyalty
     of 40; and a leader raises none once he has twenty and one more for every three
     villagers of his. So what a rival recruits is what his villages grow.
- **Rivals and the water** (built on 2026-11-24, at the player's word). Where a place that
  is not his lies on land he cannot march to, an army of a rival's with nothing better to
  do, resting after a place taken or too weak for what is in reach, makes boats in a
  settlement of his that builds them: weapons first where it lacks any, then a boat for
  its captain and one for every soldier. Boats that are begun are finished before the
  army marches again, unless it is hungry or threatened. Only an army in which everyone
  has a boat is sent across water; from then on it goes wherever the nearest place worth
  taking is, by land or by sea. And only such an army takes to the water at all, even
  for a short cut across a bay: an army of the player's with boats for some of its
  soldiers leaves the others on the shore, which is his to choose, but nobody led by a
  rival is left behind. A rival who holds no settlement that builds boats stays
  on his shore, and on an island that is one piece of land nobody makes any. The
  computer leads the player's armies by the same rule under `?lead=ai`.
- **What rivals do not do yet.** They leave no garrisons, so a place they have taken is
  held by its people alone.
- **Another leader's settlement** hands over no food: Gather food works in a leader's own
  settlements and in free ones, as before.
- **When a place is taken,** anybody else who was fighting for it has lost the people he was
  fighting: his attack is over, and he has to begin again against its new lord.
- **Loyalty** in a settlement that has a lord is toward that lord, whoever he is. In a free
  one it is toward the player's armies, as before; a rival's failed attack is not held
  against the player.

### Victory

- Balance of power = each leader's share of the island's population, counting owned settlements
  and armies.
- The player wins on reaching two thirds. The player loses when their own army is destroyed and
  they hold no settlement.

As built in milestone 8:

- **A leader's power** is everyone who lives in his settlements, the soldiers who hold them
  for him, and the soldiers of his armies. Captains are not counted. The island's whole is
  everyone on it: the people of free settlements and armies that follow no leader too.
- **Two thirds wins.** A leader who holds two thirds of everyone on the island has it. For
  the player that is the game won. For a rival it is the game lost: this is an addition to
  the rule above, which spoke of the player only.
- **Beaten.** A leader with not one soldier in the field and nobody left in any settlement
  of his is out of the game. A captain of his who is left alone goes with him, and an empty
  place he held is nobody's. For the player that is the game lost. A beaten rival is gone,
  and the game goes on.
- **Coming back.** A leader who has lost every army but still holds a settlement comes
  forward again at the next turn of the day in the biggest of them, alone, with food for
  twenty days; his army is his to raise there. This too is an addition: without it, losing
  the army would have been the end whatever was still held.
- **Decided once.** The outcome is settled the first time one of these happens. The island
  lives on after it, and the player may play on, or watch.
- **How games go**, with the computer leading both sides by the rival's own rules against
  one rival: of seven islands, two were won, on days 106 and 180, three lost, between days
  94 and 137, and two were still open after 300 days. With two rivals and a player who does
  nothing at all, he was beaten between day 90 and day 160 on five islands of six. The
  free land lasts about ninety days: in twelve games with two rivals, the first settlement
  taken from another leader fell between day 64 and day 122 in eleven, and on day 29 in
  the twelfth. The island's people stay about as many as they were, or grow.

### Campaign

Built in milestone 11. The rules the player asked for come first. What had to be filled in to
make them work stands under "As built": it was chosen while building, and is the player's to
change.

- **Islands in a row.** The game has a number of islands, and the player plays them one after
  another. Each is a little harder and a little more complex than the one before.
- **The first island** is the smallest, and nothing is made in any of its settlements. It
  is a quiet one: no rival is after it.
- **Settlements that make nothing.** On any island some settlements may make nothing at all.
- **Ten islands** for a start.
- **Stripes.** A captain has military stripes, and carries them from one island to the
  next. What the stripes do is left for later.

As built:

- **One at a time.** An island opens when the one before it is won. One that has been won
  can be played again. How far the player has got is kept on the device, apart from any
  saved game.
- **Every island is always the same island.** Each has a seed of its own, picked by trying
  seeds until the island suited what that level is for: it has as many settlements, and as
  many that make something, as the table says; on an island without boats every
  settlement can be marched to from the player's own; and where land lies across the
  water, boats can be made on the player's side of it.
- **Stripes are all that is carried over.** Every island begins as a game begins now: the
  player with twenty soldiers, in a village of his own. Soldiers, food and what was made
  stay behind.
- **How a stripe is earned.** When an island is won for the first time, every captain of
  the player's who is alive on it gets one stripe. Winning an island again gives none. A
  stripe is a band around each of the captain's sleeves, gold on the player and steel on
  his captains, and a short bar beside his name on his plate; the readout counts them
  too. The first five are on the upper arm, the next five on the forearm, and the sleeve
  has room for no more. A stripe earned on an island shows from the next island on.
- **Who carries them.** The captain of the player's first army is on every island, so his
  stripes say how many islands have been won. A further captain who is alive when an
  island is won is kept, with his name and his stripes; one whose army was destroyed on
  the way is gone for good. On a later island a kept captain is the one who comes forward
  when a bigger settlement gives the player a captain, before any new man, the one with
  the most stripes first. So an island is no easier at its start for the captains won
  before. An island that is lost, left, or played again after it was won changes nothing
  in who is kept.
- **What stripes do:** nothing yet.
- **Won and lost as now:** by two thirds of the island's people. An island that is lost is
  tried again. The quiet first island is won the same way, and is lost only by a player
  who loses every soldier and everyone in his settlements.
- **What grows from island to island:** the size of the island and the number of its
  settlements; the number of rivals, and how little they rest between the places they take;
  what can be made, and in how many of the settlements; the weather.

| Island | Tiles a side | Settlements | Rivals | A rival rests | What is made | Weather | New on it |
|---|---|---|---|---|---|---|---|
| 1 | 64 | 5 | none | | nothing | none | Marching, food, recruiting, taking a village in the three ways, with nobody else after the island |
| 2 | 72 | 6 | 1 | 20 days | nothing | none | The first rival; a bigger place to take, and with it perhaps a captain |
| 3 | 80 | 7 | 1 | 15 days | bows, in two settlements | none | Making things; archers |
| 4 | 88 | 8 | 1 | 10 days | bows and swords, in three | rain and snow | A mine; weather |
| 5 | 96 | 9 | 2 | 10 days | bows and swords, in four | rain and snow | Two rivals |
| 6 | 104 | 10 | 2 | 10 days | bows, swords and boats, in six | rain and snow | Land in more than one piece; boats |
| 7 | 112 | 11 | 2 | 10 days | all four, in most | rain and snow | The cannon |
| 8 | 120 | 12 | 2 | 7 days | all four, in most | rain and snow | Rivals who rest less |
| 9 | 128 | 12 | 3 | 7 days | all four, in most | rain and snow | Three rivals |
| 10 | 128 | 12 | 3 | 5 days, and they start with thirty soldiers | all four, in most | rain and snow | Everything at its hardest |

  Their seeds, the first island first: 1, 2, 9, 5, 24, 23, 6, 12, 4, 7. They are in
  `src/sim/campaign.ts`, with everything else in the table.

- **A free game** stays beside the campaign: any island by its seed, with the number of
  rivals and the weather as the player chooses.
- **Islands of other sizes.** A game can be asked for with a map of any size from 32 to
  192 tiles a side, and with any number of settlements. A smaller map is a smaller
  island, not the same one drawn small: the coast, the hills and the woods are as large,
  in tiles, as on a map of 128, so its slopes are no steeper. It has fewer rivers, by its
  area. The captains at the table are as much smaller as the map is.
- **What is made, island by island.** An island can be asked for with some of the four
  items only, and with things made in no more than so many settlements. A place that
  would have made something that is not allowed makes the nearest thing that is, swords
  for the cannon and bows for boats, or nothing. Where more places make something than
  allowed, those that keep their craft are chosen item by item in turn, the shortest way
  to the wood or the mine first, so the island has every item it may have.
- **How long a rival rests, and how many soldiers he starts with,** are the island's own.
- **In the menus.** Campaign on the main menu opens the row of islands: those that are
  won say so and can be played again, the next is marked, the rest cannot be pressed.
  Each has a few words on what is new on it. The screen says how many islands are won,
  how many stripes the player has, and which captains are kept, each with his stripes.
  "Start over" forgets all of it, and asks first.
- **At the end of an island.** Won for the first time: who has earned a stripe, and that
  the next island is open; one button goes on to it, the other plays on. Won again: that
  nobody earns a stripe this time. Lost: one button tries the island again. The win is
  counted the moment it is shown, and once.
- **In a game.** The menu of a game on a campaign island has "Restart island", which
  asks first. The lists of saved games call such a game "Campaign island 4", and any
  other "Island" with its number. A captain who was kept comes forward with a notice of
  his own in the feed: "Edda, with 4 stripes from the islands before, comes forward at
  Nordale to lead an army for you again."
- **The island runs the same course whoever comes forward:** the name of a new man is
  drawn whether he is wanted or not, and no new man is called what a kept captain is.
- **A game saved before there was a campaign** is still read: it is none of the
  campaign's islands, and nobody in it has a stripe.
- **Rivals cross the water** on the islands with land in more than one piece: see "Rivals
  and the water". On island 6, led by the computer, a rival has boats for his whole army
  after two months and takes a village on the other piece of land in the third.
- **How hard each island is** has been set by its numbers and not by playing: led by the
  computer, the player wins islands 1 to 5, stands undecided after 400 days on 7, and
  loses 6, 8, 9 and 10, which says the islands grow harder and not whether a person
  wins them.
- **Confirmed by the player on 2026-11-24:** "Start over" forgets the captains with the
  islands.

## 6. Interface

The 3D world fills the window and every control is overlaid on it.

| Element | Position | Purpose |
|---|---|---|
| Top bar | Top edge | The menu button, the date, the balance of power with one coloured part per leader, and the buttons that pause the game and set its speed |
| Minimap | Bottom left | Ownership colours and army positions, and the outline of the board; click or tap to move the board there |
| Captains | Standing behind the far and right sides of the table round the board, in the world | One figure per own army, turned toward the player across the map, visible down to where the table hides him. His name plate, with soldiers, food and morale, stands in a column along the left edge of the window, under the bar; click or tap either to select. They are the army roster |
| Readout | Left, at the foot of the column of plates, just above the small map | The army that takes the orders, and details of whatever was last selected |
| Command wheel | At the cursor or finger | The orders valid for the chosen target, with the posture switch in its centre |
| Event feed | Top right | Short notices: settlement captured, army starving, order delivered; a press on one goes to where it happened |

Controls:

| Action | Mouse and keyboard | Touch |
|---|---|---|
| Select an army or settlement, inspect a villager | Left-click | Tap |
| Give an order: on open ground the army marches there, on a settlement or an enemy army the command wheel opens | Right-click | Long press |
| Turn the island a quarter of a turn | Right- or middle-button drag, or Q and E, a quarter a press | Two-finger twist |
| Zoom | Mouse wheel | Pinch |
| Pan | Left-button drag, W A S D or arrow keys (not the mouse resting at the edge of the window, since 2026-12-14) | One-finger drag |
| Pause | P, or the pause button in the top bar | The pause button in the top bar |
| Game speed 1x, 2x, 4x | 1, 2, 3, or the speed button in the top bar | The speed button in the top bar, which goes from 1x to 2x to 4x and round again |
| Change how an attack in progress is fought | Z, X, C, or the buttons of the battle panel | The buttons of the battle panel |
| Choose which army takes the orders | Click a captain, his name plate, or his army on the map | Tap a captain, his name plate, or his army |
| Open the menu | Escape, or the menu button in the top bar | The menu button in the top bar |
| Bring the view to another part of the island | Click or drag on the small map | Tap or drag on the small map |

- **The captains at the map** (built in milestone 6). The world is a map on a table, and the
  player's captains stand around it as people stand around a table with a map on it. Since
  2026-12-12 the table is drawn (see "The table" under Visual direction); before, only the
  map was, and the captains at its sides. No legs and no room are drawn. They
  are figures in the world, not pictures on the screen: each has a head, a body, arms and
  legs and wears a uniform in his leader's colour, and everything of him shows down to where
  the map hides him. His arms hang straight down at his sides, however he leans, neither out
  from his body nor bent at the elbow, and swing a little while his army marches (since
  2026-11-30, at the player's word; before, they reached a little forward, the hands on the
  edge of the table, and then for a while hung a little out from his body with the elbow a
  little bent; his shoulders are a little wider for it, and the hilt of his sword hangs
  further back, clear of his hand). Since 2026-11-30, at the
  player's word, he is drawn in more detail and shows down to the edge of the board in front
  of him: the line that edge makes in the picture, where it is lowest across his width, most
  often the sea; before, he was cut off level at his hips, and where the edge in front of him
  was lower he hung over nothing. His coat reaches to the knee, open in front over pale
  breeches, belted, with a sash from one shoulder knotted at the other hip, a row of buttons,
  medals on his left breast (the player a gold star over two), fringed epaulettes, cuffs
  edged in gold or steel, a high collar with a white stock, and a cloak down his back; he
  wears riding boots, and his sword hangs in a scabbard at his hip until he draws it to
  fight. The captains are hard men and look it (since 2026-11-30, at the player's word;
  before, half of them were clean-shaven and their brows rose in the middle as if they were
  worried): a heavy square jaw, a brow that juts, a big nose, narrowed eyes under brows drawn
  down into a scowl, a grim mouth with its corners turned down, and hair under what they
  wear on their heads. By the captain he has a full beard, a goatee, a heavy moustache whose
  ends hang past the mouth, or stubble (the player a full beard), and a scar across an eye,
  a scar down a cheek, a black patch over an eye he lost, or none (the player a scar down
  his cheek). Over his shoulders lies a shaggy mantle of dark fur, the player's ermine,
  white spotted with black. A captain wears a steel helmet with a crest, a guard over the
  nose and guards over the cheeks; a helmet of dark iron with horns; or a cap of fur with a
  badge. He stands so that the edge of the table in front of him crosses him at his waist,
  at the buckle of his belt, and is seen from the waist up (since 2026-12-11, at the
  player's word; until 2026-12-12 it was the edge of the map, and he rose and sank with it,
  no higher than the picture had room for over his head; before 2026-12-11, he stood with
  his hips level with the middle of the board, so that the edge crossed him anywhere from his
  chest to his boots). The table lies level, so the captains all stand as high, and rise and
  sink with it. He is far larger than anything on the map, as a man is beside a map: beside the whole
  island about 63 tiles from his hips to the top of his head (since 2026-12-12, two thirds of
  the 95 of the day before, when the map came to be drawn half as big again and he no
  bigger; from 2026-12-11, at the player's word, three times as tall as before, in two steps:
  first half as tall again, then twice that; from 2026-11-30, when the board came to be seen
  square on, about 32; before that, 45 beside the island seen as a diamond, as big in the
  picture as the 32). Since 2026-12-12 the picture leaves room for all of him, up to just
  under the bar, and the map lies in the lower part of the picture under the captains, as in
  the player's picture of a map on a table: from his waist to the top of his head a captain
  at the far side is about a quarter as tall in the picture as the map is wide (earlier that
  day, two fifths, with room over his head for his name plate too; on 2026-12-11 the picture
  had room only for captains half as tall, and they reached up past the far edge of the map).
  Since 2026-11-29 the table is in keeping with the board, the part of the map in the
  picture, and he stands at it as big beside it whatever it holds, so that he stays the same
  size in the picture while the map moves under his hands.
- **Where they stand** (since 2026-12-12, at the player's word, after a picture of a map on a
  table with a captain behind it: "captains can exist 2 on the top and 2 on the right side",
  with "some distance between map and them"; from 2026-11-30, when the board came to be seen
  square on, at its left and right sides, the player at the left, a step back from the edge
  of the map; before, around the two far sides of the board seen as a diamond). They stand
  behind the table, at its far side, along the top of the picture, and at its right side,
  which runs down to the right from the far corner, the table between them and the map. The
  player himself stands behind the far side, to the left, as the captain in the player's
  picture does; his first captain behind the right side, nearest the far corner; the next
  behind the far side, nearest that corner, over the far part of the map; and the next
  further down the right side, nearer the player, in front of the lower part of the one
  behind him in the picture. A fifth and sixth stand further out along the same two sides,
  and a seventh behind the first. Each faces the near corner of the board, so that he is
  turned toward the player as well as toward the map, and the edge of the table in front of
  him hides him from where its line passes him downward. When the map is turned they keep
  their side of the table, so it is the map that turns in front of them. They keep right of
  the name plates along the left edge of the window. They are in the picture at every zoom (before 2026-11-29
  they stood at the far sides of the whole map, and close to the ground they were out of
  sight).
- The player wears a circlet of gold and gold on his shoulders; the captains differ in what
  they wear on their heads and on their faces. Each looks down at the map, at where his army is, and holds
  himself as his army is doing: he shifts from foot to foot while it marches, strikes with
  his sword in a fight, and hangs his head, his colour faded, when it has nothing to eat.
  While an order is on its way to him he looks up from the map, at the player.
- **Name plates.** Every captain has a plate with his name, his soldiers, what his army is
  doing, and its food and morale. The plates stand one under another along the left edge of
  the window, under the bar, the player's first, so that every captain can always be reached
  (since 2026-12-12, at the player's word: "Army and captain info you can put on the left
  above the map"; before, a plate floated over its captain's head while he was in the
  picture, and waited at the upper edge of the window, left or right, while he was not).
  Those that find no room over the readout stand in a column beside the first, and the map
  gives way so that the captains keep clear of them. Pressing a plate, or the captain himself, or his army on the map, makes
  that army the one that takes the player's orders. Pressing the captain or his plate also
  brings the view in on his army: it glides over and comes down from the whole table to
  where the game opens, close enough to see the soldiers. A view that is closer already
  stays as close. (A press on the captain himself did nothing of this until 2026-11-30, when
  the player asked for it: since the captains came to be drawn apart from the island, the
  press looked for them where the island is drawn, met none, and went to the ground behind
  him; it looks for them where they are drawn now.) The plate is lit, and the wheel says under its title whom an order is
  for and how it gets there: "For Edda · by messenger, about 17 hours".
- **The army that takes the orders** is marked on the map by an arrowhead over its captain
  (2026-11-27, at the player's word; before, a pale ring on the ground around the army, and
  the line of its route while it marched). The arrowhead has no shaft: a point, two barbs
  and a notch between them, gold, with a thin dark edge and a slight glow around it. It
  points down at the captain and rises and falls over him by 7 pixels about once a
  second, by the real clock, so also while the game is paused. Like the name tags it is
  drawn on the screen, not in the world: 22 pixels wide at every zoom and on every
  screen, and in front of hills, trees and the name tags of others, so it is never
  hidden; a first try that hung it in the world was covered by name tags from far off
  and would have been too small on a phone. The army's own tag floats clear above it.
  Where an army will march is not drawn. The small
  map still has its ring round that army. `src/ui/arrowhead.ts`, `.arrowhead` in the
  style sheet; `crown` in `src/render/armies.ts` says where the captain's head is.
- **Where an army was sent** is shown by an arrow that drops on the spot (2026-11-27, at
  the player's word; before, the tile was marked in pale yellow, as a tile that was looked
  at then was, and stayed so). It is there at the moment of the order, its point 14 pixels above
  the spot, comes down on it, fast at first and slower as it lands, and is gone after half
  a second, fading over the last eighth of one. It has a shaft, and a head like the
  arrowhead's: 20 pixels wide and 30 high, the same gold and the same thin dark edge, with
  a slighter glow. A march gets it on the very spot that was pointed at, not on the middle
  of the tile; an order about a settlement on the settlement's centre, wherever about it
  the wheel was opened; an attack on an army on that army, where it stands by then. With
  the wheel it drops when the order is chosen, not when the wheel opens. Like the
  arrowhead it is drawn on the screen, in front of name tags, and it keeps to its spot of
  the map while the view moves. It runs by the real clock, so an order given under a pause
  shows too. An order no longer changes which tile is looked at: the readout stays with
  the tile that was last clicked. `src/ui/arrow.ts`, `.arrow` in the
  style sheet; `spot` in `src/render/view.ts` says what spot of the map is under the
  pointer.
- **An order on its way** is shown on the map: a runner in a pale shade of his leader's
  colour, and a dotted line from him along the way he has still to go to the captain. The
  feed says when a messenger sets out, with about how long he will take, and when the
  captain has the order.
- While a captain is attacking, the battle panel is his: its buttons send a messenger, the
  way that is on its way to him is marked with a dashed edge, and the way he is fighting
  changes when the messenger arrives.
- The event feed sits at the upper right, under the bar, and the readout at the foot of the
  column of plates, just above the small map (since 2026-12-12; before, both sat under the
  plates waiting at the upper edge, and moved down to keep clear of the tallest). On a phone
  the plates are smaller, and on an upright one narrower still.
- Posture defaults to neutral and is remembered per army.
- Each order has a keyboard shortcut shown on the wheel.
- The wheel only opens where there is a choice. Open country offers nothing but a march, so
  there the army sets off at once. Within three tiles of a settlement's centre the wheel opens
  around the pointer: Move, Attack where the settlement is not the player's, Gather, Leave
  food, Recruit, Garrison, Recall where there is a garrison, and, where the settlement makes
  something, an item named after it: Bows, Swords, Boats or Cannon. Each item shows how much it
  would move at the posture set; an order that cannot be given stays on the wheel greyed out
  and says why. The settlement's name, owner and mood stand above the wheel, and a line below
  explains the item pointed at.
- On an enemy army the wheel offers Move and Attack. The Attack item, there and on a
  settlement, shows how the attack would be fought at the posture set: "no killing", "they
  yield" or "no mercy". Its line says what that way means, and for a settlement how many
  would take up arms: "33 defenders would take up arms. No mercy: the attack goes for the
  kill and shows no mercy." It does not say how the fight would go.
- **Battle panel.** While the army the player commands is attacking, a panel along the bottom
  of the window has a button for each of the three ways to fight on, with what it means:
  No killing, "weakest, spares everyone"; They yield, "stronger, kills some"; No mercy,
  "strongest, kills all". It says nothing of how the fight stands or would end. Pressing a
  button, or Z, X or C, changes the way at once, also while the game is paused. The posture
  switch of the wheel does the same.
- **While a fight lasts** the other side is not counted: the tag of an army that is not the
  player's reads "Raiders · fighting", without its number, and that of a settlement not his
  "Selby · under attack", without its people; the readout says no more of them than that;
  and the wheel, opened on them, foretells nothing: "The fight is on. No mercy: the attack
  goes for the kill and shows no mercy. Watch who falls." The player's own army and his
  own settlements keep their numbers.
- The posture switch in the middle turns from passive (green) to neutral (amber) to aggressive
  (red) when pressed, and its line says what the posture set means for orders and for an
  attack. Keys while the wheel is open: M, A, G, L, R, N, C and B for the orders, Space for the
  posture, Escape to close. A press beside the wheel also closes it.
- The game goes on while the wheel is open, and the wheel's numbers follow it. The view holds
  still meanwhile.
- The event feed, top right, shows what orders did and what happened in settlements.
- A settlement that belongs to a leader flies that leader's banner from the tower of its hall,
  and its name tag carries a dot of the leader's colour. Soldiers of a garrison stand on the
  square, and the tag gives their number.
- A fight is marked by a red ring on the ground around both sides, beating while the game
  runs.
- **Who fights whom** (2026-11-28, at the player's word: "when they fight, they are
  quickly going forward and backward", "they should just go to closest enemy and maybe
  circle slowly around one another", "the people should match one on one", and where one
  side is larger "put one person limit between how many people attack one person";
  before, the two crowds pressed toward each other and every figure kept darting a third
  of a tile at the enemy as a whole and back, leaping, about once a second, with nobody
  his own man). Every man who fights hand to hand has a man of his own. The two sides
  are paired off, each with an enemy near him, the nearest two first; then any two who
  would have less far to go by taking each other's man change over, so nobody crosses
  another on his way. As many against as many are one to one. Where one side has more,
  its men are shared out over the others as evenly as they go: the number set on one man
  and on the next never differs by more than one, so ten against three are three, three
  and four, and it is never one on one here and three on one there. The pairing is done
  anew whenever a man falls, is spared and leaves, or joins, and at no other time; a man
  keeps the one he has where that can be, so a new pairing moves as few as it must: when
  one of three falls, only those who were set on him go to others. A man walks up to his
  own and stays at arm's length from him, 0.3 tiles from middle to middle, his sword arm
  up and coming down on him at a rhythm of his own; he does not dart, step back or leap.
  The two go slowly round one another, at 0.14 tiles a second at most, now one way and
  now the other, a turn of that about taking 14 to 26 seconds. Those set on one man stand
  round him, six at arm's length and the rest in rings behind them, and go round him
  together; he turns to one of them. Two men of one side who each have enemies round
  them keep room between their fights, so a fight that begins as two crowds meeting
  opens out into separate small ones within some seconds. Speed is gathered and lost
  little by little: nobody who has come up goes faster than 1.2 tiles a second, a brisk
  walk, or changes how he goes by more than 2 tiles a second in a second, and he slows
  for where he is going so as to be all but standing when he gets there. Nobody goes
  out to meet a man who has not come up yet: he keeps his spot in the line until that
  one is there. When it is over everyone walks back to his spot in the crowd in the
  same way. Archers stand behind and shoot and have no man of their own, unless their
  side has nobody else. An army in its boats, and one that falls on an enemy who is
  already fighting another, keep their spots in the crowd, with nobody darting there
  either. It is how a fight is shown only: who falls, and when, is the rules' business
  as before.
  `pairOff` and `moveCrowd` in `src/render/crowd.ts`; `tests/fighting.test.ts`.
- The people of a village come running
  in their own clothes, in from the fields where they were and out of their houses, each
  with a tool of the village in his hand, to meet the army where it has stopped, in their
  fields or at the edge of the village. Those
  who are left go back into their houses
  when it is over, each to the nearest that has room. Name tags say "fighting" and "under
  attack", and the readout gives how many are still fighting, how many are dead and how many
  were spared.
- It is someone at the front who is struck down, never one still on his way. If he is killed,
  his figure is gone and his spirit rises from the spot: a large shape of light in the colour
  of his side, red for the player's men and blue for raiders and for the people of a free
  village, that sways high into the air, some nine tiles up, and thins to nothing in about
  seven seconds of game time. So it shows at a glance whose men are dying. If he is spared,
  there is no spirit: a villager leaves the line and makes his way home into the nearest
  house, and a soldier goes down on one knee behind his own line until the fight is over.
- Everything of one leader's wears his colour, however many armies he has. The player's are
  red, so they can always be told from an enemy's.
- Every army has a name tag with its number of soldiers. Raiders are blue. Under the tag of
  every army of the player's, his own and his captains', are two thin bars across it: morale,
  blue, of a hundred, and food, red, of what the army can carry (since 2026-11-30, at the
  player's word; before, they were only in the readout). Other leaders' armies have none.
- **Making things** (built in milestone 7). A settlement's name tag says what is made
  there: "Corholm 33 · swords". The wheel's item for it shows how many the army could still
  take, and its line says how long each takes and what the mine still holds: "Make swords
  here, one after another: 21 to make, about 28 hours each, ore for 61." A party of three is
  seen walking from the settlement to the wood or the mine in single file. At the tree
  they stand and work for three seconds; at the mine they go in and are out of sight for
  as long. Then they walk home with a log or a lump of ore on the shoulder. The tree falls
  as they turn for home. The readout says "fetching wood for bows at Corholm" while they
  are out and "making bows at Corholm" while the items are made, with how many are done.
  A place that can make no more says so: its tag reads "no ore left" or "no wood left",
  its readout "mine worked out", and its item on the wheel is greyed.
- **What an army carries** stands on its captain's name plate, in a line of its own, and in
  the readout: "8 bows · 9 swords · 21 boats · cannon". The captain's own sword and boat are
  counted in. Of the figures of an army, as many carry a bow or a sword of steel as of its
  soldiers; the others carry the wooden sword they began with.
  The cannon goes with the army, served by two of its soldiers: see "The cannon" in the
  section on the visual direction.
- **In a fight** those with swords are in front and the archers behind. The archers stand
  where they are and shoot: pale arrows fly in an arc from them into the enemy, each aimed
  at one of the other side, now this one and now that, and coming down within a few
  hundredths of a tile of where he stood (since 2026-11-30, at the player's word; before,
  they all fell within half a tile of the middle of the enemy). When the
  cannon fires there is a tongue of fire at its muzzle, a ball in the air, white smoke
  that rolls out before the gun and rises, and earth thrown up where the ball lands.
- **On the water** every figure of an army sits in a small boat of his own. Soldiers left
  behind stand on the shore without captain or banner, under a tag that says "Left behind
  12 · food 26 d". The feed says when an army parts at the water and when the soldiers are
  back with it.
- **The balance of power** (built in milestone 8) is a strip along the upper edge of the
  window, in the bar since milestone 10: the player's part in red from the left, every
  rival's in his colour from the right, and between them those who are nobody's. A mark
  at two thirds shows how far the player's part has to reach. Each part says whose it is
  and how much of the island that makes, as far as it has the room: "You 18%", "Free
  36%", "Tolgar 23%". The captains' plates stand under the bar, at the left.
- **Rivals on the map** wear their leader's colour: soldiers, banners, the dot on a
  settlement's tag, the spirits of their dead. An army's tag has its leader's name:
  "Tolgar 20". The readout says what such an army is seen to be doing, marching, standing
  or fighting, not what it has been ordered. A settlement of a rival's reads "held by
  Tolgar"; on the wheel only Move and Attack are to be had there.
- **News of rivals.** The feed tells the player's own business, every attack on him or on
  a place of his, and of what others do among themselves only what changes the map:
  "Ostham has fallen to Tolgar." "Tolgar's army attacks Corholm, which is yours." "You
  have lost Kelby to Maelis." "Tolgar is beaten: not a soldier is left to him, and no
  settlement."
- **The end of a game** is a card in the middle of the window, in the colour of whoever
  has won: "The island is yours", "Tolgar has the island" or "You are beaten", with how
  many of the island's people the winner holds and how many days it took. The game is
  held while it shows. One button opens the choice of a new game, the other goes on
  with this one: Play on, or Watch on for a player who is beaten.
- **Weather** (built in milestone 9). Rain is thin grey streaks that lean with the wind,
  snow white flakes that drift down, in front of the eye wherever it looks. They set in and
  thin out over a second or two, and fall by the game's clock: faster when it runs fast,
  not at all while it is paused. Under rain the sky is grey and the light flat; under snow
  pale. The bar says under the date what is falling and what it leaves of a march: "rain,
  marching at 75%". The feed says when it turns: "Rain: marches and
  messengers are slower." "Snow: marches and messengers are much slower." "The sky has
  cleared."
- **The game shell** (built in milestone 10). The game opens on a main menu, before any
  island is made: Continue, which takes up the game last saved, by the player or by the
  game itself; New game; Campaign, the ten islands in their row (milestone 11); Load
  game; and Settings. A list of nine buttons or more stands in two columns wherever the
  window has the width for them and not the height for one.
- **A new game** is chosen by three things: the island, as a number of up to nine digits,
  with one already drawn and a button for another; the number of rivals, from none to
  three; and weather on or off. The same number always gives the same island. The last
  two are remembered for the next time.
- **Saving.** There are four slots, and a fifth that the game keeps itself: every five
  days, whenever the window or the app goes out of sight, and when a game is left for
  another or for the main menu. A saved game holds the whole game, the island with it,
  and how the map was being looked at; it is about a fifth of a megabyte. Saving over a
  slot that is in use asks first, and so does deleting one. Saved games are kept on the
  device, in the browser's own store, which the app has too.
- **Loading.** A saved game opens paused, looked at as it was when it was saved, with the
  same army taking the orders. A game that cannot be read, or was saved by a version with
  another shape of state, is refused, and the main menu says why. A game saved in an
  older shape is brought up to today's where that can be done: the shape is the third
  now (2026-11-29, when armies began to say until when nobody can fall on them), and
  games saved in the first and the second are still read.
- **The menu of a game** opens by Escape or by the button in the bar, and holds the game
  while it shows: Resume, Save game, Load game, News, Settings, New game, Main menu.
  Escape goes back a screen. On a low screen the buttons stand in two columns.
- **Settings**, kept on the device and holding at once: the picture sharp or fast (fast
  draws three fifths as many pixels each way, about a third in all); rain and snow shown
  or hidden; and the frame rate shown or hidden. (The view sliding while the mouse rested at
  the edge of the window was a setting, on by default, until 2026-12-14, when it was taken out
  at the player's word: the view moves only when the ground is dragged.)
- **The bar** along the upper edge has the menu button, the date ("Autumn day 8, year 1")
  with a line under it for "paused" and for the weather, the balance of power, the pause
  button and the speed button. Under a finger the buttons are 48 pixels across. Only the
  buttons take a press; the rest of the bar lets it through to the world.
- **The small map**, lower left, is the island from straight above with north up, in the
  colours the land has that day. A settlement is a dot in its holder's colour, pale for
  nobody's, larger where it is big enough to give a captain; an army is a diamond, with
  a ring round the one that takes the orders. A fight blinks red. The part of the island
  that is in the window is outlined. A press or a drag brings the view there.
- **The feed.** A notice has an edge in the colour of the leader whose doing it was. Bad
  news for the player is set on dark red: an attack on him or on a place of his, a
  garrison that deserts, a captain of his who did not get away. A press on a notice that happened
  somewhere brings the view there. What changes the map is marked on the small map by a
  ring that beats three times. The last forty notices can be read again under News in
  the menu, each with its date, also after the game was saved and loaded.
- **The readout**, at the left just above the small map (since 2026-12-12; before, at the
  upper left), has the army that takes the orders and whatever was last looked at. The date, the speed and the balance of power have left it for the bar.
  A click or tap on the ground is a look at that tile, and the readout alone tells of it:
  nothing is drawn on the ground (2026-11-28, at the player's word; before, the tile was
  marked in pale yellow and stayed so until another was clicked).
- **A page plays one game.** The first is begun on the page as it stands; every other,
  and every saved game, on a fresh page that is told what to begin. The part of the
  program that draws the world is fetched only when a game begins.
- Touch targets are at least 48 CSS pixels across.
- On a low screen the readout is one line, which opens at a tap and closes at the next, and
  the captains are drawn smaller, so the world stays visible.

Info card contents:

- Villager: name, job, home settlement.
- Settlement: owner, population, food store, loyalty, what can be made there.
- Army: captain, soldiers, food and days of food left, equipment, morale, current order.

While an order is in transit, a dotted line runs from the player's army to the receiving captain.

## 7. Visual direction

- **Style:** low-poly with flat shading and soft lighting. Every model is generated in code.
- **Presentation:** the island is a solid block, cut off at the edge of the square map. The cut
  faces show soil over a band of bedrock, rising and falling with the hills that reach the edge,
  and the sea in cross-section where water reaches it. The block can be turned a quarter of a
  turn at a time (since 2026-12-13; before, to any angle).
- **Mood:** a natural, mid-saturation palette, neither cartoon-bright nor grey.
- **Detail:** moderate. People are recognisable figures with a body, head, limbs and the tool or
  weapon of their job. Buildings have roofs and doors. Trees come in a few shapes per type.
- **Zoom range:** from the whole island down to one settlement filling the screen. At the closest
  zoom a person stands about one twelfth of the screen height, and the camera goes no nearer.
- **The board** (2026-11-29, at the player's word: the captains and the map are to stay
  where they are on screen, the map touching the lower edge, the upper edge a little above
  the captains' heads, and zooming and moving to be done inside the map, with the land cut off
  at its edge showing its cut as the edge of the map does). What is in the picture is a
  square piece of the island, the board, seen at a slant, turned 22 degrees from square on:
  its near left corner is nearest, on the lower edge of the window, its near side rises a
  little to the right, its left side stands nearly upright in the picture, its far side runs
  nearly level under the captains, and its right side runs down to the right (since
  2026-12-12, at the player's word, after a picture of a map on a table: "use the same angle
  of the map as it is in the screenshot", which is not turned 45 degrees, "it has different
  angle". Measured on that picture: its near edge rises about a quarter as much as it runs,
  its right edge falls about half, its far edge is a little under half as long as its near
  edge; turned 22 degrees and seen from as close as here, the board's edges come near that.
  From 2026-11-30, at the player's word, "rotate main map so it will be in parallel with
  lower screen edge", it was seen square on, with the captains at its left and right sides;
  before, as a diamond, its near corner on the lower edge of the window, the captains behind
  its two far sides). The first four captains reach up to just under the bar along the upper
  edge of the window, so that it does not hide their faces (since 2026-12-12, at the player's
  word: "the captain can go almost to the first text upper line where is also the menu";
  before, the picture left room over their heads for their name plates too), and the picture
  leaves room over the far corner for the hills there under the bar; in a window narrower for
  its height than these need it backs off as far as the corners of the board and the first
  four captains need to be in it, the captains right of their name plates along its left
  edge. So the board is drawn half as wide again as before in a window of 1520 by 664: 758
  CSS pixels from its left corner to its right, where it was 505 (since 2026-12-12, at the
  player's word: "make the map 50% bigger"; the captains are two thirds as big beside it, and
  so about as big in the picture as before, and the eye is a quarter nearer to it). The game
  begins with north up, as on the small map, and the sides of the board along the edges of
  the map; a view saved before then is turned back an eighth of a turn as it is read, so
  that it is turned as the game began then. The board stays where it is; panning, zooming
  and turning move the island under it. Zoomed out, it holds the whole island; zoomed in, a
  smaller piece of it, down to about six tiles a side (in a window of 1520 by 664; 5.8 since
  2026-12-12, the eye then as near as 6 tiles from the middle of the board, where it was 8;
  with the same closest eye, the diamond of before 2026-11-30 was about five a side). Where the board cuts the land and the sea off on its two near sides, their cut shows
  as at the edge of the map: soil, bedrock and water, down to the table; on its other sides,
  seen from inside it, nothing of the cut is seen. The board never
  hangs over nothing: its middle is held as far in from each edge of the map as it reaches
  that way. It turns a quarter of a turn at a time, so that its sides always lie along the
  edges of the map and its outline on the small map is square with that map (since
  2026-12-13, at the player's word: "should be aligned with that map in parallel, and not by
  some angle"; before, it turned to any angle, and turned otherwise than at the start or by a
  quarter turn it held less than the whole map, with the map's corners left out). A turning
  drag swings it round a quarter once it has gone 0.6 of a quarter, and keeps the rest, so a
  drag of a quarter turns it a quarter; Q and E turn it a quarter a press; a view saved while
  it could be turned to any angle comes back at the nearest quarter. It swings round no faster
  than 3 radians a second, a quarter in about 0.6 seconds (at the player's word: "make it a
  little slower, so the rotation dont be fast"; it settled first as quickly as the rest of the
  view, in about a quarter of a second). Everything else of the island is cut off at the board's
  sides, spirits and all; the sky, the captains and the rain are drawn whole, in a pass of
  their own each. Nothing off the board can be pointed at, and no label stands for what is
  off it. The small map outlines the board. The eye looks down at 24 degrees in the middle of
  the picture at every zoom, and through a lens 65 degrees high, from closer than before, so
  that the far side of the board is shorter in the picture than its near side, as in the
  player's picture (since 2026-12-12; from 2026-11-29, 38 degrees, through a lens 45 degrees
  high; before 2026-11-29: from 28 to 48 by how far out it was, and the whole island floated
  in the sky, smaller the further out). The board is level with the ground in its middle, so
  a steep slope close in shows tilted. The eye stands as high over the table wherever the board
  is, so that the table and the captains stay where they are in the picture while the map
  moves under them, and the land in the hole rises and falls (since 2026-12-12, at the
  player's word: "The table should not go up and down while moving the map"; before, the eye
  stood over the ground in the middle of the board, and the table rose and fell in the
  picture as the land did). Where the board cuts the land off on its two near
  sides, its cut is drawn. `src/render/camera.ts`, and `cutBoard` in `src/render/terrain.ts`.
- **The table** (2026-12-12, at the player's word, after a picture of a map lying in a stone
  table, with a captain standing behind it: "make like a table around the map similar as it
  is on this picture"). The board lies in a square hole in a table laid with flagstones of
  grey stone, in rows square with the board, a ring of darker stone round the hole as a frame
  round the map. It reaches two flagstones, two fifths of the board's reach, past the board's
  far and right sides, and the captains stand behind those two edges; the other ways it
  reaches out of the picture. Behind the captains, and past the table's edges, is the sky.
  It is in keeping with the board, as the captains are: whatever the board holds it is the
  same table, its stones as big beside it. Its top lies as low as the lowest point of the
  board's rim, so that it lies over the map nowhere; but never more than three tenths of the
  board's reach below the ground in the middle of the board, nor above it. Close in, on a
  hillside, the map is sunk in the table there, as in a tray, and the hole has walls of stone.
  Where land on the board stands more than half the board's reach above that, the table lies
  higher, so that no land stands more than that above it, and the ground in the middle sinks
  in it, by at most half the reach (since 2026-12-12, when the eye came to stand over the
  table and nearer to it: close in, a hill on the board rose over the eye, hid the captains
  behind it and filled the picture). But wherever the sea is on the board, the table lies
  level with it, and the sea fills the hole up to the stones; where the lowest land on the
  board stands above the sea, the table lies at most four times as high above the sea as that
  land, so that it comes down to the sea smoothly as a shore comes onto the board (since
  2026-12-12, at the player's word: "The water level should always be on the table level";
  before, where land on the board stood high, the table lay over the sea, and the sea was sunk
  in it). With the table that low, land by the sea may stand high over it: where land on the
  board would stand more than 0.85 of the board's reach above the table, a little under the
  eye, the eye stays further off, at the nearest distance where the land fits. So close in by a
  high coast the board holds more of the map than the zoom asks for. That distance is settled
  where the view is headed, and the view glides to it; a turn of the wheel inward that would end
  where the land does not fit goes on in to the nearest distance where it does, and where it fits
  nowhere nearer, the view comes in as asked all the same, until the wheel is turned outward or
  the view is sent elsewhere (since 2026-12-14, at the player's word: over a town by the sea the
  picture flickered and the wheel had to be turned several times before the view came in; before,
  the board was made bigger in every picture, by looks that came out differently from one picture
  to the next). Where the view glides, the table glides to its height as quickly as the view
  settles where the player moved it, so that it does not jump from one picture to the next as
  the sea comes onto the board or leaves it (since 2026-12-14, at the player's word; before, it
  was laid anew in every picture). The walls of the hole are drawn with the
  island, before the sea, so that where the sea is in the hole they are seen through the water
  (since 2026-12-13; drawn after it, they were drawn over it, and the sea in the hole looked
  sunk far below the table though it was level with it). `src/render/table.ts`; the table's
  height is `table` in `Board`, and the board's reach `reach`.
- **Interface look:** dark semi-transparent panels with rounded corners, the device's system
  sans-serif font, simple line icons drawn as SVG, and each leader's colour as the accent.

As drawn since the first pass of milestone 12 (2026-11-24):

- **Shadows.** The sun throws shadows: of trees, houses, people and armies on the ground,
  of a hill into the valley behind it, of the shore on the water. They are long under the
  low sun of autumn and winter and short in summer. They lie over the ground around the
  spot that is looked at, as far as is in the picture, and over the whole map from far
  off. The captains at the table throw none. "Picture: Fast" in the settings draws
  without them.
- **The ground.** Where two kinds of land meet, the one runs into the other, instead of
  ending in a saw-toothed line: sand into meadow, meadow into rock. A field and a river
  keep their own colour to their edges. Meadow, wood and hill turn a little greener or
  drier across patches of some seven tiles. Since 2026-11-24 the land is lit as rolling
  ground and not as the flat pieces it is made of, and it has a grain painted over its
  colour: turf is blotched and flecked, rock is ridged and cracked, sand and bare earth
  are fine-grained, and snow lies smooth. A second painting gives it small ups and downs
  that catch the light. Both are made in code: `src/render/ground.ts`.
- **Tufts of grass** stand on meadow and hill, more thinly under trees, and not on fields:
  two small sheets crosswise with blades painted on them, in the season's colour. They
  are drawn only within some thirteen tiles of the spot looked at, with the eye nearer
  than twenty-seven: `src/render/tufts.ts`.
- **The sea** rises and falls in a slow swell and lies still at the edge of the map. Since
  2026-11-24 it is covered in ripples that run across it two ways at once and glint in
  the sun; seen at a low angle it mirrors the sky and hides its bed, and from above it
  is clear down to the bed. It stands still when the game does.
- **The sky** is paler toward the horizon and darker below it, where the eye looks past
  the edge of the map.
- **Trees:** a fir of three skirts, a tall narrow pine, an oak of several rounded masses,
  a slender birch. Two firs to a pine and two oaks to a birch, as the list stands. That
  is a tree from far off.
- **Trees from close by** (a first try at more realistic ones, 2026-11-24, at the
  player's word). Around the spot that is looked at, with the eye nearer than thirty-six
  tiles, a tree is drawn with a trunk that tapers and forks into boughs, and with some
  dozens of small sheets that have leaves or needles painted on them and are see-through
  between the leaves. The plain crown stays inside as the dark heart of the tree. A fir
  and a pine have ring over ring of hanging boughs; an oak and a birch a ragged crown of
  leaves, the birch on a white trunk with dark marks. In winter a broad tree stands in
  its bare boughs, and the conifers carry snow. The paintings are made in code like the
  shapes: `src/render/foliage.ts`. The trees are drawn so square by square of the map,
  sixteen tiles a side, so that only those in the picture cost anything. The leaves throw
  no shadows of their own and are lit the plain way: the plain crown inside each tree
  throws its shadow. As first built they reached sixty tiles and threw shadows, and that
  halved the pictures a second on built-in graphics (Intel Iris Xe) at the opening zoom;
  the ground and the sea cost nothing that could be measured.
- **Houses** have the look of a village of the Middle Ages (2026-11-26, at the player's
  word). Their walls are oak frames filled with pale plaster on a footing of rubble
  stone, with braces, plank doors under iron bands and small leaded windows; the poorer
  hut is plain daub. Their roofs are steep, tiled or thatched, the roof's thickness
  showing at its edges, with oak boards along the gables of a tiled one. There are four:
  a cottage with its chimney against one end, a long low house under thatch, a daub hut
  under thatch, and a town house of two floors whose upper floor juts out over the
  lower. Two cottages to one of each of the others, as the list stands. No two roofs are
  quite one colour, and all whiten under snow. Walls and roofs are painted from one
  picture in eight pieces, made in code: `src/render/housepaint.ts`. The town hall is not
  (2026-11-29, at the player's word; before, rubble stone under slate with a square
  tower): it is Quaternius's Fantasy House, two floors of timber framing over stone under
  a teal tiled roof that whitens under snow, 0.8 tiles long in a village, with the banner
  on a pole at the top of the roof.
- **Windmills and sheep** (2026-11-29, at the player's word). The windmill is Pixel's: a
  round tower of stone and plaster under a red cap, 1.7 tiles to the tip of its highest
  sail. Every mill on an island has its sails the same way, as into one wind; they stand
  still, for in the model they are one piece with the cap. The sheep is Poly by Google's,
  white with a black face, 0.3 tiles nose to tail, three quarters of a man's height. It
  faces the way it ambles, turning to it gradually, and its head bobs a little as it goes.
- **People** move (2026-11-26, at the player's word). A person has boots, legs, a belted
  tunic, arms that end in hands, and a head with a face to it: a villager bare-headed or
  in a cap, a soldier in a pointed steel cap, a messenger slighter than either, an army's captain a
  taller soldier beside his banner. Everyone faces the way he goes. Who walks swings his
  legs and his arms; who stands keeps his legs still, sways his arms, now and then lifts
  one, and turns and nods his head. A villager at his work lifts an arm to it. A soldier
  of an army stands on his spot and every so often takes a step or two to another,
  where before he drifted about without moving a leg. In a fight a man faces his own man
  with his arm up and brings it down on him when he has him within reach, and goes
  round him in small steps; an archer holds his bow out. A
  sword, a bow and a villager's tool move with the arm that holds them, and
  a man fetching wood swings his axe at the tree and comes home with a hand up to the
  load on his shoulder. It all goes by the game's clock: faster when the game runs fast,
  and stock-still when it is paused. Shadows walk with their owners.
  How it is done: every corner of a figure says which limb it belongs to, and is moved
  as it is drawn (`src/render/figures.ts`); the places that draw people say for each
  only where he is, which way he faces, how fully he strides and what his arm does.
  Only the people in the picture are drawn. One lesson cost an evening: a batch of
  figures with room for fewer than some five hundred, whose numbers are sent to the
  graphics card anew for every frame, cost a third of all frames on built-in graphics
  (Intel Iris Xe, Chrome); with room for 512 or more it cost none. Every batch is
  therefore given room for at least 1024 (`LEAST_ROOM`).
- **Doors** (2026-11-27, at the player's word; before, a villager coming home walked to
  the middle of the square and vanished there, and set out from there out of nowhere). By
  the rules everyone of a settlement lives on its square, and that has not changed: where
  a villager is by the rules, when he leaves, when he is back and what he brings are as
  they were. In the picture he lives in a house. The stretch of his way that begins or
  ends on the square is drawn from a door, or to one: his own. He goes straight out of
  the door, about the house where the door faces the other way, and never through another
  house or the hall. He appears and vanishes on the doorstep, 0.38 tiles before the
  middle of the house, clear of its eaves. On the islands tried everyone comes out at
  his door and nearly everyone goes in at it; the odd one is shoved aside on the
  doorstep. `src/render/doors.ts` finds the way, `src/render/people.ts` draws him on it,
  and `tests/doors.test.ts` holds both to it.
- **Whose house is whose** (2026-11-29, at the player's word: "every villager should
  have one house as his base", shared out evenly, and not "in one house live 10 people
  and in another 1 person"; before, a villager used whichever house was nearest to where
  he was going, out of one in the morning and in at its neighbour's at night, so that
  the houses nearest the fields saw nearly everyone). Every villager has one house that
  is his, always the same one: he comes out of its door and goes in at it, it is where
  he comes running from when the place is attacked, and where he goes when that is over,
  or when he is struck down and spared. The people of a settlement are shared out over
  its houses as evenly as they go: no house has more than one more than the next. On the
  islands tried that is three or four to a house, as the rules count beds, four to a
  house. Somebody keeps his house while that can be: a child goes to the house with the
  fewest; when a house is built, or one stands empty because the place has shrunk, or
  people have died, only as many move as it takes to make it even again, the last to
  have come first. The rules know nothing of it, so nothing of it is saved: it is settled
  anew for a game that is loaded. `src/render/homes.ts`, `tests/homes.test.ts`.
  His house may stand on the far side of the village from where he works. Then he goes
  round the houses between, by the shortest way over ground that can be walked, plots
  nobody has built on yet counting as open ground; there is such a way from every door to
  every place of work on the islands tried. It is a tile longer than the way the rules
  give him from the square for every other trip, more than three for one in ten, and
  nearly seven at the most; where his door is the nearer one he spends the time that is
  over indoors. He does not run for the longer way. He walks at his own pace and is
  behind where the rules have him, which mends while they have him standing at his work,
  six seconds, or resting at home, two. Only where he is further behind than that will
  mend does he step out, by never more than three tenths of his pace: more than four
  tiles behind on his way out, half a tile once the rules have turned him for home.
  Coming home he walks so as to be in by the time the rules can send him out again. If
  they have sent him out before he is in, he goes in at his door and comes straight out
  again, late; if they have him well on his way already, he stays in for that round. And
  one who is still behind when the rules turn him onto the last stretch home does not
  follow them to the square: he turns for his door where that stretch began. Before, with
  the nearest door, he made up lost ground at one and a half times his pace.
- **What people have in their hands** (2026-11-27, at the player's word; before, a soldier
  without a bow or a sword had empty hands, and so had every villager). Every soldier
  begins with a wooden sword: pale wood, 0.18 tiles long. A sword of steel, which a
  settlement with a mine makes, is a little longer and broader, 0.22 tiles, and bright;
  it takes the wooden one's place in the hand of whoever is given one. So an army shows
  what it has: steel in front, wood behind it, bows at the back. Its captain on the map
  has a sword his own size, of wood until he is given one of steel, and it goes up when
  he gives the word to fire; the captain at the table strikes with wood or with steel
  likewise. Soldiers of a garrison have wooden swords, on the square and in a fight. The
  men at a cannon and those fetching wood and ore have their hands free, and on the
  water everything is stowed. The people of a village take up what is in any village: a
  scythe, a pitchfork, a hoe, an axe, a hammer or a sickle, each villager always the same
  one, and carry it home again when the fight is over. At work they are drawn without.
  None of this changes a fight: a wooden sword and a tool add nothing, and a sword of
  steel counts as it always did. The shapes are `CARRIED.sword`, `CARRIED.woodenSword`
  and `TOOLS` in `src/render/models.ts`, and which tools are in use is `IN_USE.tools`
  there; the page of models shows all of them. Since 2026-11-29, at the player's word
  ("for weapons and tools use the ones from this list if they are better than ours"),
  the sword of steel is joney_lol's Short Sword, and the wooden one the same shape in
  whittled colours, a pale blade over a darker guard and grip; the bow is Zsky's; the
  scythe, the axe and the sickle are from files too (FloopBadModels123's, CreativeTrio's
  felling axe, Pichuliru's). They are held as the old ones were, at the same sizes. The
  pitchfork, the hoe and the hammer stay as they were made in code: nothing on the list
  was better. The pitchfork there was a modern garden fork with a D handle, and the
  hatchet, passed over for the felling axe, had a modern yellow handle.
- **No two people alike** (2026-11-27, at the player's word; before, everyone of a kind was
  the one model: the same size, the same brown hair, and a villager's tunic in the colour
  of his work, ochre for the fields, blue for fishing, green for herding). People differ
  as people do, and no further, so that nobody is a freak: the tallest stands 9 in 100
  taller than the model and the shortest as much shorter, legs are up to 8 in 100 longer
  or shorter for a man's size, arms up to 10, and most people are near the middle. Longer
  legs do not make a taller man: the rest of him is made to fit his height. Everyone
  has a build of his own as well (2026-11-28, at the player's word, who found the men of
  an army all one body in one uniform; before, everyone was as broad and as thick
  through as his model): he is up to 15 in 100 broader or narrower across the shoulders
  and hips, and up to 25 in 100 thicker or thinner from chest to back, girth being what
  differs most among people. The one has nothing to do with the other, nor either with
  his height, his limbs or his clothes, so there are broad men who are slight and
  narrow men who are stout. His trunk is made so, his arms and legs stand as far out as
  his shoulders and hips are broad, and his sleeves and hose are thicker or thinner by
  half of what his trunk is; his head, his boots, his hands and whatever he holds or
  bears on his shoulder are as they were. That holds
  for villagers, soldiers, the men of a garrison, at a cannon and fetching wood, and
  messengers. The captain of an army stays as he was, a head taller than his men.
  Soldiers are in uniform, the same on every one of them, tunic, hose, boots and helmet
  in their leader's colour and steel, and differ in size, limb and build only: of twenty
  of an army the stoutest is as a rule more than four tenths thicker through than the
  slightest, the broadest a quarter broader than the narrowest, and the tallest a
  seventh taller than the shortest. A
  villager's clothes are his own: his tunic and sleeves one colour of twelve, his hose
  another of eight, his shoes a third of six, and a cap, if he has one on, a fourth of
  nine. No colour is bright and none light: the dull, darker shades of wool, linen, felt
  and leather (browns, olive, bottle green, slate and dark blue, brick red, plum, greys).
  What one man has on is never of nearly the same colour twice. Hair is brown, black,
  dark brown, chestnut, dark blond, grey or white; about one villager in nine is bald, and
  messengers have hair of their own too. Not quite every other villager has a cap on,
  one of four kinds: a šajkača (a cloth cap like a boat turned over, with a fold along
  its top), a šubara (a tall cap of lambskin), a hat with a brim, of felt or old straw,
  and a knitted cap. Two šajkačas and two hats to one of each of the others, as the
  list `IN_USE.caps` stands. Who somebody is settles all of it, so the same villager
  looks the same every time, and under arms he is the man he was in the fields. What is
  lost: a villager's work can no longer be told from the colour of his tunic.
  How it is done: for each person drawn, six more numbers go to the graphics card,
  what he has on, packed into one, his size, legs and arms, and how broad and how stout
  he is (`src/render/bodies.ts`
  makes them); the corners of the model are moved and painted for it as they are drawn
  (`src/render/figures.ts`), and whatever he carries is told the same, so that it stays
  in his hand. All four caps are in the villager's model at once, and all but his own
  are drawn together into one point. `tests/bodies.test.ts` holds it to its limits: how
  far anyone differs, that no colour is bright, that the four things a villager has on
  are four colours, how many are bald and capped, that a build goes with nothing else
  of a man, and that the men of one army can be told apart by theirs. The page of
  models has a row of soldiers of one army, with the stoutest and the slightest there
  can be.
- **Boats** are rowing boats (2026-11-26, at the player's word; before, a six-sided tub
  a man stood in). Each is built of overlapping planks, as boats of the north were:
  pointed at both ends, where stem and stern post stand up high, two planks to a side
  under a rail, boards in the bottom, two thwarts, and a pair of oars on their pins. On
  the water every soldier has one to himself, as the rules have it: he sits on the
  thwart with his back to the bow and his legs out before him, and rows, and the oars
  sweep in time with his arms, back through the water and forward clear of it, a stroke
  in a second and a quarter. He rows as hard as he would be striding, and rests on his
  oars when the army lies still. What he carries is stowed. The captain's boat is a
  size larger, like himself. An army in its boats keeps 2.3 times as far apart as on
  land, so that the oars do not tangle. The boat wears
  the houses' painting, as oak: `CARRIED.boat` in `src/render/models.ts`; the rowing
  is part of how figures move, `src/render/figures.ts`.
- **Fields** look like fields (2026-11-26, at the player's word), where before they were
  rows of beams that read as planks. A row is a ridge of crop that follows the ground,
  narrower at the top and darker toward its foot, painted with stalks on its sides and
  ears on top; the rows of one tile run on into those of the next. From close by, stalks
  stand out of every row and sway in the wind, by the game's clock: corn in the blade in
  spring, in the ear in summer, as stubble in autumn. After the harvest the corn stands
  in sheaves on the stubble, two to a tile, and they are gone by midwinter; there are
  none where an army took the crop. There are two crops: corn, and greens, which stay
  low and green and have broad leaves; a block of four tiles a side grows one of them,
  two blocks of corn to one of greens as the list stands (`IN_USE.crops`). A field
  stripped by an army is furrows, as before. The stalks are sheets with paintings on
  them, made in code, shown within some thirteen tiles of the spot looked at with the
  eye nearer than twenty-seven, and throw no shadows: `src/render/fields.ts`.
- **A mine** is a level driven into the hillside, as miners of the Middle Ages drove one
  (2026-11-26, at the player's word; before, a mound of plain boulders around a dark
  opening). Its mouth is framed in oak: two posts leaning in under a cap, a brace to
  either side, a second frame a step inside, planks over the caps. Dry-stone walls hold
  the hillside back to the left and right of it. Behind and above is the crag, of
  boulders with beds, cracks and lichen painted on them, mossy where they lie flat and
  white under snow in winter. A track of planks runs out of the mouth with a cart of ore
  on it; it runs down the ground in front, never steeper than a fall of three in ten,
  and where the hillside drops away faster its far end stands on legs. Beside it lie
  the ore that has been brought out, seven lumps that go one by one as the mine is
  emptied, and three props for the roof; a lantern hangs by the mouth and a pick leans
  on the wall. A mine that is worked out has no heap, an empty cart and a dark lantern.
  The timbers and walls wear the houses' painting, the rock a painting of its own, all
  made in code: `src/render/mine.ts`.
- **The cannon** is a gun with men to it (2026-11-26, at the player's word; before, a
  plain barrel on two discs that stood beside the captain and turned on the spot). The
  barrel is cast bronze: a ring wherever it grows thinner, a swell at the muzzle, a knob
  behind the breech, a dark bore. It lies by its trunnions in two cheeks of oak that run
  back and down into the trail, with a wedge under the breech; the wheels have ten
  spokes and iron tyres; the rammer is carried along one cheek. It stands 1.15 times as
  big as it is modelled, so that its wheels reach a man's hips.
  Two of the army's soldiers serve it; they are two of its figures, not two more. On
  the march they walk at the end of the trail, a hand on the bar through it, and take
  it along behind the last of the army like a cart, muzzle to the rear; its wheels turn
  as far as it rolls. In a fight they run it out to a flank, the nearer one unless the
  other has the better ground (open before wooded, and never water or a house plot),
  swing it round to bear, set the trail down and lay out a keg of powder, a pile of
  balls and a bucket. Then one rams the charge home while the other stands by the
  breech and puts his match to it; the captain's arm goes up for the word and comes
  down with the shot. All of that keeps the rules' time: a round every five seconds of
  a fight. The gun runs back from its shot and rolls forward again. It leans with the
  slope it stands on. Nobody of the army stands where it is. In an attack fought
  without killing it is silent, as the rules have it, and its men stand by the trail.
  On the water it rides a raft of seven baulks at the end of a rope from the captain's
  boat, and its men row with the rest. Smoke and thrown-up earth are lumps with flats
  to them, lit like everything else. `src/render/cannon.ts` has the gun and how it is
  handled, `src/render/shots.ts` what flies.
- **Nobody walks through anybody, and nobody turns on the middle of a tile**
  (2026-11-27, at the player's word: "the people should not be able to walk through
  each other", and they should "walk by any path and not strictly follow path by
  center of tiles"). Both are a matter of how people are drawn. The rules are as they
  were: by them two people can be on one spot, and an army goes in straight stretches
  from the middle of one tile to the middle of another. Where anyone is by the rules,
  and when he arrives, has not changed.
  Keeping apart (`src/render/apart.ts`): everyone drawn on land, villagers, soldiers,
  captains, defenders, runners and the men fetching wood and ore, has a spot of his
  own. He takes a round of ground 0.12 tiles in radius. His spot goes as his place
  goes, and closes on it where it is off it. He does not step into someone he is
  against, and two who overlap each give way by half, so that people who stand in a
  crowd come to rest. The soldiers on guard in a square, a cannon and the two who
  serve it stand fast, and are gone round. Whoever is kept from his place by more
  than 0.45 tiles begins to push through, and nobody is ever more than 0.7 from it.
  Nobody is pushed or turned onto ground he could not stand on. Whoever is shoved
  along moves his legs for it. It goes by the game's clock: nothing moves while the
  game is paused. People in boats are not kept apart this way; their boats already
  keep their distance.
  How they go round one another (2026-11-28, at the player's word: two soldiers of a
  marching army who are close "are circling among themselves", and "in that moment
  they move much faster, which is not natural"; whoever is in another's path should
  be gone round "with same current speed". Before, whoever was on his way stepped
  aside to the same hand from anyone he touched, also from a neighbour going the
  same way, which turned the two about each other; and he was drawn back to his
  place, and shoved, at up to 3 tiles a second and more). Nobody goes faster for
  anybody: at the pace of his place, up to a quarter over where he has ground to make
  up, and at 0.5 tiles a second where his place stands. Whoever is on his way looks
  0.7 tiles and 0.7 seconds ahead. Someone is in his path when he is before him and
  his place is closing on him: then he turns aside in good time and walks round him
  at the pace he had, 0.05 tiles clear, keeping him on the hand he is already on, and
  one who is dead ahead always on the same hand, so that two who meet head on each go
  to their own side. Nobody turns for one who comes up behind him: the quicker one
  goes round. Two who go the same way at the same pace are in nobody's path; they
  keep their distance and walk on side by side. Whoever stands is not walked along
  by one who passes. Back into line he goes at a slant. A place that leaps (faster
  than 4 tiles a second) is walked after, not leapt with. Nor does anyone go round the
  man he is walking up to in a fight: he goes straight to him and stops short of him.
  Rounder ways (`src/render/ways.ts`): an army and a messenger are drawn at the middle
  of the piece of their way that lies 1.25 tiles behind them and as far before them.
  That takes a corner in a curve, cut by less than a third of a tile, and makes a
  straight line of a zigzag; on a straight way, at a halt, and where a way begins or
  ends it changes nothing. The way before them is found by letting a copy march on
  ahead by the rules. An army is never drawn on water while it is on land by the
  rules, nor the other way about, nor on rock or a house plot. An army's route is
  not drawn (see "The army that takes the orders"). A party fetching wood or ore walks a
  way drawn tight, straight across open ground with its corners taken wide, three
  abreast, where before the three went in file from the middle of each tile to the
  next. Villagers already walked lines of their own, by the rules.

Seasons are strong and readable at a glance:

| Season | Land | Trees | Light and weather |
|---|---|---|---|
| Spring | Fresh light green, bare soil in the fields | Pale new leaves, blossom on some | Cool clear light, showers |
| Summer | Deep green, golden crops | Full dark foliage | High warm sun, long days, occasional storms |
| Autumn | Yellowing grass, brown harvested fields | Orange and red, thinning | Low amber light, rain and mist |
| Winter | Snow from the hills down to the shore | Bare broadleaf trees, snow-topped conifers | Pale low sun, short days, snowfall |

## 8. Target devices

| Item | Target |
|---|---|
| Weakest Android phone | Mid-range model from about 2021 |
| Orientation on Android | Landscape only |
| Frame rate | 60 on desktop, at least 30 on the weakest phone |
| When frame rate drops | Render resolution lowers automatically; the interface stays sharp |
| Screen sizes | Phones from about 6 inches, tablets, desktop monitors up to 4K |

## 9. Milestones

Each milestone ends in something that runs.

| # | Milestone | Delivers | Done when |
|---|---|---|---|
| 0 | Setup | Vite, TypeScript, Three.js, Vitest, Capacitor Android shell, fixed-timestep loop, seeded random generator | Empty scene renders in the browser and on an Android phone; a test proves two runs with one seed match |
| 1 | Terrain and camera | Island generation, terrain types, water, camera controls for mouse and touch, tile picking | Different seeds give different islands; clicking or tapping reports the right tile; frame rate holds on the target phone |
| 2 | Settlements and villagers | Settlement placement, villagers with jobs, food stores, seasons with their look on land and trees | Left alone for a year, settlements grow or starve according to their land; the season is obvious from one glance at the island |
| 3 | Army and movement | Player army, pathfinding, food consumption, selection, Move order | Army walks around obstacles and starves if never fed |
| 4 | Orders and posture | Command wheel, Recruit, Gather food, Garrison, posture effects, loyalty | The three postures give visibly different results on one settlement |
| 5 | Combat | Battles against defenders and armies, morale, capture of settlements | A stronger army reliably wins; higher ground and hunger change the outcome |
| 6 | Captains and messengers | Extra captains from the bigger settlements taken, the captains standing around the far sides of the map, order delay, in-transit display | A distant captain acts later than a near one for the same order; taking bigger settlements gives a captain about every second time |
| 7 | Production and weapons | Mines, one kind of item per settlement, the Produce order, bows, swords, boats and the cannon, archers, crossing water | An army standing in a settlement arms itself item by item, its soldiers fetching wood or ore, and stops when it marches off; soldiers with swords beat the same number without; archers shoot from where they stand; a cannon strikes several at once; soldiers with boats cross water while those without go around by land or wait on the shore |
| 8 | Rivals and victory | Rival leaders, balance-of-power meter, win and lose screens | A full game can be won and lost against one rival |
| 9 | Weather | Weather effects | Rain and snow slow a march, and a messenger with it |
| 10 | Game shell | Main menu, new game with seed, save and load, settings, minimap and event feed polish, Android release build | A saved game reloads to an identical state; the release build installs and plays on a phone |
| 11 | Campaign | Ten islands played one after another, each a little bigger, harder and more complex than the one before, the first a quiet one without a rival; islands of other sizes; captains' stripes, carried from island to island; how far the player has got, kept on the device | The ten islands can be played through in order, each opening when the one before is won; the first is the smallest, nothing is made on it and nobody else is after it; a captain's stripes from one island show on the next |
| 12 | Visual pass | Refined generated models, lighting, weather and seasonal effects | Every model and all four seasons hold up at the closest zoom on phone and desktop |

### Progress

- **Milestone 0: done for the browser, Android not yet run.** The type check, the tests and the
  production build pass, and the scene renders at desktop and phone sizes. The Android project is
  generated and locked to landscape, but it has not been built or run on a phone, because no
  Android SDK is installed on the development machine.
- **Milestone 1: done for the browser, phone not yet checked.** The island is generated from the
  seed (hills, rock, forest, beaches and rivers) and drawn as a cut-off 3D block with trees. The
  view slides, turns and zooms by mouse, keyboard and touch, and a click or tap marks the tile
  under it, reports its terrain and sends the placeholder walker there. Still open: the frame-rate
  check on a phone, and the automatic lowering of render resolution, which needs a phone to tune.
- **Milestone 2: done for the browser.** Settlements with houses, name tags and a food store;
  villagers who walk to farms, fishing spots and pastures and carry food home; the four seasons on
  land, trees, roofs, light and sea. Left alone, every settlement grows within the first year to
  what its houses and land feed, and holds that size with a store of about 100 days; five-year
  runs show no collapse. About one settlement in eight becomes a town. Starvation therefore
  never happens by itself: the rule is in place and tested by emptying a store, and will matter
  once armies take food and people in milestone 4, when the balance needs another pass.
- **Milestone 3: done for the browser.** The player's army with a captain, a banner and its
  soldiers; picking it with a click; the Move order by right-click or long press, with the route
  shown as a line (taken out again on 2026-11-27); route finding around sea, rock and houses that weighs terrain and slope; daily
  rations, falling morale and desertion. The game opens looking at the army. The placeholder
  walker is gone.
- **Milestone 4: done for the browser.** The command wheel on settlements, with Gather, Leave
  food, Recruit, Garrison and Recall and the posture switch in its middle; owners, loyalty,
  revolt, garrisons and deserters; fields that are stripped and grow back; the event feed. The
  three postures give three different results on one settlement, in food, soldiers, standing
  fields and loyalty: tested in the rules and seen in the browser, with mouse, keys and touch.
  Still open: balance. Taking everything from a settlement empties its store at once, and its
  people then die at the rate set in milestone 2, a tenth of the unfed each day and never fewer
  than one. A small farming hamlet can be wiped out that way. Whether that is too hard is best
  judged once combat is in. Not yet tried on a phone.
- **Milestone 5: done for the browser.** The Attack order on settlements and on armies, fights
  resolved tick by tick, militia, morale that breaks, capture of settlements, the three ways
  to fight an attack (no killing, they yield, no mercy) with a forecast of the dead for each,
  the battle panel that changes the way while the fight lasts, and raiders to fight. An army
  half as strong again as its enemy wins whichever way it fights; one that is only a little
  stronger has to kill to win; a weaker one is beaten back; between equals the outcome is
  turned by higher ground, by hunger, by a wood or a river, and by the way of fighting.
  Tested in the rules and seen in the browser, with mouse, keys and touch. Still open:
  balance. A band of twenty takes a village of up to 45 people without killing anyone, at
  the cost of six soldiers, and one of up to 60 by killing; it is beaten off by a town. By
  starting without mercy and easing off, twelve soldiers take a village of 41 that needs
  fourteen in any one way. Nothing on the island strikes back until rival leaders arrive in
  milestone 8, and the starvation question left open in milestone 4 stands as it was. Not
  yet tried on a phone.
- **Milestone 6: done for the browser.** Captains from the bigger settlements taken, about
  every second time; messengers that carry every order to a captain from the player's own
  army, so that a distant captain acts later than a near one; the runner and the dotted line
  on the map while an order travels; and the captains as figures standing around the far
  sides of the map, who are also how an army is picked. Tested in the rules and seen in the
  browser with mouse and keys, and at phone sizes for the layout. Still open: a captain's
  army has to be raised and led by hand, order by order, each by messenger; nothing yet lets
  a captain act on his own. A messenger cannot be stopped on his way, and weather does not
  slow him before milestone 9. The captains are only seen from far enough off that the far
  side of the map is in the picture; the game still opens close to the player's army. More
  than four captains have not been tried on an upright phone. Not yet tried on a phone.
- **Milestone 7: done for the browser.** Mines; one kind of item for most settlements; the
  order to make it, with soldiers fetching wood or ore; bows, swords, boats and the cannon,
  each handed out one by one, the captain first; archers who stand and shoot, swords that
  count for half a soldier more, a cannon that kills three at a shot; armies that cross
  water in boats, and soldiers without boats who stay on the shore, go round by land where
  they can, and rejoin. Tested in the rules and seen in the browser with mouse and keys,
  and at phone sizes for the layout. Twenty soldiers of whom eight have bows and eight
  swords, with a cannon, beat thirty raiders without mercy for the loss of about six; the
  same twenty without weapons are beaten off. Still open: balance of the times and of what
  each weapon is worth. A band left behind stands at the water's edge, where the ground of
  a shore tile dips under the sea, so some of its figures look as if they wade. Only the
  player makes and carries items until rival leaders arrive in milestone 8. Not yet tried
  on a phone.
- **Milestone 7, added on 2026-11-23 at the player's wish:** the stop of three seconds at
  the tree or in the mine; trees that are felled for bows and boats and stay felled; a
  limit to what a mine holds. The work now goes trip by trip: a party fetches, then up to
  three items are made, then it goes again. Tested in the rules and seen in the browser:
  twenty bows made at a village with the wood three tiles off (`?seed=50`) cost seven
  trees and left a clearing with stumps; at a village that casts cannon
  (`?seed=14&captains=3`) three armies got one each, the fourth got none, and the mine
  was worked out. Still open: whether trees should grow back.
- **Milestone 7, added on 2026-11-23 at the player's wish:** the most swords and cannon an
  island can give follows from its size, instead of 60 swords or 3 cannon to every mine,
  which gave one island 60 swords and another 360. Tested in the rules. Still open: the
  two numbers, and whether land is the right measure, or the people who live on it.
- **Changed on 2026-11-23 at the player's wish:** a fight is no longer foretold or counted
  while it lasts; the player reads it from the spirits that rise. The battle panel has the
  three ways to fight and what each means, and nothing else; the line in the readout on
  how the fight stands is gone; the other side's numbers are hidden until it is over. Seen
  in the browser in a fight with raiders. On the player's further word the same day, the
  wheel no longer foretells an attack before it is ordered either.
- **Milestone 9: done for the browser.** Rain, and snow in winter, in spells by the season;
  marches and messengers slowed by them; the falling rain and snow, the grey sky, and the
  words for it in the readout and the feed. Tested in the rules and seen in the browser,
  in autumn rain and in winter snow, at sixty frames a second on the desktop. Still open:
  whether the two paces and how often it rains are right, which only playing will tell.
  The weather is the same over the whole island and touches nothing but marching. There
  is no mist and there are no storms, which the table of the seasons names. What the
  falling rain and snow cost on a phone has not been measured. Not yet tried on a phone.
- **Milestone 8: done for the browser.** Rival leaders who start as the player does and
  give their armies the same commands; what such an army does, as a list of cares in
  order; the balance of power, as a strip along the upper edge and in the readout; a game
  that is won with two thirds of the island's people, lost when a rival has them or when
  the player has no soldier and no settlement left; the three screens that say so. Tested
  in the rules, with the computer playing whole games against itself, and seen in the
  browser at desktop and phone sizes: rivals taking settlements, the strip moving, a
  rival's village and army on the wheel, and each of the three endings. Still open:
  balance, above all how fast and how hard the rivals are, which only playing will tell.
  No game has been played through by hand against them. Rivals leave no garrisons, so a
  place they take is easily taken back. They have made boats and crossed water since
  2026-11-24. Not yet tried on a phone.
- **Milestone 10: done for the browser; the Android release build is not made.** The main
  menu; the choice of a new game by island number, rivals and weather; saving into four
  slots, and the game keeping itself; loading; the menu of a game; settings; the bar with
  the date and the buttons for pause and speed; the small map; and a feed that can be
  pressed and read again. Tested in the rules: a game that is saved and read back twice a
  day for 150 days, with the computer leading every side, ends as the very same game as
  one played straight through. That holds on two islands, through fights, rain, parties
  out fetching and a messenger on the road. Seen in the browser at desktop and phone
  sizes, with mouse, keys and touch: every screen of the menus; a game saved, loaded and
  saved again as the same game; a damaged game refused; the game taken up again from the
  main menu; the small map and the feed bringing the view to a spot. Beginning a game and
  loading one each take under a second on the desktop. Still open: the Android build,
  which needs an Android SDK that is not on the development machine, and a key to sign
  the app with. What the phone's Back button does has not been looked at, nor whether
  the app hides the phone's own bars. Saved games live in the browser's store, which a
  phone may clear when it is short of room. The picture is not made coarser by itself
  when the frame rate drops: "Picture: Fast" in the settings is set by hand. There is
  no way to carry a saved game to another device. Not yet tried on a phone.
- **Milestone 11: done for the browser.** The ten islands, each opening when the one
  before is won; islands of other sizes; what is made set island by island; rivals who
  rest as long as the island says; stripes, on the sleeve and on the plate, carried from
  island to island with the captains who lived; how far the player has got, kept on the
  device. Tested in the rules: every island is made as the table says and is always the
  same island; none without boats has a settlement the player cannot march to; the
  first is won by the computer leading the player; the ten are won in order with one
  captain who is found on the first and comes forward again on each of the others, a
  stripe more each time; a captain whose army was destroyed is gone; an island lost,
  left or won again changes nothing; a game saved before the campaign is still read.
  Seen in the browser at desktop and phone sizes: the row of islands empty and with
  islands won; the first island played to its end by the computer, the stripe told, and
  the second island begun with the stripe on plate and sleeve; a kept captain with four
  stripes coming forward on the fourth island before one with two; nine stripes on a
  sleeve; an island lost and tried again; an island won a second time; the campaign
  begun all over. Still open: no island has been played through by hand, so how hard
  they are is untried; the end of the tenth island has not been seen in the browser,
  because the computer does not win it. Not yet tried on a phone.
  Added on 2026-11-24 at the player's word: rivals make boats and cross water. Tested in
  the rules: on an island in two pieces a rival takes what he can at home, makes boats
  for his whole army and takes a village across the water, with nobody of his left on a
  shore on the way; on an island in one piece he makes none. Seen in the browser on
  island 6, where a rival who started on one piece of land holds a village on the other.
  The islands without boats, and those in one piece, run as they did before.
- **Milestone 12: a first pass, 2026-11-24, at the player's word ("do what you can to make
  the graphics better, and after that we can tune it further").** Shadows; soft borders
  between kinds of land; a sea that moves; a graded sky; new models for trees, houses,
  people and the mine, kept in one file with a list of which are in use. All of it is
  under "As drawn since the first pass" in the section on the visual direction. Seen in
  the browser in all four seasons, from the whole island down to the closest zoom; the
  desktop still draws 60 pictures a second with shadows on. Not done: nothing has been
  tried on a phone, where shadows are the dearest part; no model comes from a file yet;
  figures are not turned the way they walk and do not move their legs; boats, weapons,
  crops and the town hall are as they were; no smoke, no clouds, no foam on the shore.
  The pictures taken before and after are in `.playwright-mcp/`.
  The same day the player found the models far from realistic and asked for more
  realistic trees for a start: built as described under "Trees from close by", seen on
  the page of models and in the game in summer and winter. They are still made in code,
  and stay plain from far off. Not tried on a phone. The player has seen the trees and
  finds them good (2026-11-24): they stay as they are.
  Taken up again the same evening at his word: the ground, the sea and the tufts of
  grass, as described in the section on the visual direction. Measuring then showed that
  the trees from close by, as first built, halved the pictures a second on this machine's
  built-in graphics; they were made cheaper, and the game draws 60 a second again at
  every zoom, on the desktop. He paused the work there.
  On 2026-11-26 he asked for better houses with a medieval look: built, with the town
  hall, seen on the page of models and in a village in the game, still at 60 pictures a
  second.
  The same day he asked for better people, who keep their legs still when they stand
  and move them when they walk: built as described in the section on the visual
  direction, and seen on the page of models, in a village, in a fight with bows, on the
  march, with a party fetching wood, and stock-still under a pause. On the desktop the
  game then drew a frame every 16.7 ms at every zoom, with at most 4 frames in 200
  late: better than before the people moved, since the small batches no longer hold
  the picture up. A soldier in his boat was seen on the page of models and a captain in
  his from afar, not a crossing from close by; nobody was seen swinging an axe from
  close by.
  Then he asked for better fields: built as described in the section on the visual
  direction, and seen on the page of models in all four seasons and in the game in
  summer and autumn, from afar and from close by. The game still drew a frame every
  16.7 ms at every zoom, with at most 1 frame in 210 late. Not seen in the game: spring,
  winter, and a field growing back.
  Then the mine: built as described in the section on the visual direction, and seen on
  the page of models, full and worked out, and in the game on a steep hillside above a
  river (`?seed=14`), where the track first dived like a ladder and the ore rolled to
  the water; hence the limit on its fall, the legs, and a heap kept by the wall. Not
  seen in the game: a mine on level ground, one under snow, one being emptied.
  Then the boats: built as described in the section on the visual direction, and seen
  on the page of models and in the game, where an army of eighteen that the computer
  led rowed across a strait (`?seed=123&rivals=2&lead=ai&day=65&swords=6&bows=5&boats=30`
  is on the water within a day). The crossing drew a frame every 16.7 ms with 3 in 148
  late. Not seen: a landing from close by, a fight at the water's edge, a rival's
  crossing. Nothing of this has been tried on a phone.
  Then the cannon: built as described in the section on the visual direction, and seen
  on the page of models (firing, on the march, on its raft) and in the game: brought
  into action and fired twice in a fight without mercy against thirty raiders
  (`?seed=123&rivals=2&raiders=30&swords=6&bows=5&cannon=1`, then the army sent at the
  raiders), taken along behind an army, and towed across a strait on its raft
  (`?seed=123&rivals=2&lead=ai&day=65&swords=6&bows=5&boats=30&cannon=1`). In its first
  form it stood beside the captain, where the men around it hid it, and once under a
  tree at a wood's edge; hence the flank and the open ground. With the gun in the
  picture and without, the game drew alike at four zooms (0 to 4 frames in some 175
  late at the three nearest, 15 to 25 at the fourth either way, on a machine in use).
  Not seen: the gun on a steep slope, a fight where neither flank has ground for it, a
  gunner falling, a rival's cannon, a fight on the water. Nothing on a phone.
  On 2026-11-27 he asked that people should not walk through each other, and should
  not keep strictly to the middles of tiles: built as described in the section on the
  visual direction, with thirteen tests of its own (`tests/walking.test.ts`: two who
  walk straight at each other never touch and pass on opposite sides, five on one
  spot stand apart and come to rest, a walker goes round what stands fast, nobody is
  pushed into the sea, nothing moves under a pause; a corner is taken in a curve and
  a zigzag straight). Writing them found three faults before anyone saw them: people
  on one spot circled each other for ever, a walker cut the edge of a large thing in
  his way, and a marcher's way behind him was remembered as one straight line. Seen in
  the game: an army of ten marched through a village among its people, a party of
  three fetched wood abreast, a fight with thirty raiders where the two lines met
  shoulder to shoulder, and an army taking to its boats. During the fight the game
  drew with 0 to 5 frames in some 145 late at four zooms. Not seen from close by: two
  armies passing through one another, a messenger running through a crowd, a village
  street between houses at its busiest. Nothing on a phone.
  The same day he asked for people who differ: taller and shorter, longer and shorter
  in the leg and the arm, within what is ordinary; hair of several colours, none bright,
  and some bald; soldiers in uniform, villagers in clothes of darker colours, shoes,
  hose, tunic and cap each of another, and several kinds of plain cap, a šajkača among
  them. Built as described in the section on the visual direction, with fourteen tests
  of its own (`tests/bodies.test.ts`). Seen on the page of models (each cap, a
  bald head, the tallest and the shortest, eight as the game makes them) and in the
  game: a village at its work, with hats and caps, fair, dark and grey heads, and no two
  men dressed alike; an army of twenty whose helmets stand at different heights, each
  man with his wooden sword in his hand; a fight at a village whose people came with
  pitchfork and hoe in hand, a bald man among them; and an army in its boats, every man
  on his thwart. Drawn the old way and the new in turn, three times each, at the zoom
  that costs most and under a clear sky, the game was as fast either way: 0 to 2
  frames in 240 late, once 7. Under rain, on a machine in use, that zoom had 16 to 25
  late the new way and 24 the old. Not seen from close by: a messenger, the men of a
  garrison, a party fetching wood. Nothing on a phone.
  The same day he asked that a right-click should no longer mark the tile in yellow, but
  show an arrow pointing down, gold and glowing a little, that is there at once, moves
  down a little and is gone after half a second: built as described in the section on
  the interface, with five tests of its own (`tests/arrow.test.ts`). Measured in the
  built game, frame by frame: on open ground it stood 13.5 pixels above the clicked point
  at the first picture after the click, came down on that very point without ever
  rising, was whole for three quarters of its time and gone 500 ms after it came; no
  tile turned yellow, and a tile marked by a click before stayed marked and in the
  readout. At a village no arrow showed while the wheel was open; Move dropped it on the
  pointed spot, Gather on the village's centre, in front of its name tag; Attack on
  thirty raiders dropped it on them. With the view sliding it kept to its spot of the
  map, and the army marched once the game was set going. With an arrow up and with none,
  in turn, four times each, the game drew alike (10 late frames in 79 against 11 in 77,
  in a larger window than usual on a machine in use). Not tried: a long press with a
  finger, an order to a captain, a spot that leaves the picture while the arrow is up.
  On 2026-11-28 he asked for people who move more naturally: in a marching army two
  who were close circled each other and went much faster while they did, and whoever
  is in another's path should be gone round at the pace one has. Built as described
  in the section on the visual direction, with eleven more tests in
  `tests/walking.test.ts`: nobody faster than his place and a quarter; two who go the
  same way abreast, in file, askew and on one spot walk on without turning about each
  other; a quicker one goes round a slower one, who keeps his line; one who walks
  through fourteen who stand touches nobody and moves nobody; armies of 20, 40 and 60
  as the game makes them march with nobody over the army's pace by himself and no
  pair half round each other; a place that leaps is walked after. Run against the
  rule as it was, all eleven fail. Measured on the same scenes the old way and the
  new, sixty frames a second: an army of forty at 0.8 tiles a second had men at up to
  5.4 tiles a second and nine pairs more than half round each other in seven seconds,
  one nearly three times round; now the fastest goes 0.94, no pair a third of a turn,
  and the nearest two come is 0.95 of two bodies, where it was 0.74. Two armies of
  thirty walking through each other: 6.9 tiles a second at most before, 1.0 now. In
  a fight between them nobody is faster than his own darting takes him, where before
  a quarter of all steps were. In the built game, the army of twenty sent across open
  ground (`?seed=123&rivals=0&weather=0`), the old rule and the new loaded in turn:
  7.7 tiles a second at most, 18.7 steps in a hundred too fast and three pairs
  circling, one twice round, against 1.08 to 1.43, none and none. That was before
  footing was stilled on the march, which is where those 1.08 to 1.43 came from; the
  game as it is was not measured again. Seen: that army marching through the fields
  of Corholm among its people and coming to stand between its houses, everyone apart.
  One test of the doors had counted a villager standing at his work as gone indoors
  and out again, because people who stood used to creep on for seconds; it now tells
  drawn from moved. Not seen from close by: a fight (it was over, behind a hill,
  before the picture was taken; it was measured), two armies passing through one
  another, a messenger through a crowd, a cannon being gone round. Not measured in
  the game: how fast it draws, which cannot be told while its window is covered.
  Nothing on a phone.
  The same day he asked that a left-click should no longer show the yellow square: the
  mark is gone from the picture altogether (`highlight` and its mesh are out of
  `src/render/view.ts`), and the readout still tells of the tile that was clicked.
  And that the men of an army should differ in the shape of their bodies, having the
  same outfit on body, legs, feet and head: everyone was given a build, as described
  under "No two people alike", villagers and messengers with the soldiers, since it is
  one way of drawing a man. Four tests more, 593 in all. Seen on the page of models: the
  stoutest and the slightest soldier side by side, and eight of one army, each with his
  wooden sword in his hand. Seen in the built game: the army of twenty on open ground
  from as near as the view goes, broad men and narrow ones in the one red uniform, and
  villagers in the fields, a stout one among them. Not seen: a man in his boat, a
  fight, a party fetching wood with its loads. Not measured: how fast the game draws;
  two numbers more go to the graphics card for each person shown. Nothing on a phone.
  And that a fight should be men with a man each, not two crowds darting at one
  another: built as described under "Who fights whom". Twenty-six tests more
  (`tests/fighting.test.ts`), 619 in all; two of them run the game's own fights through
  the code that draws the armies and the defenders. Measured there, sixty pictures a
  second: nobody's place goes faster than 1.2 tiles a second in a fight or changes by
  more than 2 in a second; drawn, kept apart from the others, nobody goes faster than
  1.5, and half the time a man in a fight moves at under a tenth of a tile a second.
  Twenty against twenty stay 0.3 tiles from their men to within a hundredth for as long
  as nobody falls; ten against three are three, three and four; thirty against thirty
  with a man falling every second and a half are fair at every picture, and men change
  only when someone has fallen. Before, by its own numbers, a figure's dart took it a
  third of a tile out and back about once a second, at up to some 2.4 tiles a second.
  Seen, as a plan of every man and his own drawn from the game's fight of twenty
  against thirty raiders: the ways to their men side by side and uncrossed at the first
  moment, the two crowds met after a second and a half, and separate fights of one and
  two on one after six. Seen in the built game, stopped at three moments of that fight:
  the two sides mingled man against man, swords up, and no errors. Not seen: the
  fight in motion, since the test window draws twice a second while it is covered; a
  village defended by its people; archers; a fight with the cannon. Not measured: how
  fast it draws. While looking, the test page stood still twice: the debugger found it
  inside an ordinary call to the graphics card, not in the game's code, and the same
  fight ran through in the tests. Left as it was: the keeper still nudges a man it has
  to move out of another's way, a small start now and then that the limits above do not
  cover. Nothing on a phone.
  On 2026-11-29 he asked that every villager have one house as his base, shared out
  evenly: built as described under "Whose house is whose". Ten tests more, 629 in all.
  Measured in the tests on three islands, sixty pictures a second for two minutes of
  the game: every house holds three or four; everyone who came out of doors came out at
  his own door (1,328, 1,172 and 1,223 times), and all but one or two in a hundred went
  in at it; half of all walking is at the pace the rules give, nine tenths at about 1.1
  times it or less, 99 in 100 at about 1.3 or less, and 3 in 1,000 faster than 1.45;
  people are shown out of doors for 99.8 to 100.1 in 100 of the time the rules have them
  out. A first version, which kept the old way of making up ground at one and a half
  times the pace, had them at that pace for 15 in 100 of their walking: their own door
  is the further one for more than half of all trips. Seen in the built game: Corholm
  with its people about several of its houses, and no errors. Not seen in the game:
  somebody followed from his door to his field and back, a house being built and people
  moving into it, a village's people running out of their own houses against an army and
  home again (that is tested). Not measured: how fast it draws; a way round the houses
  is looked for once for each house and place of work and kept. Nothing on a phone.
  The same day he said that when he attacked another army "they instantly surrender",
  and asked for it to be checked. Read from the game he had running (its own saved copy
  of thirty-five days, looked at and not touched): no enemy had ever laid down his arms
  to him; twice an army of his had to a rival. On day 14 a captain's band of his gave up
  four ticks after it was fallen on. On day 30 his own army fell on a rival's of
  forty-two, was beaten back after one tick with two dead, which by the rules means it
  was all but broken when it set out, or very small (how it stood then is not in the
  copy), and one tick later the rival fell on it and it laid down its arms: he got away
  alone. Rival armies do not go about broken: over 240 days of three games in which the
  player did nothing theirs had morale under 30 on 9 army-days in 2,284. By the rules as they were an army that is attacked while broken yields in that
  tick; thirty-four beat ten in five seconds and two in one; twenty against twenty take
  twenty-four. Asked which of it should change, he chose that a beaten army gets away:
  built as described under that name in the section on fighting, with eight tests of
  its own, 637 in all. Not changed, and said to him: an army caught broken after its
  head start still yields at once, and small bands are still beaten in seconds. Not
  seen in the game: nothing of it; it is in the rules and the wheel's one line, and was
  tried in the tests only, one of them a whole game with its rivals.
  Then he asked for two more rules: that a conquered village cannot stop being his
  unless another army conquers it, and that when an army is defeated its captain
  survives with a chance of 60 in 100. Both built as described, under loyalty and under
  the captains. The first is made the same for every leader, which he did not say:
  a rule for the player alone would be a favour to him that nothing shows. The second
  is taken to be about the captains who lead armies for a leader, his own and the
  rivals', and not about a leader who leads his army himself, who got away every time
  already and still does; and "defeated" as wiped out or having laid down its arms, not
  as beaten back. Eight tests more and three written anew, 645 in all: on three islands
  with rivals, with every owned place kept at no loyalty and no garrison for a month, no
  place changed hands but by an army taking it; of 500 captains whose army was lost, the
  share who got away was within the 54 to 66 in 100 the test allows, each to the biggest
  place of his leader, with his name and his stripes and no soldiers. Not seen in the game: neither; they are in the rules and in
  two lines of the feed.
- **2026-11-29, models from files, sheep and windmills.** He asked for free 3D models that
  suit the game, shown in the browser so that he could choose. A page of suggestions was
  made (private, on claude.ai), each with a code, for houses, town halls, trees, weapons,
  tools, animals and more, from Poly Pizza, Quaternius and Kenney. He chose the Fantasy
  House for the town hall; the weapons and tools of the list where they are better than
  the game's own; a few sheep on the map that an army can kill for food; and a windmill
  of the list by the bigger villages. Built as described: under the ground rules (the
  files, the importer, the credits), under settlements (the hall, the windmill), in the
  new section on sheep, and under the visual direction and what people have in their
  hands. Save format 4. Ten tests of its own and three written anew, 657 in all; type
  check and build clean. Seen in the built game, in a tab of its own: on island 19 a
  windmill by Fendale with its sails to the eye, sheep grazing on two pastures, and the
  Credits screen; on the page of models the hall, the windmill, the sheep, and soldiers,
  an archer, a captain and villagers with the new sword, bow, scythe, axe and sickle in
  hand; no warnings in the console. Not seen: an army killing a sheep in the game (tested
  in the rules only), a mill going up or coming down as a place grows or shrinks, how
  fast it draws (a hall has 5,760 triangles, a mill 1,986, a sheep 894: twelve halls, a
  few mills and a dozen sheep to an island), nothing on a phone.
- **2026-11-29, villagers who flee or fall one by one.** He asked that while a fight goes on
  it be worked out for every villager whether he flees or is killed, by the way the attack is
  fought and how many soldiers are on him; that soldiers do not run one by one but only the
  whole army, as before; and that once two in three of the villagers have fled or been killed
  the rest flee and the fight is over. Built as described under fighting. The fear in the
  three ways of fighting was set by measuring 108 fights before and after, so that the way
  that kills more is also the one that kills the most: with half as much fear again in a
  fight without mercy as in one until they yield (45 against 30), people ran from it so soon
  that in some fights it killed fewer. A garrison is taken
  to fight on when its people have run, which he did not say: it is soldiers, and soldiers
  break whole. The feed now says how many of a place taken fled; the wheel's line for no
  mercy says "kills all it strikes" instead of "kills all". No change to the save. Four tests
  of the old rules written anew (seven with their islands), seven added, 664 in all. One test of the rivals had to
  wait longer: on island 29 the rival takes his side of the water with its people alive,
  raises sixty men there, arms them before he builds boats, and crosses on day 244 instead
  of before day 110. Seen in the built game, a game led by the computer in a tab of its own:
  "Fendale is yours. 1 of yours died, none of theirs. 38 villagers fled.", Ulmoor of 30
  taken without killing with all 30 alive, and the fight for Ulton watched from close by,
  paused at its start: the people of Ulton came out against the army, left the fight a few
  at a time while it lasted and were by their houses when it was over ("Ulton is yours. 1 of
  yours died, none of theirs. 38 villagers fled."); no warnings in the console. Not seen: a
  single villager singled out as he ran, nor a fight without mercy on screen.
- **2026-11-29, falling on an enemy who fights for a place.** He found that when an
  opponent attacks a village and he attacks the opponent, "it is not attacked, and attack
  button is greyed out". Looked into first: by the rules such an attack was never refused;
  in a test the army caught up with the raiders and fought them while they fought the
  village. The button is greyed out only for an army with no soldiers or with morale under
  30, and the game in his browser, read from its saved copy and not touched, has his army at
  day 255 with no soldiers and morale 0: there Attack is greyed out for every target, and its
  line says why. That copy was written by the build before the sheep, so that tab had not
  been reloaded. What he asked for was built as described under fighting: the fight of three,
  and the heart of a place that lasts. Chosen without him: the newcomer's men go for the
  enemy's first and only those left over fall on the people of the place (with every man
  split over both by their numbers, a big village drew most of the blows, ran, and fell to
  the enemy in nearly every fight); a place of the newcomer's own leader is on his side; a
  won fight lifts the people's heart by 20; they get 10 back a day. Save format 5. Seven
  tests of its own, 671 in all. Not seen in the game: any of it.
- **2026-11-29, a lower angle.** He asked for the map to be seen a little closer to level.
  The camera's angle above the horizon is 7 degrees lower at every zoom: 28 closest in and
  48 furthest out, where it was 35 and 55. Seen in the built game, in a tab of its own: an
  island seen from its opening distance, from closest in and with all of it in view; no
  warnings in the console. Not measured: how fast it draws, now that more of the land
  toward the horizon is in the picture.
- **2026-11-29, the board.** He asked for the captains and the map to stay where they are
  on screen, the map touching the lower edge and the upper edge a little above the
  captains' heads, with zooming and moving done inside the map, and the land cut off at its
  edge showing its cut. Built as described under the visual direction and the captains at
  the map. Chosen without him: the board is a square seen as a diamond, as the whole map was
  seen, with sky to either side of it on a wide window; the angle is one for every zoom, 38
  degrees; zooming out stops where the board, turned as it is, still lies wholly over the
  map; the captains stand on the highest ground along the far sides, within limits. The
  angle he asked for an hour before (28 to 48 by zoom) gave way to the one angle. Seen in the
  built game, in a tab of its own: the opening view, the whole island fully zoomed out, a
  village, a hillside close in, the board turned, the board at the corner of the map over
  the sea; a click on the board names the tile and one on the sky beside it nothing; no
  warnings in the console; about 58 frames a second at a middle zoom with the game paused,
  counted roughly on this machine. All 671 tests pass; none of them looks at the picture.
  Not seen: the board on a phone or a narrow window, where its side corners would be cut by
  the window's sides; how a fight or the rain looks at its edge.
- **2026-11-29, boats on every piece of land.** He said that on one map he was on an island
  with no village that makes boats. Counted over 300 islands: a leader started on such land
  32 times, the player 20. Built as described under production: now none. The game open in
  his browser (island 55398, read from its saved copy and not touched) is not one of them:
  his land there has two places that make boats, Eldale, free, and Gargate, Tolgar's. Four
  tests of its own and one written anew, 675 in all. Not seen in the game.
- **2026-11-30, morale and food under the army's tag.** He asked for two bars under "Your
  army 15": morale in blue, food in red. Built for every army of the player's, as described
  under the armies. Seen in the built game, in a tab of its own: a new game's army shows a
  full blue bar and a red one half full, as it starts with half the food it can carry. No
  test looks at the tags; all 675 pass.
- **2026-11-30, arrows at the people, and the captains down to the edge.** He said the
  archers' arrows all went to the same spot, and asked for them to fall among the people of
  the other side; and for the captains beside the board to be bigger, showing down to the
  lower edge of the map in front of them, and more detailed. Built as described under the
  armies and under the captains at the map. A test of its own runs a fight with a village
  through the drawing code: every arrow came down within 0.08 tiles of one of its people, 16
  arrows at 11 different people. Seen in the built game, in a tab of its own: the opening
  view with one captain and with five, close in over a hill, over the sea, and a captain
  with his sword drawn in a fight with raiders; no warnings in the console. All 676 tests
  pass. Not measured: how fast the picture is drawn with the captains made of more parts
  (they are put together into a few meshes each). The fifth and sixth captains, at the
  corners of the board, hang a little below it, cut off along the line of the far side.
- **2026-11-30, the captains' arms down, and harder faces.** He asked for the arms to hang
  down rather than reach forward, and for the captains to look more intimidating, a beard
  or a scar perhaps, as I thought best. Built as described under the captains at the map.
  A ring of fur round the neck, tried first, looked like a rubber ring and was made into
  lumps of fur over the shoulders. Seen in the built game, in a tab of its own, six captains
  at the opening view with their name plates hidden for the look: arms at their sides,
  beards, the player's scar and ermine, the horned and the nose-guarded helmets, the fur
  cap. The faces are small in the picture and seen from above, as the captains look down at
  the map, so the scars and the eyes are hard to make out; a captain looking up, while an
  order is on its way to him, was not looked at. All 676 tests pass; none looks at the
  captains.
- **2026-11-30, the map square on, and the arms straight.** He asked for the map to be
  turned so that it runs parallel to the lower edge of the window, and for the captains'
  arms to hang straight down rather than at a slight angle. Built as described under the
  board and the captains at the map. Turned square on with the captains still behind its
  far side, all of them stood along the upper edge of the window, where the bar and their
  plates hid their faces; leaving room for those made the map half the width of the window
  and the captains two thirds of their size. Asked, he chose the captains at the left and
  right sides. Standing close to the edge there, as first built, they hid the far corners of
  the map and stood in front of one another, three to a side; a step back from the edge, two
  to a side, they stand beside the map. In a window of 1280 by 800 the near corners of the
  board and the nearer captains ran off its sides, so the picture backs off in a narrow
  window. The arms hang with no turn out from the body and none at the elbow; the shoulders
  are a little wider so that a straight arm clears the chest, and the scabbard hangs further
  back so that the hilt clears the left hand. Seen in the built game, in a tab of its own:
  the opening view with one, three, four and seven captains, the whole island, close in, the
  map turned, and a window of 1280 by 800; no warnings. A fight, with the sword drawn, was
  not looked at, nor a phone or a window narrower than 16 by 10, nor how fast it draws. A
  test reads a view saved corner on and finds it turned back; all 677 tests pass.
- **2026-11-30, a press on a captain.** He asked that a click on a captain take the view to
  his army. It was meant to already, as a click on his plate does, but the click never found
  him: the captains are drawn in a layer of their own, and the ray that looks for what was
  pressed was cast only in the island's layer, so a press on a captain went to the ground
  behind him. The ray is now cast in the captains' layer to look for them, and in the
  island's again afterwards. A new test casts a ray from the eye at each of three captains
  standing at the board and finds him, and one at the middle of the board finds none; with
  the fix taken out, it fails. In the built game, in a tab of its own, a click on the chest
  of the captain at the back of the right side made his army the one that takes orders and
  brought the view over to it. All 678 tests pass. Seen then, not changed: the hills along
  that side of the board, close in, hid most of that captain.
- **2026-12-11, the captains at the edge by the waist, and bigger.** He asked for the
  captains not to go up and down with the height of the ground, and to be bigger. Built
  first as he was read: standing at one height beside the board, whatever the ground. They
  stayed where they were in the picture, but wherever the edge in front of one was lower
  than his feet, his boots showed with nothing under them, at the opening view the two
  nearer captains, close in all four. Shown that, he asked for them to meet the edge of the
  map at their waist. Built as described under the captains at the map: half as tall again,
  half as far again from the edge, and standing with the buckle of the belt on the line of the
  edge in front. The picture backs off to leave room for them, so the map is about a tenth
  narrower in a window of 1520 by 664. A new test looks at four captains from 147 views,
  close in, at the opening distance and further out, over hills and the sea: a press just
  under the buckle never meets a captain and one just over it always does, except where a
  hill in front holds him at the most he may rise; with the captains as they were, it fails.
  Seen in the built game, in a tab of its own, at the opening view, with the map moved two
  ways, close in and far out: every captain cut off by the edge at his belt; no warnings.
  Close in, where the edge in front of them is low, the nearer two sink until little more
  than head and shoulders is in the picture. All 679 tests pass; one test of how settlements
  grow ran over its five seconds while the machine was busy, and passes with more time.
  Not measured: how fast the picture is drawn.
- **2026-12-11, the captains twice as big again, the map as big as it was.** He asked for the
  captains to be twice as big, and, told that the picture would back off and the map grow
  smaller, said it should not: the captains could reach above the upper edge of the map.
  Built as described under the captains at the map: twice as tall, twice as far from the
  edge, and the picture made for captains as tall as before, so the map is as big in it as
  it was. In a window of 1520 by 664 their heads come up to about the far part of the map;
  the nearer captain at each side stands in front of the lower part of the one behind him,
  whose face is still seen; the plate over the player's head, close in and far out, lies
  over the line about his army at the upper left. In a window narrower for its height than
  1520 by 664, such as 1920 by 1080 or a tablet, the picture has less room at its sides than
  they need, and they reach past its edges (worked out, not seen). The two tests of the captains now press on a captain's face, and
  allow one captain in front of another above the buckle; both pass. Seen in the built game,
  in a tab of its own, at the opening view, close in and far out; no warnings. Only the
  captains' tests were run for this step.
- **2026-12-12, the map on a table, seen at a slant.** He showed a picture of a map lying in a
  stone table, seen at a slant, with a captain standing behind it, and asked for the same
  angle of the map, two captains on the top and two on the right side, the map and the
  captains in like proportion, and a table round the map so that the captains stand some way
  from it. Asked first whether the map should be seen as a diamond, as in his picture, or
  stay square on, he chose the diamond, and it was built so, at 45 degrees; while it was
  being built he said his picture is not turned 45 degrees, "it has different angle". The
  corners of the map and the slopes of its edges were measured on his picture; built as
  described under the board and the table: turned 22 degrees, its near left corner nearest,
  seen down 24 degrees through a lens 65 degrees high, and the map in the lower part of the
  picture under the captains. The eye was first hung on the table, at the lowest point of the
  board's rim: close in, on a hillside, the land then towered up toward the eye, so the eye
  stays over the middle of the board, and the table may lie up to three tenths of the
  board's reach below it, the map sunk in it there. A captain at the far side is, from his
  waist to the top of his head, about two fifths as tall in the picture as the map is wide;
  in the player's picture, a little under that. The opening view and the closest hold about a
  twentieth less of the map than before: 32 and 5.7 tiles a side, in a window of 1520 by 664. Two new tests: one presses on four captains from 147 views, just
  under and just over the buckle; one looks at the table under 676 views and finds it over
  the rim nowhere, level with the sea furthest out, and sunk close in on some hillsides. All
  680 tests pass. Seen in the game, in a tab of its own, at 1520 by 664 and at 1280 by 720:
  at the opening view, close in, furthest out and turned an eighth; no warnings. Seen then,
  not changed: the plate over the player's head lies over the middle of the line about his
  army at the upper left, and at 1280 by 720 the plate of the captain beside him over its end;
  past the table's right side, under the captains there, the sky shows. Not measured: how
  fast the picture is drawn.
- **2026-12-12, the map half as big again, and the table holding still.** He asked for the
  map half as big again, and for the table not to go up and down while the map is moved. Asked
  where the room for a bigger map should come from, he answered with a picture of the game:
  the captains may reach almost to the bar, and the captains' plates and the line about the
  army may go to the left, above the map. Built as described under the captains, the name
  plates, the board and the table: the captains' crowns 6 CSS pixels under the bar, the plates
  one under another at the left edge under the bar and the readout at the foot of that column
  just above the small map, the captains right of the plates, and the captains two thirds as
  big beside the board, 108 where they were 162. In a window of 1520 by 664 the board is 758
  CSS pixels wide, where it was 505, and the eye about three quarters as far from it, so the
  closest eye is 6 tiles from the middle of the board and the opening one 33, where they were
  8 and 45: they hold 5.8 and 32 tiles a side, as before. The eye now stands over the table,
  so the table and the captains stay where they are in the picture. That brought the land
  close under the eye: close in, some land on the board rose over the eye in a quarter of
  the views, and at the opening land on the far half of the board stood more than half the
  board's reach above the table in about three views in ten, up to the chests of the
  captains behind it; so the table rises where land on the board stands high, and close in
  about a fifth of the views now show the middle of the board sunk in the table by more than
  a quarter of the reach, and fewer than one in fifteen land over the eye (measured on three
  islands, 1,682 views of each at each zoom). Two new tests: the table and the captains stay
  where they are in the picture over 243 views of the island, close in and further out; and
  the captains keep right of the plates in five shapes of window. The table test now looks
  at the land on the board as well as at its rim. All 682
  tests pass. Seen in the game, in a tab of its own, at 1520 by 664 at the opening view, close
  in, panned and furthest out, at 1280 by 720, and at 844 by 390 with four plates and with
  seven; no warnings. Seen then, not changed: with seven plates in a window as low as a
  phone's they stand in three columns and the map is small; a notice in the feed at the upper
  right lies over the head of the captain at the right; the trees are drawn in their boughs
  and leaves from a little further out than before, at the opening view too, since that is
  set by how near the eye is. The picture was drawn about 41 times a second at every zoom in
  that tab, with the machine busy with another game; it was not compared with the build
  before.
- **2026-12-13, the sea level with the table.** He showed a picture of the board close in,
  with the sea in the hole sunk far below the table and a hill on its right, and asked for the
  sea always to be level with the table. Two things were found. Where land on the board stood
  high, the rule of the day before lifted the table over the sea. And where the table did lie
  level with the sea, the walls of the hole were drawn after the sea, which hides nothing drawn
  after it, so they were drawn over the water below the stones, and the sea looked sunk all the
  same. Now the table lies level with the sea wherever the sea is on the board, the board holds
  more of the map where land by the sea would stand too high over it, and the walls of the hole
  are drawn before the sea, which is seen over them. Measured on three islands, about 500 views
  of each at each zoom: wherever the sea is on the board, it is level with the table in all of
  them. Close in and at middle zoom the board holds more of the map than the zoom asks for in 16
  to 27 views in a hundred, more than twice as much in 7 to 14, at most about six and a half
  times as much (by a mountain on the coast, at the closest zoom); at the opening view in none.
  The table test now asks for the sea level with the table and for the land on the board to
  stay under the eye. Seen in the game, in a tab of its own, at 1520 by 664: close in over
  open sea, at a shore with the land high over the table, at a hill inland, and at the view
  that holds the most more of the map than the zoom asks for; no warnings.
- **2026-12-13, the board turned a quarter at a time.** He showed the small map with the
  outline of the board standing crooked in it, the view having been turned, and asked for it to
  lie square with that map. Asked whether the board should turn only a quarter at a time or the
  small map turn with the view, he chose the quarter turns. Seeing them, he asked to turn
  smoothly as before, and the small map was made to turn with the view instead; then he said
  the quarter turns were fine after all, only slower. So the board turns a quarter at a time
  again, as described under the board, swings round no faster than 3 radians a second, and the
  small map is north up as it was. A new test drags, trembles, presses Q and E and reads a
  saved view back, and finds the board at rest square with the map each time, and another
  that it takes a little over half a second to swing a quarter. Seen in the game, in a tab of
  its own, at 1520 by 664: half a second after Q the board is still on its way round, and at
  rest the outline on the small map is square; no warnings.

### Commands

| Command | Does |
|---|---|
| `npm run dev` | Starts the game in the browser with live reload |
| `npm test` | Runs the tests: the rules, and how people are drawn walking |
| `npm run build` | Type-checks and builds into `dist/` |
| `npm run android:sync` | Builds and copies the result into the Android project |
| `npm run android:open` | Opens the Android project in Android Studio |

The Android build needs JDK 21 and an Android SDK with platform 36.

The game opens on its main menu. With any of the additions below in its address it begins a
game at once instead, on a new island unless `?seed=` names one.

Three additions to the game's address help when looking at it: `?seed=123` always gives the
same island, `?day=95` starts that many days in, for example to see winter without waiting, and
`?raiders=30` camps a band of thirty raiders near the army, to try a fight between armies.
A fourth, `?captains=2`, gives the player two captains with a small band each, to try orders
that travel by messenger. A fifth, `?bows=8&swords=6&boats=20&cannon=1`, starts the player's
army with those items, to try weapons and boats without first making them. A sixth,
`?rivals=1`, sets how many rival leaders there are, from none to three; without it there are
two. A seventh, `?lead=ai`, lets the computer lead the player's armies too, to watch a game
play itself: `?seed=6&lead=ai&day=118` is won two days later, and
`?seed=1&rivals=1&lead=ai&day=88` lost three days later. An eighth, `?weather=0`, keeps the
sky clear. To
see rain without waiting for it, `?seed=123&rivals=0&day=62` starts in autumn a few days
before it rains, and `?seed=123&rivals=0&day=92` in winter a few days before it snows. They
combine, as in `?seed=123&raiders=14&captains=2`.

A ninth, `?island=6`, begins that island of the campaign whether it is open yet or not, with
the stripes and the captains kept so far; the seed, the rivals and the weather are then the
island's own. `?island=1&lead=ai&day=28` is won within a day, `?island=4&lead=ai&day=57`
lost within a day, and on `?island=10&lead=ai&day=48` the player is beaten within a day, with
nothing left to him. An island won this way counts like any other if it is the one that was
open. To see a captain come forward: on `?seed=26&lead=ai&day=26` one does within a day. To
see a rival cross the water: on `?seed=30&lead=ai&day=59` one puts out within a day, lands
six days later, and takes a village on the other side four days after that. These days, and
those of the games named above, were measured again on 2026-12-23, the islands with no
captain kept from before: every change to how fights or rivals go moves them. On the ten
islands no rival lands on another shore within 400 days while the computer leads the player;
on islands 5 to 8 and 10 they take to the water, but only to cut across a bay.

`?models` shows the page of models in place of the game, and so does "Models" at the foot of
the main menu: every model the game is drawn with (the four crowns, the three houses, the
four people, the mine), each turning on a stand of its own, in the colours of a season and
of a leader that are picked at the top, and with a line that says how much the game uses it
as the list `IN_USE` stands. A drag turns a model. They are the very shapes the game draws,
so a change to `src/render/models.ts` shows there after the next build.

These additions to the address are aids for building and testing the game. The player has
said (2026-11-24) that jumping to an island ahead of its turn is all right while that is
what is being done: before a release `?island=` is to be closed, or to open only islands
that are open.

On a machine that is busy with other work, `npx vitest run --maxWorkers=3` keeps the longer
tests inside their time.

## 10. Open decisions

- The Android application ID. The placeholder `com.hungerforpower.game` is used until a store
  release is planned; it cannot change after publishing.
- Better graphics, and a choice of models. The player said on 2026-11-24 that he wants
  better graphics than the models made in code gave, and to be able to choose between
  various models for each kind of thing: trees, soldiers and so on. Decided the same
  day: he chooses himself, while the game is being built, and the present build is made
  better first and tuned after. The first pass is done (see milestone 12 under
  Progress). Still open: which of the models he keeps, and what he wants changed in
  them; whether models are to come from files (glTF), and then from where (free packs,
  bought packs, made for the game: decided in part on 2026-11-29, when eight came from
  Poly Pizza, under CC0 and CC BY; see the ground rules); and whether the game stays on Three.js or moves to
  an engine such as Godot or Unity, which the first run on a phone will say most about.
  Whatever the models, they still have to take a leader's colour and the colours of the
  four seasons. Having seen the models on their page, the player said the same day that
  they are far from realistic ones. Realistic models cannot be made from simple shapes in
  code: they are files made in a modelling tool or bought, with painted surfaces, and
  people need moving skeletons. Not decided: how realistic the game is to look, which
  settles whether it stays a browser and phone game on Three.js with model files, or
  moves to an engine and is a desktop game first.
- Milestone 7, production and weapons: the numbers under "As built" in that section were
  chosen while building and are the player's to change. The ones that change how the game
  plays most are how hunger is handled for soldiers left behind at the water, that things
  can be made only in the player's own settlements, how much a sword, a volley and a cannon
  shot count for, how long each item takes, that a messenger always has a boat, how many
  swords and cannon an island can give (one sword to 60 tiles of land, one cannon to 2500),
  and that felled trees do not grow back.
- Milestone 8, rivals and victory: everything under "As built" in those two sections was
  chosen while building and is the player's to change. What changes the game most: that
  there are two rivals unless asked otherwise; that a rival who holds two thirds has won,
  and the player lost, though he may still stand; that a leader who has lost every army
  comes back in a settlement he still holds; that a rival rests ten days after every place
  he takes, and takes the free land before he goes to war; that he falls on an army only
  on his own ground; and that the game goes on until somebody has two thirds, even when
  every rival is beaten.
- Tools that raise a settlement's food output were part of the first plan for crafting. They
  are not part of milestone 7, and have no milestone now.
- Milestone 9, weather: what a march keeps of its pace (three quarters in rain, three
  fifths in snow), how often it rains and snows, and that it touches nothing else. It
  could also spoil the archers' aim, slow the parties that fetch wood and ore, or keep
  villagers at home.
- Milestone 11, the campaign: everything under "As built" in that section. What matters
  most: the table of the ten islands and their seeds; that every island is always the
  same island; how a stripe is earned (one for each island won, as built, or for fights
  won or places taken); how a captain with stripes joins on the next island (when a
  bigger settlement gives a captain, as built, or beside the player from the first day,
  which makes the later islands easier).
- How hard the islands of the campaign are. Nobody has played them through, and the
  later ones may want other seeds, weaker rivals or a stronger start.
- When and how a rival takes to the water (see "Rivals and the water"): that he makes
  boats only when he has nothing better to do, weapons first, and never goes after a
  place that builds boats for the sake of having one.
- Before a release: close `?island=`, which opens any island of the campaign from the
  address, and take "Models" off the main menu. Both stay while the game is being built
  and tested, at the player's word. "Credits" stays: models under CC BY must be credited.
- The page of models shows what is in `src/render/models.ts`, the town hall and the
  windmill among the houses, the people as they stand and walk, with wooden sword, sword of steel, bow and
  boat, the villagers (one in each of the four caps, one bare-headed, one bald, the
  tallest and the shortest there can be, and eight as the game makes them), the six
  tools villagers fight with, each in a villager's hand, the fields (corn,
  greens, a field growing back and a stripped one), the cannon (firing, on the march,
  on its raft), the mine, full and worked out, and a sheep. The captains at the table
  are not on it yet.
- Quality that lowers itself. The game has one switch, "Picture: Sharp/Fast", set by
  hand. An article the player pointed to (a driving world in Three.js, read on
  2026-11-24) starts phones on a lighter setting and lowers quality by counting slow
  frames; the same would fit here, with the trees from close by, the tufts and the
  shadows as the steps. Not asked for yet.
- What a captain's stripes do. Nothing yet, at the player's wish, and it has no milestone.
  They could steady his men's morale, let him lead more soldiers, or raise recruits
  faster.
- Milestone 10, the game shell: four slots for saved games besides the one the game keeps
  itself; the game keeping itself every five days; a saved game opening paused; which
  settings there are; and that a new game is chosen by a number for the island, the
  number of rivals, and weather on or off.
- The Android release build. It needs an Android SDK on the development machine, a large
  download that has not been asked for, and a key to sign the app with, which is the
  owner's to make and to keep. Until then the game runs in the browser only.
- Two orders of the first list have no milestone: Offer alliance and Scout.

## 11. Not in the first version

- Trade. Dropped from milestone 9 on 2026-11-23 at the player's wish.
- Sound and music. Not planned for now.
- Multiplayer. The deterministic simulation keeps it possible later.
- A map editor.
