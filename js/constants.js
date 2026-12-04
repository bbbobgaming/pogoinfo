/* Fixed game rules only (no Pokémon/move database). Values from the Pokémon GO game master. */
const GO = (() => {
  const TYPES = ['normal', 'fighting', 'flying', 'poison', 'ground', 'rock', 'bug', 'ghost', 'steel',
    'fire', 'water', 'grass', 'electric', 'psychic', 'ice', 'dragon', 'dark', 'fairy'];

  // TYPE_CHART[attackType][index of defending type in TYPES]
  const TYPE_CHART = {
    normal:   [1, 1, 1, 1, 1, .625, 1, .390625, .625, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    fighting: [1.6, 1, .625, .625, 1, 1.6, .625, .390625, 1.6, 1, 1, 1, 1, .625, 1.6, 1, 1.6, .625],
    flying:   [1, 1.6, 1, 1, 1, .625, 1.6, 1, .625, 1, 1, 1.6, .625, 1, 1, 1, 1, 1],
    poison:   [1, 1, 1, .625, .625, .625, 1, .625, .390625, 1, 1, 1.6, 1, 1, 1, 1, 1, 1.6],
    ground:   [1, 1, .390625, 1.6, 1, 1.6, .625, 1, 1.6, 1.6, 1, .625, 1.6, 1, 1, 1, 1, 1],
    rock:     [1, .625, 1.6, 1, .625, 1, 1.6, 1, .625, 1.6, 1, 1, 1, 1, 1.6, 1, 1, 1],
    bug:      [1, .625, .625, .625, 1, 1, 1, .625, .625, .625, 1, 1.6, 1, 1.6, 1, 1, 1.6, .625],
    ghost:    [.390625, 1, 1, 1, 1, 1, 1, 1.6, 1, 1, 1, 1, 1, 1.6, 1, 1, .625, 1],
    steel:    [1, 1, 1, 1, 1, 1.6, 1, 1, .625, .625, .625, 1, .625, 1, 1.6, 1, 1, 1.6],
    fire:     [1, 1, 1, 1, 1, .625, 1.6, 1, 1.6, .625, .625, 1.6, 1, 1, 1.6, .625, 1, 1],
    water:    [1, 1, 1, 1, 1.6, 1.6, 1, 1, 1, 1.6, .625, .625, 1, 1, 1, .625, 1, 1],
    grass:    [1, 1, .625, .625, 1.6, 1.6, .625, 1, .625, .625, 1.6, .625, 1, 1, 1, .625, 1, 1],
    electric: [1, 1, 1.6, 1, .390625, 1, 1, 1, 1, 1, 1.6, .625, .625, 1, 1, .625, 1, 1],
    psychic:  [1, 1.6, 1, 1.6, 1, 1, 1, 1, .625, 1, 1, 1, 1, .625, 1, 1, .390625, 1],
    ice:      [1, 1, 1.6, 1, 1.6, 1, 1, 1, .625, .625, .625, 1.6, 1, 1, .625, 1.6, 1, 1],
    dragon:   [1, 1, 1, 1, 1, 1, 1, 1, .625, 1, 1, 1, 1, 1, 1, 1.6, 1, .390625],
    dark:     [1, .625, 1, 1, 1, 1, 1, 1.6, 1, 1, 1, 1, 1, 1.6, 1, 1, .625, .625],
    fairy:    [1, 1.6, 1, .625, 1, 1, 1, 1, .625, .625, 1, 1, 1, 1, 1, 1.6, 1.6, 1],
  };

  const WEATHER = {
    none: { label: 'No weather / Extreme', types: [] },
    clear: { label: 'Sunny / Clear', types: ['grass', 'ground', 'fire'] },
    rainy: { label: 'Rainy', types: ['water', 'electric', 'bug'] },
    partly_cloudy: { label: 'Partly cloudy', types: ['normal', 'rock'] },
    overcast: { label: 'Cloudy', types: ['fairy', 'fighting', 'poison'] },
    windy: { label: 'Windy', types: ['dragon', 'flying', 'psychic'] },
    snow: { label: 'Snow', types: ['ice', 'steel'] },
    fog: { label: 'Fog', types: ['dark', 'ghost'] },
  };

  const FRIENDSHIP = [
    { label: 'None', mult: 1 },
    { label: 'Good friend (3%)', mult: 1.03 },
    { label: 'Great friend (5%)', mult: 1.05 },
    { label: 'Ultra friend (7%)', mult: 1.07 },
    { label: 'Best friend (10%)', mult: 1.10 },
  ];

  // CP multiplier for integer levels 1..55 (index 0 = level 1)
  const CPM = [0.094, 0.16639787, 0.21573247, 0.25572005, 0.29024988, 0.3210876, 0.34921268, 0.3752356,
    0.39956728, 0.4225, 0.44310755, 0.4627984, 0.48168495, 0.49985844, 0.51739395, 0.5343543, 0.5507927,
    0.5667545, 0.5822789, 0.5974, 0.6121573, 0.6265671, 0.64065295, 0.65443563, 0.667934, 0.6811649,
    0.69414365, 0.7068842, 0.7193991, 0.7317, 0.7377695, 0.74378943, 0.74976104, 0.7556855, 0.76156384,
    0.76739717, 0.7731865, 0.77893275, 0.784637, 0.7903, 0.7953, 0.8003, 0.8053, 0.8103, 0.8153, 0.8203,
    0.8253, 0.8303, 0.8353, 0.8403, 0.8453, 0.8503, 0.8553, 0.8603, 0.8653];

  // Raid boss presets: HP, CP multiplier, time limit (s). All editable in the UI.
  const TIERS = {
    t1: { label: 'Tier 1', hp: 600, cpm: 0.5974, time: 180 },
    t3: { label: 'Tier 3', hp: 3600, cpm: 0.73, time: 180 },
    t5: { label: 'Tier 5 (Legendary)', hp: 15000, cpm: 0.79, time: 300 },
    mega: { label: 'Mega', hp: 9000, cpm: 0.73, time: 300 },
    megaleg: { label: 'Mega Legendary / Primal', hp: 22500, cpm: 0.79, time: 300 },
    elite: { label: 'Elite', hp: 20000, cpm: 0.79, time: 300 },
    shadow1: { label: 'Shadow Tier 1', hp: 1800, cpm: 0.5974, time: 180 },
    shadow3: { label: 'Shadow Tier 3', hp: 10800, cpm: 0.73, time: 180 },
    shadow5: { label: 'Shadow Tier 5', hp: 22500, cpm: 0.79, time: 300 },
    custom: { label: 'Custom', hp: 15000, cpm: 0.79, time: 300 },
  };

  const BATTLE = {
    stab: 1.2,
    weatherBoost: 1.2,
    shadowAtk: 1.2,
    shadowDef: 0.8333333,
    maxEnergy: 100,
    energyPerHpLost: 0.5,
    swapMs: 1000,
  };

  function cpmAt(level) {
    const l = Math.floor(level);
    if (level === l) return CPM[l - 1];
    return Math.sqrt((CPM[l - 1] ** 2 + CPM[l] ** 2) / 2);
  }

  function effectiveness(moveType, defTypes) {
    const row = TYPE_CHART[moveType];
    if (!row) return 1;
    return defTypes.reduce((m, t) => m * (row[TYPES.indexOf(t)] ?? 1), 1);
  }

  function cp(atk, def, sta, level, ivA, ivD, ivS) {
    const m = cpmAt(level);
    return Math.max(10, Math.floor((atk + ivA) * Math.sqrt(def + ivD) * Math.sqrt(sta + ivS) * m * m / 10));
  }

  return { TYPES, TYPE_CHART, WEATHER, FRIENDSHIP, TIERS, BATTLE, cpmAt, effectiveness, cp };
})();
