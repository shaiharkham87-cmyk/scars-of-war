# Scars Of War

A turn-based medieval-fantasy conquest and empire game. Raise a Flag, win land on an endless world map that never repeats, and grow a timber fort into a kingdom. It runs in any modern browser, on desktop and phones, and installs to the home screen as an app.

## How it plays

- **Setup.** A globe picks your permanent home. You name your Flag and upload a picture or design one.
- **The opening.** Every visit starts on black: steel letters slam down to spell the name, a dog tag drops on its chain, two claws tear the metal, and the game appears as the theme begins. Browsers keep sound off until you touch the page, so it waits for one tap when it has to. After the first full view there is a Skip button.
- **75 soldiers.** At least nine of every rarity. Most come from packs. Five join you for beating a raid boss three times, and five are paid for by the tavern contracts on the Quests page.
- **Battles.** A 10x5 board split by a river. Each round both sides deploy, set orders (Advance, Hold, Target, Siege), and craft bridges, cannons, walls, and watchtowers. Then the clash plays out. Turns last 35 seconds, and each day of the week has its own weather.
- **Wagers.** Find Match pairs you with someone staking the same kind of thing. The winner takes it. After 25 seconds an AI commander answers.
- **Your base is real.** Raise it through ten stages of five levels, 50 Fort Levels in all, from a wooden palisade to a futuristic citadel. Each level takes materials, gold, and real building time, which runs while you are away. Gems finish the work early or cover missing supplies. The fort also caps your facilities and soldier training, and opens new battlefield structures. Damage stays until you repair it.
- **Territories.** Every map tile you own has its own outpost to upgrade, rename, and staff. Station soldiers there and they gather, build, and stand guard. See [Territories](#territories).
- **Wars.** Attack any higher-level Flag. They cannot refuse. If they are offline, AI defends with their real army and base.
- **Team play.** Open your Flag so others can share its land, treasury, and level, with ranks and permissions. Alliances send help in wars and raid bosses together.
- **The world.** Painted continents, oceans, rivers, deserts, and ice fields without end. Drag any way you like: there is no edge, nothing wraps around, and far regions look different. What a tile pays matches the ground you see, and villages and resource spots pay extra. The minimap shows the land around you, with an arrow pointing home. Use it, **Find a Flag**, and **Go Home** to get around.
- **Seasons.** The land is open up to 224 tiles from the centre (X 0, Y 0). Every 28 days the top player Flag wins a crown and gems, the next frontier ring opens 96 tiles farther out, and a new boss settles there. A golden line on the map marks the border.

Painted art (towns, maps, soldiers, bosses, structures, icons) is in `public/assets`. The castle cutouts, sharper world map, and two icons are derived from it: after changing a painting, run `node scripts/bake-art.js` (needs Chrome). The structures unlocked by high forts come from `node scripts/bake-structs.js`.

The sounds of the opening and the menu theme are in `public/assets/audio`, made by `scripts/synth-audio.py`. The steel texture on panels comes from `node scripts/bake-steel.js`. The opening is `public/js/opening.js`; add `?debug&intro=skip` to the address to go straight in while testing.

Fort levels, costs, and build times are in `public/shared/data.js` (look for "forts"). To try builds quickly on a test server, set `BUILD_SPEED`, for example `BUILD_SPEED=0.01`.

## Play on your own computer

You need Node.js 20 or newer.

```bash
npm install
npm start
```

Open <http://localhost:4500>. To try multiplayer alone, open a second window in a private/incognito tab and press **Find Match** in both.

To play from a phone on the same Wi-Fi, open `http://YOUR-COMPUTER-IP:4500`.

## Share it over the internet in one minute (Cloudflare Quick Tunnel)

This needs no account. Leave `npm start` running, then in a second terminal:

```bash
cloudflared tunnel --url http://localhost:4500
```

Use `./bin/cloudflared` instead if the program is in this folder's `bin`. It prints a `https://something.trycloudflare.com` address. Send that to friends. It works until you close the terminal, and the address changes each time.

## Free hosting

| Host | Steps |
| --- | --- |
| **Render** | Push this folder to GitHub. In Render choose **New > Blueprint**, pick the repository, and apply. `render.yaml` does the rest. Leave the two Stripe values blank. |
| **Railway** | **New Project > Deploy from GitHub repo**. It uses the `Dockerfile`. Add a `SAVE_SECRET` variable (any long random text), then **Settings > Networking > Generate Domain**. |
| **Fly.io** | Run `fly launch` (accept the `Dockerfile`, internal port `4500`), then `fly secrets set SAVE_SECRET=$(openssl rand -hex 32)` and `fly deploy`. Keep it to one machine: `fly scale count 1`. |

Good to know:

- **Free plans change.** Check each host's current pricing before you rely on it.
- **Free Render servers fall asleep** when idle, so the first visit after a break can take a minute.
- **Free disks are temporary.** The server's `data/db.json` can be wiped on a restart or redeploy. Each player's browser also holds a signed copy of their own progress, and the server restores it at the next visit as long as `SAVE_SECRET` has not changed. The save includes their empire, and land comes back if nobody else has claimed it. Player-made alliances, shared Flag membership, chat, reports, and uploaded flag pictures live only on the server, so they are lost. For a permanent world, attach a disk and point `DATA_DIR` at it.
- **Run one server only.** Matchmaking and live battles are held in memory.

## Allied empires, deck slots, and dev tools

- **Request Alliance.** Tap an empire on the map. Players answer from the Inbox (the envelope at the top). AI warlords answer at once, and care about your Flag Level and whether you attacked them or broke an oath. Allies have green borders, send soldiers to wars and boss battles, and can join when you call. This is separate from the Alliance tab, where many commanders join one group.
- **Deck slots.** A deck starts with 6 slots. Every Flag Level adds one, and up to 10 more can be bought with gems, each dearer than the last.
- **Dev tools** are at the bottom of the game's Settings. They open by themselves at `http://localhost:4500` on the computer that runs the server. Anywhere else, including the public tunnel, they need the key in `data/admin_key.txt` (at least 16 characters). Keep that file private. An account that uses them is marked for good and left out of every ranking.
- To put accounts in infinite mode at the next start, save `{"pids": ["p_..."]}` as `data/dev-accounts.json`. It is used once, then renamed.

## Territories

The **Territories** tab lists all your land, with your home marked. Open one to see its outpost and the soldiers working there.

- **Levels.** 1 to 10, each territory with its own timer, so several can build at once. Level 2 costs 60 gold, 40 wood, and 40 stone, and each step costs 1.6 times more. Iron joins at level 5. Building takes 5m, 15m, 45m, 2h, 4h, 8h, 12h, 18h, then 24h. Gems finish a build or cover missing supplies, as in the fort. Each level adds 25% production, 3% fort HP, and room for 10 more soldiers. The home territory follows your Fort Level and holds 20 soldiers plus 2 per level after the first.
- **Gathering.** Forest gives wood and food, hills stone and iron, mountains iron and stone, plains food and gold, desert gold and stone, swamp wood and shards, coast food and gold. Ocean and ice cannot be owned. Goods gather while you are away, until storage holds 24 hours of the land's output without soldiers. Press **Collect** to take them. In a shared Flag they go to the treasury.

| Stationed soldiers | Gathering | Building speed | Fort HP |
| --- | --- | --- | --- |
| 10 | +50% | +27% | +10% |
| 30 | +100% | +60% | +20% |
| 50 | +125% | +79% | +25% (most) |
| 90 | +150% (most) | +100% (most) | +25% |

- **Who fights.** Stationed soldiers still count for army size and perks, but never fight in a deck. You can have only as many copies of a soldier on the field at once as you have free, and a deck soldier always keeps at least 1 free. You cannot move soldiers during a battle.
- **Defending.** When land is at stake, each player fights behind the territories they stand to lose. Their levels and garrisons add fort HP, which takes damage first, and guards: 1 with 5 soldiers, 2 with 25, and 3 with 60. In a war for other stakes the defender's home garrison helps. In an alliance strike it is the target's nearest territory. Friendly, Gem, and material duels, solo battles, and bosses are not affected.
- **Losing land.** The soldiers and stored goods return to the old owner. The territory drops one level, and any unfinished upgrade is lost.

On the first start after this update, land income that was already waiting is paid out once, every territory starts at level 1, and the old save is kept as `data/db.before-territories.json`. Numbers are in `public/shared/territory.js`.

## Perks and special tiers

Every soldier has its own perk. It unlocks once you own enough of **that** soldier, and three special tiers then add 4%, 8%, or 12% health and damage and a stronger perk. Tiers need more soldiers at every Flag Level, so a tier can slip back when your Flag levels up. The perk itself never does.

| Rarity | Perk | Tiers 1 / 2 / 3 at Flag Level 1 | Flag Level 5 | Flag Level 10 |
| --- | --- | --- | --- | --- |
| Common | 20 | 40 / 80 / 140 | 65 / 130 / 225 | 95 / 190 / 330 |
| Rare | 25 | 50 / 100 / 175 | 80 / 160 / 280 | 115 / 235 / 410 |
| Epic | 30 | 60 / 120 / 210 | 95 / 190 / 335 | 140 / 280 / 495 |
| Legendary | 40 | 80 / 160 / 280 | 130 / 255 / 450 | 190 / 375 / 660 |
| Mythic | 50 | 100 / 200 / 350 | 160 / 320 / 560 | 235 / 470 / 820 |

The server reads your saved army and Flag Level when a battle starts and keeps them for that battle. AI commanders and reinforcements fight without perks. An offline player's defenders use their owner's perks.

| Soldier | Own | Perk when it first unlocks |
| --- | --- | --- |
| Vowblade Squire | 20 | **One Step Longer**: The first killing blow each battle fails. It stands back up with 12% health. |
| Reedbow Scout | 20 | **Gap in the Plate**: Arrows pierce shields, Hold, and armor perks, and hit Tanks 15% harder. |
| Gate Warden | 20 | **Hinge and Bar**: Takes 15% less damage from everything. |
| Thistle Imps | 20 | **Too Small to Hit**: Takes 50% less damage from blasts and splash. |
| Ember Acolyte | 20 | **Coals in the Collar**: Its target keeps burning for 30% of the hit at the end of the round. |
| Moss Mender | 20 | **Deep Moss**: Healing reaches 1 tile farther and mends 20% more. |
| Log Trundler | 20 | **Downhill Start**: Hits structures and bases 20% harder. |
| Pikeline Militia | 20 | **Points Out**: Stabs melee attackers first, for 35% of its own damage. |
| Kestrel Lancer | 25 | **Borrowed Wind**: Flies 1 tile farther, and hits 15% harder after flying 3 tiles or more. |
| Brine Harpooner | 25 | **Reel Them In**: Hits distant foes 15% harder and drags them 1 tile closer. |
| Ironbriar Brute | 25 | **Long Thorns**: Reflects 10% more damage, and ranged attackers feel the thorns too. |
| Hexweaver | 25 | **Knotted Nerves**: Everyone caught in the hex deals 18% less damage with their next attack. |
| Duskblade | 30 | **Second Shadow**: The first hit lands 15% harder, and every kill readies it again. |
| Galewright | 30 | **Forked Sky**: Lightning leaps to 1 more enemy, and each leap deals 70% damage instead of 60%. |
| Bastion Ballista | 30 | **Braced Frame**: Hits 18% harder in any round it does not move. |
| Dawnchanter | 30 | **Second Verse**: Shields come every 2nd round instead of every 3rd, and are 10% stronger. |
| Cinderdrake Magus | 40 | **Wide Wake**: The blast spreads 2 tiles, dealing 25% damage in the outer ring. |
| Sunlance Paragon | 40 | **Clean Through**: A charge also runs through foes up to 2 tiles behind the target for 50% damage. |
| Umbral Harrower | 40 | **Shared Supper**: Also heals the most wounded ally within 3 tiles for 15% of the damage dealt. |
| Worldroot Colossus | 50 | **Under the Canopy**: Allies next to it take 12% less damage. |
| Seraphine of the Ninth Bell | 50 | **The Ninth Bell**: Once per battle, the first ally to fall within 3 tiles rises again with 30% health. |
| Bogmaw Crusher | 25 | **Down in One**: Swallows a soldier whole if its hit leaves them at 12% health or less. |
| Rimewing Shrike | 30 | **Brittle Frost**: Foes she hits take 12% more damage until the end of the next round. |
| Slagforge Hulk | 30 | **Overfull Furnace**: Its death explosion reaches 2 tiles and hits 25% harder. |
| Hollow Chorister | 40 | **Opening Number**: The first wisp comes at once, and every wisp has 30% more health and damage. |
| Starless Wyrmling | 50 | **Growing Appetite**: Hits 4% harder for every round it has been on the field, up to 5 rounds. |
| Lantern Pilgrim | 25 | **Steady Flame**: Its light lends 6% more damage, and clears slows, burns, hexes, and frost from allies within 2 tiles each round. |
| Roadwarden Houndmaster | 25 | **Full Kennel**: Brings 1 more tracker, and they all have 15% more health and damage. |
| Tollkeeper Bombardier | 30 | **Second Payment**: A second charge goes off on the same spot at the start of the next clash for 35% damage. |
| The Crownless Marshal | 40 | **No Crown but Ours**: Each kill shields the Marshal and allies within 2 tiles for 8% of the Marshal's full health. |
| Hedgerow Spearhand | 20 | **Set the Spear**: Hits 18% harder against any foe that moved this clash or the last one. |
| Pebble Slinger | 20 | **Skipping Stone**: The stone skips on to one more foe within 2 tiles of the target for 40% damage. |
| Quiltcoat Axeman | 20 | **Seven Coats**: Arrives with a shield worth 18% of its health. |
| Ditchwater Goblins | 20 | **Gang Up**: Hits 12% harder for each other ally standing next to the target, up to 3. |
| Granny Nettlewick | 20 | **Kettle Broth**: Each round the most wounded ally within 2 tiles recovers 6% of its full health. |
| Camp Drummer | 20 | **Hold the Beat**: Allies within 2 tiles that are on Hold take 10% less damage. |
| Candlecap Miner | 20 | **Undermine**: Hitting a battlefield structure also shakes the enemy base for 15% of the blow. |
| Fenwatch Arbalist | 20 | **Zeroed In**: Every shot in a row at the same target hits 12% harder than the last, up to 3 times. |
| Rubble Carter | 20 | **Spare Stones**: Each round it patches your structures within 2 tiles for 8% of their full health. |
| Ashlance Outrider | 25 | **Ride Through**: After a charge it takes 20% less damage until its next turn. |
| Mewsward Falconer | 25 | **Loose the Hawk**: At the end of each round the hawk strikes the weakest foe anywhere for 22% of the Falconer's damage. |
| Hoarfrost Sage | 25 | **Hard Freeze**: Hits 18% harder against any foe that was slowed this round or the last one. |
| Brasshold Defender | 25 | **Take the Blow**: Steps in front of allies next to it, taking 18% of every hit aimed at them. |
| Dunecaller | 25 | **Scouring Sand**: Strips shields from every soldier it hits, and hits shielded foes and foes on Hold 18% harder. |
| Plague Almoner | 25 | **Catching**: Poisons its target for 15% of the hit in each of the next 3 rounds. If a poisoned foe falls, the poison jumps to foes next to it. |
| Kegbelly Cannoneer | 25 | **Point Blank**: Hits a foe right in front of it 20% harder and knocks it back 1 tile. |
| Veilstalker | 25 | **Hard to Pin**: Takes 22% less damage from ranged attacks, towers, and cannons. |
| Gloamwarg Rider | 25 | **Blood Scent**: Hits 18% harder against soldiers below half health. |
| Gorehelm Reaver | 30 | **Blood Price**: Hits harder the more it is wounded, up to 40% harder near death. |
| Stormfist Adept | 30 | **Left, Then Right**: Strikes the same target a second time for 22% damage. |
| Skyreach Gryphoneer | 30 | **Above It All**: Takes 15% less damage from soldiers that cannot fly. |
| Ramhorn Juggernaut | 30 | **Ground Shaker**: Every blow also shakes all other foes next to the Juggernaut for 30% damage. |
| Moonwell Oracle | 30 | **Brimming Cup**: Each heal also leaves a shield worth 30% of it. |
| Coilbow of Reedmere | 30 | **Cold Venom**: Each arrow also takes 6% of the target soldier's remaining health. |
| Bellward Templar | 30 | **Answering Toll**: At the end of each round the bell throws 20% of the damage it took back at every foe within 1 tile. |
| Boilerwright | 30 | **Hot Barrels**: Your fort guns and crafted guns hit 10% harder while it stands. |
| Frostbeard Jarl | 30 | **Winter Walks With Him**: Each round, foes next to him are slowed and take 14% of his damage. |
| Pridewall Paladin | 40 | **Face the Lion**: Enemy soldiers within 2 tiles deal 15% less damage to anyone but the Paladin. |
| Stormroc Rider | 40 | **Thunder Follows**: Every second strike hits 35% harder. |
| Harpstring Deadeye | 40 | **Carrying Note**: Hits 5% harder for every tile between it and the target. |
| Noonday Golem | 40 | **Second Noon**: Once per battle, falling below half health relights its core and restores 16% of its full health. |
| Ringblade Dancer | 40 | **The Way Back**: The ring cuts every foe standing between the Dancer and the target for 45% damage. |
| Undertow Maiden | 40 | **Crowded Waters**: Hits 7% harder for every extra foe caught in the wave. |
| Bramblehold Ancient | 40 | **Deep Roots**: While on Hold it regrows 4% of its full health every round. |
| Dawnwing Oathbearer | 40 | **Carry Their Names**: Hits 8% harder for every ally that has fallen within 3 tiles of it, up to 5. |
| Hornmarshal of the Red Host | 40 | **Sound the Charge**: Allies within 2 tiles hit 10% harder in any round they moved 2 tiles or more. |
| The Unburied King | 50 | **Rise, My Host**: Every soldier he fells rises on your side as a Barrow Levy with 12% of his health and damage. |
| Regent of the Drowned Reef | 50 | **Living Reef**: Takes 4% less damage for every round it has been on the field, up to 4 rounds. |
| The Everember | 50 | **From the Ashes**: The first time it falls, it bursts over foes within 1 tile for its full damage and rises again with 20% health. |
| The Walking Foundry | 50 | **Feed the Furnace**: Repairs itself for 14% of the damage it deals to structures and bases. |
| Matron of the Last Eclipse | 50 | **Totality**: Every 3rd round she is on the field, the sky goes dark and every foe takes 22% of her damage. |
| The Greenwood Queen | 50 | **Spring Everywhere**: Every ally on the field, near or far, regrows 2% of its full health each round. |
| Prismheart Wyrm | 50 | **Full Spectrum**: Hits 4% harder for every other role fighting on your side. |
| The Chained Barrow | 50 | **Room for One More**: Whenever any soldier falls, friend or foe, the Barrow mends 2% of its full health. |
| Archon of the First Dawn | 50 | **Mercy of Morning**: The first time each ally within 3 tiles drops below half health, it gains a shield worth 12% of its full health. |

Counts and formulas are in `public/shared/data.js` (`PERKS`, `PERK_NEED`, `SPECIAL_TIERS`, `TIER_FLAG_STEP`). The effects are in `server/tactics.js`.

## Settings (environment variables)

| Name | Purpose |
| --- | --- |
| `PORT` | Port to listen on. Default `4500`. |
| `DATA_DIR` | Folder for `db.json`, flag pictures, reports, and the blocked words list. Default `./data`. |
| `SAVE_SECRET` | Signs player save files. Set it once on a host and never change it. |
| `PUBLIC_URL` | Your site address, for example `https://oathmarch.onrender.com`. Set this if you turn on payments. |
| `WORLD_SEED` | Picks the planet for a brand new world (a whole number). If unset, it follows `SAVE_SECRET`, or is random. |
| `SEASON_DAYS` | Season length. Default `28`. Applies from the next season. |
| `ADMIN_KEY` | Turns on the two admin commands below. At least 8 characters. Leave unset to keep them off. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Payments. Leave unset to keep them off. |

## Keeping it friendly

Players can upload flag pictures and chat with strangers, so an adult should look in now and then.

- **Blocked words** are in `data/blocked-words.txt`, one per line. Restart after editing. In chat they become `####`, and a message the filter already changed cannot be reported. Flag and player names that contain one are refused.
- **Reports** about chat messages and flags are saved in `data/reports.json`. Nobody is notified, so check the file.
- **Pictures are not screened automatically.** Only the file type, shape, and size are checked. To remove a bad one, set `ADMIN_KEY` and run:

```bash
curl -X POST -H "Authorization: Bearer YOUR_ADMIN_KEY" "https://YOUR-SITE/api/admin/clear-flag?id=FLAG_ID"
```

`FLAG_ID` is in the report. To end the season early, send the same kind of request to `/api/admin/season`.

## For parents: real-money Gem bundles

**Payments are off by default.** Until an adult adds both Stripe keys, every bundle says "Coming soon", its button is disabled, and nothing can be charged.

Before turning them on, please know:

- Gems can buy soldier packs with random contents. Some countries restrict or ban paid random items, especially for children. The odds are shown in the game, but check the rules where your players live.
- **Gems are kept in two separate piles.** Earned gems can be wagered. Bought gems never can, and the server enforces it. Wagering can still raise legal or app store questions in some places, so check before you take payments.
- The Stripe account must belong to an adult, who is responsible for refunds and taxes.
- Use hosting with a **permanent disk** first. On a temporary disk, a purchase can be lost if the server restarts before the player's browser has saved it.

### Step 1: Try it in Test Mode (no real money)

1. Create an account at [stripe.com](https://stripe.com) and switch the dashboard to **Test mode** (also called a sandbox).
2. Go to **Developers > API keys** and copy the **Secret key**. It must start with `sk_test_`.
3. Go to **Developers > Webhooks** and add an endpoint:
   - URL: `https://YOUR-SITE/api/stripe/webhook`
   - Events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`
4. Open the new endpoint and copy its **Signing secret**. It starts with `whsec_`.
5. On your host, set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `PUBLIC_URL`, then restart.
6. In the game open **Shop > Gem bundles**. It should say test mode is on. Buy a bundle with card number `4242 4242 4242 4242`, any future date, and any CVC.
7. The Gems should appear within a few seconds. If they do not, look at the webhook's delivery log in Stripe.

To test on your own computer, install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run `stripe listen --forward-to localhost:4500/api/stripe/webhook`. It prints a `whsec_` value to use. Then start the game with:

```bash
STRIPE_SECRET_KEY=sk_test_... STRIPE_WEBHOOK_SECRET=whsec_... npm start
```

### Step 2: Go live

Only after Test Mode works: finish Stripe's account activation, leave test mode, repeat steps 2 to 5 with the live `sk_live_` key and a **new** live webhook, then make one small real purchase and refund it.

To switch payments off again, delete `STRIPE_SECRET_KEY` and restart.

Never put keys in the code, in GitHub, or in a chat. If one leaks, roll it in the Stripe dashboard right away.

Prices live in `GEM_BUNDLES` in `public/shared/data.js`.

## How it fits together

```
server/index.js      HTTP, WebSocket, and API routes
server/match.js      matchmaking, wagers, wars, and live battle rooms
server/tactics.js    the turn-based battle engine (the server decides everything)
server/tacai.js      AI commanders
server/world.js      Flags, land, bases, treasury, ranks, seasons
server/territory.js  territory levels, garrisons, gathering, storage, and defences
server/chat.js       chat channels, blocking, reports
server/game.js       profiles, economy, quests, rewards, leaderboard
server/alliances.js  alliances and their campaigns
server/stripe.js     optional payments
server/db.js         saving, and signed save restore
public/shared/data.js  soldiers, bosses, quests, packs, prices, odds (used by both sides)
public/shared/worldgen.js  the planet: terrain, rivers, biomes, villages, all grown from one seed (used by both sides)
public/shared/territory.js  costs, times, and limits for territories (used by both sides)
public/js/territory.js the Territories screens; outpost.js draws the outpost and its working soldiers
public/js/terrain.js paints and caches map chunks; worldmap.js draws and moves the map; atlas.js streams claimed land
public/js/opening.js the opening; audio.js plays music and sound; embers.js drifts sparks behind the menus
public/js/           the rest of the browser client
```

Terrain is never saved. `data/db.json` holds only the `worldSeed`, claimed tiles, empires, and lairs. Changing how `worldgen.js` shapes land would move the ground under existing empires, so a test guards it, and saves remember the recipe they were made with (`GEN`). Terrain is a pure function of the seed and two whole numbers, so only claimed tiles and lairs are saved.

A save from the old wrapping globe is moved at the first start (`server/migrate.js`). Globe coordinates (X, Y) become about (X - 192, Y - 96), then each empire is set down on the nearest spot where its land fits and looks the most like before. Size, levels, names, garrisons, goods, and running builds are kept. The old file stays as `data/db.before-infinite.json`. To go back, stop the server, put that file back as `data/db.json`, and run the older version of the game. `server/globe.js` is the old generator and is only used for this move.

Most balance changes need only `public/shared/data.js`; what land pays is in `worldgen.js`. Run `npm run balance` afterwards to see simulated win rates.

## Checks

```bash
npm test          # syntax check, then the full server test (about 30 seconds)
node test/verify.js world setup   # only the named groups
npm run test:ui   # screenshots go to .tmp/shots; plays through the real interface in headless Chrome (needs Chrome installed)
```

## Turning it into a phone app later

It already installs from the browser ("Add to Home Screen"). For app stores, wrap your hosted address with [Capacitor](https://capacitorjs.com) or, for Android, [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap). Stores require their own payment systems for digital goods, so Stripe bundles must stay off in those versions.
