# pogoinfo — Pokémon GO raid simulator and info

Simulates a raid against the current raid bosses using your own Pokémon.
Fan-made, for personal non-commercial use. Not affiliated with Niantic, Nintendo, The Pokémon Company or Leek Duck.

## Run
Double-click `index.html`, or open the GitHub Pages site. Everything you enter is saved in that browser automatically.

## Use
1. **Raid Boss** – click one of the current raid bosses (with picture and "Now · until <date>"). Types, stats, tier
   and possible moves are filled in. **Recommended counters** shows the 9 best Pokémon, with pictures, to fight it (level 40 or 50,
   IVs 0/0/0, each with its best moveset; switches for Megas, Shadows, Legendaries (with Mythicals and Ultra Beasts), legacy moves, or only your own Pokémon). It is a
   quick estimate — damage per second and how long it lasts against the boss's moves — not a full battle simulation.
2. **My Pokémon** – the fastest way is **Scan from screenshot**: drop, choose or paste (Ctrl+V) screenshots of your
   Pokémon from the game. The app reads the name, CP, HP, power-up stardust and moves, looks up types and base
   stats, and lists the level/IV combinations that fit. Check the result (type exact IVs from the in-game appraisal
   if you know them), tick **Mega** if you use it as a Mega (IVs come from the normal form, then it is saved with
   Mega stats and types) and press **Save to My Pokémon**. You can also add Pokémon by hand — typing a known name fills
   in its types, stats and move list.
3. **Simulate** – your best 6 Pokémon for the chosen boss are picked automatically (change any slot to set your
   own; picking a new boss re-picks). Set the conditions, then *Run simulation* or *How many players do I need?*
   - Each run is 30 battles for **every possible boss moveset**, shown as "if the boss has … the result is …",
     with the range of the boss's HP taken off (lowest–highest battle) and a verdict such as *Unable to solo*.
   - **Other players (same team)**: 0 means solo; raise it to see how a group does.
   - **Party Play** (2–4 people): Party Power doubles your next charged attack after 18/9/6 attacks (commonly
     reported numbers, an estimate).
   - **Dodge**: each boss charged attack is dodged with the chance you set; a good dodge takes 25% damage, and
     every dodge costs 0.5 s.
   - **Mega only (revive and reuse)**: fight with just your chosen Mega, reviving it each time it faints. The party
     slots are locked while this is on; a Mega you add is chosen automatically.
   - A party holds **one Mega**, like in the game: choosing a second one takes the first one out.
     Your Mega boosts the party ×1.1 (×1.3 for moves of its type); whether it boosts itself is optional.
- **Events** – current and upcoming Pokémon GO events from Leek Duck (name, type, dates, picture). Click one for the
  details on Leek Duck. Raid boss events are left out (see the Raid Boss tab). The last list is saved in the browser,
  so it still shows offline; events that are over are then marked "Ended".
4. **Moves** – pick a Pokémon to see every move it can learn, with raid and PvP numbers side by side, tags for
   **Legacy / Elite TM** moves, **Purified only** (Return) and **STAB**, and short PvP effects (e.g. "Own Attack −2").
   The simulator's own move numbers can still be edited under "Advanced" at the bottom (rarely needed).
   Type a move name instead to list every Pokémon that learns it. Pictures come from Leek Duck's image links.
   A Pokémon's page also shows its **evolution family** (with candy, items and other conditions from the game
   master; click one to open it), and the search suggests a family's other members too.
   Pokémon not in Pokémon GO yet are greyed out with "not in game yet" (and left out of Recommended counters).
   That list is kept by hand in `data/not-in-game.js` (Pokédex numbers): delete a line when one is released.

