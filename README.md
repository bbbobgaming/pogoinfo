# Pokémon GO Raid Simulator

Simulates a raid against this month's bosses using your own Pokémon.
Fan-made, for personal non-commercial use. Not affiliated with Niantic, Nintendo, The Pokémon Company or Leek Duck.

## Run
Double-click `index.html`, or open the GitHub Pages site. Everything you enter is saved in that browser automatically.

## Use
1. **Raid Boss** – click one of this month's bosses (with picture). Types, stats, tier and possible moves are filled in.
2. **My Pokémon** – the fastest way is **Scan from screenshot**: drop, choose or paste (Ctrl+V) screenshots of your
   Pokémon from the game. The app reads the name, CP, HP, power-up stardust and moves, looks up types and base
   stats, and lists the level/IV combinations that fit. Check the result (type exact IVs from the in-game appraisal
   if you know them) and press **Save to My Pokémon**. You can also add Pokémon by hand — typing a known name fills
   in its types, stats and move list.
3. **Moves** – moves are added automatically from scans and bosses; you can still add or edit them.
4. **Simulate** – pick up to 6 for your party (or *Auto-pick best 6*), set weather/friendship/players, then
   *Run simulation* or *How many players do I need?*

Screenshots are read inside your browser (Tesseract.js, loaded once from a CDN) and are never uploaded.

## Saving to a file
In Chrome or Edge on a computer, click **Save to file…** in the header to link a JSON file (new or existing).
After that every change is saved to it automatically. After a browser restart, click **Reconnect** once to allow it
again. **Export/Import** still work everywhere for manual backups.

## Updating the data
Double-click **`update-data.cmd`** (about a minute), then reload the page. It rebuilds:
- `data/bosses.js` – current raid lineup and this month's schedule from Leek Duck (via ScrapedDuck), with stats and
  raid moves. Boss pictures are links to Leek Duck's images; none are copied into this project.
- `data/pokedex.js` – every Pokémon's types, base stats and move pool, plus raid move values, from the Pokémon GO
  game master (PokeMiners). Used by the screenshot scanner and name autocomplete.

## What the model includes
- Official damage formula: STAB ×1.2, weather boost ×1.2, type effectiveness, friendship, shadow ×1.2 atk / ×0.83 def.
- Energy from fast moves and from damage taken; boss gains energy from damage too and fires charged moves at random.
- Boss attacks every move duration + 1.5–2.5 s; each player fights their own copy of the boss's attacks, shared boss HP.
- 1 s swap after a faint, configurable rejoin time when the whole party faints, raid timer.

Not modelled: dodging, Mega boost to the party, party power, and raid-boss special mechanics.
Shadow raid HP values are estimates — edit them on the Raid Boss tab if you know better.
