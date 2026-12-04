# Pokémon GO Raid Simulator

Simulates a raid against one boss using the Pokémon you enter yourself.

## Run
Double-click `index.html` (opens in your browser). Everything you enter is saved in that browser automatically.

## Use
1. **Raid Boss** – click one of this month's bosses. Its types, stats, tier (HP, timer) and possible moves are
   filled in for you, and its moves are added to your Moves list. You can still edit anything by hand.
2. **Moves** – add the moves your own Pokémon use (raid/PvE power, energy, duration).
3. **My Pokémon** – types, base stats, level, IVs, shadow, and moves.
4. **Simulate** – pick up to 6 for your party (or *Auto-pick best 6*), set weather/friendship/players, then
   *Run simulation* or *How many players do I need?*

Click **Load example** to see a filled-in Groudon raid. Use **Export/Import** to back up or move your data.

## Updating the boss list
The bosses live in `data/bosses.js`, a small file covering the current month. When the rotation changes,
double-click **`update-bosses.cmd`** (takes about a minute), then reload the page. It downloads:
- the current raid lineup and the upcoming raid schedule from Leek Duck (via the ScrapedDuck feed), and
- stats and raid move values for just those bosses from the Pokémon GO game master (PokeMiners).

## What the model includes
- Official damage formula: STAB ×1.2, weather boost ×1.2, type effectiveness, friendship, shadow ×1.2 atk / ×0.83 def.
- Energy from fast moves and from damage taken; boss gains energy from damage too and fires charged moves at random.
- Boss attacks every move duration + 1.5–2.5 s; each player fights their own copy of the boss's attacks, shared boss HP.
- 1 s swap after a faint, configurable rejoin time when the whole party faints, raid timer.

Not modelled: dodging, Mega boost to the party, party power, and raid-boss special mechanics.
Shadow raid HP values are estimates — edit them on the Raid Boss tab if you know better.