5. **PvP** – pick a league or cup (the ones running now and coming next, with dates, come from the game's own GO
   Battle League schedule). Every Pokémon allowed in it is powered up as far as the CP cap allows (IVs 0/0/0) and
   ranked by stat product (Attack × Defense × HP), shown as a score against the best (= 100); it can also be sorted
   by Attack or by bulk (Defense × HP). Tap a Pokémon for **Why this rank?**: its Attack, Defense and HP against the
   league, its Attack and Bulk ranks, and one sentence explaining the rank. Switches for Megas
   (where allowed), Best Buddy (+1 level) and **Only my Pokémon** (with their own IVs). Moves and typing are not counted.
   `update-data.cmd` refreshes the cups (`data/pvp.js`).

**EN / ไทย** (top of the page) shows Pokémon, move and type names in Thai, and Thai names can be typed into the
search and name boxes. The Thai names are the game's own Thai text (PokeMiners' pogo_assets, last updated
August 2025), so Pokémon and moves newer than that stay in English. Buttons, headings and events stay in English,
saved data stays in English, and the screenshot scanner still needs English screenshots.

Screenshots are read inside your browser (Tesseract.js, loaded once from a CDN) and are never uploaded.

## Saving to a file
In Chrome or Edge on a computer, click **Save to file…** in the header to link a JSON file (new or existing).
After that every change is saved to it automatically. After a browser restart, click **Reconnect** once to allow it
again. **Export/Import** still work everywhere for manual backups.

## Updating the data
**The raid boss list updates itself** every time you open the page: the app reads Leek Duck's current raid page
(via ScrapedDuck) and its event pages for the dates, straight from your browser. The note under the boss list says
whether you see the live list or a saved copy (when you are offline or Leek Duck can't be reached).

**Raid days** (like Clone Special Raid Day) are read from the event's own page on the day itself: its bosses are added
with their hours, and the usual raids are greyed out as "Paused today" when the page says they won't take place. The
hours and the pause are read from normal sentences, so if Leek Duck words them differently the card shows the event's
own times and nothing is paused.

Double-click **`update-data.cmd`** (about a minute) now and then, mainly when new Pokémon or moves arrive in the game,
then reload the page. It rebuilds:
- `data/bosses.js` – the saved copy of the boss list, used when the live list can't be loaded: the bosses on Leek
  Duck's current raid page, with their end dates from Leek Duck's event schedule (marked "estimated" when not
  announced), stats and raid moves. Boss pictures are links to Leek Duck's images; none are copied into this project.
- `data/pokedex.js` – every Pokémon's types, base stats and move pool, plus raid move values, from the Pokémon GO
  game master (the copy at github.com/alexelgt/game_masters, which updates within days of the game; the older
  PokeMiners copy stopped in August 2026 — if this one stops too, change the address near the top of
  `tools/update-data.ps1`). Used by the screenshot scanner, name autocomplete and the live boss list (stats and moves).
  Each Mega's own "+" move (e.g. Ominous Wind+ for Mega Chandelure) comes from the game master with raid and PvP numbers.
  **PvPoke**'s data adds anything the game master is missing: extra move lists, legacy / Elite TM marks, the proper
  "+" move names and PvP numbers. A move with no raid numbers shows "—" in Raid mode and can't be used in the simulator.
- `data/thai.js` – Thai Pokémon, move and type names from the game's Thai text file
  (github.com/PokeMiners/pogo_assets).

## What the model includes
- Official damage formula: STAB ×1.2, weather boost ×1.2, type effectiveness, friendship, shadow ×1.2 atk / ×0.83 def.
- Energy from fast moves and from damage taken; boss gains energy from damage too and fires charged moves at random.
- Boss attacks every move duration + 1.5–2.5 s; each player fights their own copy of the boss's attacks, shared boss HP.
- 1 s swap after a faint, configurable rejoin time when the whole party faints, raid timer.
- Dodging boss charged attacks, Mega boost, Party Power (all optional settings).

Not modelled: other players' Megas and raid-boss special mechanics.
Shadow raid HP values are estimates — edit them on the Raid Boss tab if you know better.
