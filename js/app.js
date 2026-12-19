(() => {
  const STORE = 'pgr.state.v1';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
  const fmt = (n, d = 0) => (n == null || isNaN(n) ? '—' : n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (x, d = 0) => fmt(x * 100, d) + '%';
  const num = v => (v === '' || v == null ? NaN : Number(v));
  const sleep = () => new Promise(r => setTimeout(r, 0));

  /* ---------- Language: Pokémon, move and type names in English or Thai (data/thai.js, from the game's own text).
     Everything is stored in English; only what is shown changes. ---------- */
  const TH = window.THAI || null;
  let lang = TH && localStorage.getItem('pgr.lang') === 'th' ? 'th' : 'en';
  const isTh = () => lang === 'th';
  const REGIONAL = { Alolan: 'Alola', Galarian: 'Galarian', Hisuian: 'Hisuian' };
  // Pokémon name as shown: also handles "Shadow X" and Leek Duck's "Alolan X" style boss names
  function pn(name) {
    if (!isTh() || !name) return name;
    if (TH.pokemon[name]) return TH.pokemon[name];
    let m = name.match(/^Shadow (.+)$/);
    if (m) return `${TH.shadow || 'Shadow'} ${pn(m[1])}`;
    if (name === 'Armored Mewtwo' && TH.pokemon['Mewtwo (A)']) return TH.pokemon['Mewtwo (A)'];
    m = name.match(/^Clone (.+)$/);
    if (m) return `${pn(m[1])} (Clone)`;
    m = name.match(/^(Alolan|Galarian|Hisuian|Paldean) (.+)$/);
    if (m) {
      const key = m[1] === 'Paldean' ? Object.keys(TH.pokemon).find(k => k.startsWith(`${m[2]} (Paldea`)) : `${m[2]} (${REGIONAL[m[1]]})`;
      if (key && TH.pokemon[key]) return TH.pokemon[key];
    }
    return name;
  }
  const mvn = name => (isTh() && TH.moves[name]) || name;               // move name as shown
  const tyn = t => (t ? (isTh() && TH.types[t]) || cap(t) : '');         // type name as shown
  const mvLabel = s => String(s).split(' / ').map(mvn).join(' / ');      // "Fast / Charged" labels from the simulator
  const typeBadge = t => (t ? `<span class="type t-${t}">${esc(isTh() ? tyn(t) : t)}</span>` : '');

  /* ---------- state ---------- */
  function defaultState() {
    return {
      moves: [], pokemon: [], team: [],
      boss: { name: '', types: ['', ''], atk: '', def: '', tier: 't5', hp: 15000, cpm: 0.79, time: 300, fastMoves: [], chargedMoves: [] },
      settings: { weather: 'none', friendship: 0, others: 0, relobby: 10, partySize: 0, dodge: false, dodgePct: 50,
        megaOnly: false, megaSelf: false, megaId: '' },
    };
  }
  /* Merge saved data over the defaults; older saves had "players" (total) instead of "others". */
  function mergeState(s) {
    const d = defaultState();
    const settings = { ...d.settings, ...s.settings };
    if (s.settings && s.settings.others == null && s.settings.players != null) settings.others = Math.max(0, num(s.settings.players) - 1);
    delete settings.players; delete settings.iterations;
    return { ...d, ...s, boss: { ...d.boss, ...s.boss }, settings };
  }
  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (s && Array.isArray(s.moves)) return mergeState(s);
    } catch (e) { /* ignore */ }
    return defaultState();
  }
  let S = loadState();
  const save = () => {
    localStorage.setItem(STORE, JSON.stringify(S));
    FileStore.schedule(S);
  };
  const moveById = id => S.moves.find(m => m.id === id);
  const pkById = id => S.pokemon.find(p => p.id === id);
  const moveName = id => mvn((moveById(id) || {}).name || '?');
  function normalizeState(data) {
    if (!data || !Array.isArray(data.moves) || !Array.isArray(data.pokemon)) throw new Error('Not a Raid Simulator data file.');
    return mergeState(data);
  }

  /* ---------- Pokédex lookup (data/pokedex.js) ---------- */
  const DEX = window.POKEDEX;
  const dexByName = new Map(DEX ? DEX.pokemon.map(p => [p.n.toLowerCase(), p]) : []);
  // typing a Thai name finds the Pokémon too (English names win if both match)
  if (DEX && TH) for (const p of DEX.pokemon) { const t = TH.pokemon[p.n]; if (t && !dexByName.has(t.toLowerCase())) dexByName.set(t.toLowerCase(), p); }
  // a move the simulator can use: it has raid numbers (a brand-new move may only have PvP numbers so far)
  const hasRaidData = id => !!(DEX && DEX.moves[id] && DEX.moves[id].power != null);
  // Pokémon not in Pokémon GO yet (data/not-in-game.js, a hand-kept list of Pokédex numbers): shown greyed out
  const NIG = new Set(window.NOT_IN_GAME || []);
  const notOut = sp => !!sp && NIG.has(sp.d);
  const NIG_TEXT = 'not in game yet';
  /* Evolution families (e = [[evolves into, what it needs], ...] in data/pokedex.js) */
  const dexByN = new Map(DEX ? DEX.pokemon.map(p => [p.n, p]) : []);
  const evoParents = new Map(); // name -> names it evolves from
  if (DEX) for (const p of DEX.pokemon) for (const [to] of p.e || []) {
    if (!evoParents.has(to)) evoParents.set(to, []);
    evoParents.get(to).push(p.n);
  }
  // first stage of the family (a Mega belongs to its normal form's family)
  function familyRoot(sp) {
    let cur = sp.mega ? dexByN.get(sp.b) || sp : sp;
    const seen = new Set();
    while (evoParents.has(cur.n) && !seen.has(cur.n)) { seen.add(cur.n); cur = dexByN.get(evoParents.get(cur.n)[0]) || cur; }
    return cur;
  }
  // stages: [[{ sp, need, from }], ...], then the family's Megas as a last group
  function evoFamily(sp) {
    const root = familyRoot(sp), seen = new Set([root.n]);
    const stages = [[{ sp: root }]];
    while (stages.length < 6) {
      const next = [];
      for (const { sp: s } of stages.at(-1)) for (const [to, need] of s.e || []) {
        const t = dexByN.get(to);
        if (t && !seen.has(to)) { seen.add(to); next.push({ sp: t, need, from: s }); }
      }
      if (!next.length) break;
      stages.push(next);
    }
    const megas = DEX.pokemon.filter(p => p.mega && seen.has(p.b)).map(p => ({ sp: p, need: 'Mega Evolution' }));
    return { stages, megas, size: seen.size + megas.length };
  }
  // typing a family's first Pokémon also suggests the rest of its family (and the other way round)
  const nameOption = p => {
    const root = familyRoot(p);
    const extra = [root.n !== p.n ? `${pn(root.n)} family` : '', notOut(p) ? NIG_TEXT : ''].filter(Boolean).join(' · ');
    return `<option value="${esc(pn(p.n))}"${extra ? ` label="${esc(pn(p.n))} (${esc(extra)})"` : ''}>`;
  };
  // name suggestions in the current language
  const fillSpeciesList = () => { if (DEX) $('species-list').innerHTML = DEX.pokemon.map(nameOption).join(''); };
  fillSpeciesList();
  /* Reuse a move from your Moves list with the same name, or add it. */
  function ensureMove(m) {
    let mine = S.moves.find(x => x.kind === m.kind && x.name.toLowerCase() === m.name.toLowerCase());
    if (!mine) {
      mine = { id: uid(), name: m.name, type: m.type, kind: m.kind, power: m.power, energy: m.energy, duration: m.duration, window: m.window };
      S.moves.push(mine);
    }
    return mine.id;
  }
  const ensureDexMove = id => ensureMove(DEX.moves[id]);
  const resolveMoveValue = v => (v && v.startsWith('dex:') ? ensureDexMove(v.slice(4)) : v);

  /* ---------- tabs ---------- */
  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
    if (name === 'sim') { renderFightBar(); renderTeam(); renderTeamNote(); autoPickParty(); }
    if (name === 'boss') renderCounters();
    if (name === 'pvp') { fillCupSelect(); renderPvp(); }
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-goto]');
    if (a) { e.preventDefault(); showTab(a.dataset.goto); }
  });

  /* ---------- static selects ---------- */
  function fillTypeSelects() {
    document.querySelectorAll('.type-select').forEach(sel => {
      const v = sel.value;
      sel.innerHTML = (sel.dataset.optional ? '<option value="">— none —</option>' : '<option value="">— choose —</option>') +
        GO.TYPES.map(t => `<option value="${t}">${esc(tyn(t))}</option>`).join('');
      sel.value = v;
    });
  }
  fillTypeSelects();
  $('boss-tier').innerHTML = Object.entries(GO.TIERS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('set-weather').innerHTML = Object.entries(GO.WEATHER).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('set-friend').innerHTML = GO.FRIENDSHIP.map((f, i) => `<option value="${i}">${f.label}</option>`).join('');

  /* ---------- BOSS ---------- */
  const bossFields = { 'boss-name': 'name', 'boss-atk': 'atk', 'boss-def': 'def', 'boss-hp': 'hp', 'boss-cpm': 'cpm', 'boss-time': 'time' };

  function renderBossForm() {
    const b = S.boss;
    for (const [id, k] of Object.entries(bossFields)) $(id).value = b[k];
    $('boss-type1').value = b.types[0] || '';
    $('boss-type2').value = b.types[1] || '';
    $('boss-tier').value = b.tier;
    const im = $('boss-img');
    im.hidden = !b.image;
    if (b.image) { im.onerror = () => (im.hidden = true); im.src = b.image; }
    renderBossMoves();
    renderBossSummary();
    renderCounters();
  }
  function renderBossSummary() {
    const b = S.boss;
    const atk = num(b.atk), def = num(b.def), hp = num(b.hp), cpm = num(b.cpm);
    if ([atk, def, hp, cpm].some(isNaN)) { $('boss-summary').textContent = 'Fill in base stats to see the boss summary.'; return; }
    const cp = Math.floor((atk + 15) * Math.sqrt(def + 15) * Math.sqrt(hp) / 10);
    $('boss-summary').innerHTML = `Boss CP ≈ <b>${fmt(cp)}</b> · Attack ${fmt((atk + 15) * cpm, 1)} · Defense ${fmt((def + 15) * cpm, 1)} · HP ${fmt(hp)} · ${fmt(num(b.time))}s timer`;
  }
  function moveMeta(m) {
    return m.kind === 'fast'
      ? `${typeBadge(m.type)}<span class="meta">${m.power} pwr · +${m.energy} energy · ${m.duration}s</span>`
      : `${typeBadge(m.type)}<span class="meta">${m.power} pwr · −${m.energy} energy · ${m.duration}s</span>`;
  }
  function renderBossMoves() {
    for (const [kind, box, key] of [['fast', 'boss-fast', 'fastMoves'], ['charged', 'boss-charged', 'chargedMoves']]) {
      const list = S.moves.filter(m => m.kind === kind);
      $(box).innerHTML = list.length
        ? list.map(m => `<label><input type="checkbox" data-key="${key}" value="${m.id}" ${S.boss[key].includes(m.id) ? 'checked' : ''}> ${esc(mvn(m.name))} ${moveMeta(m)}</label>`).join('')
        : `<div class="empty">Pick a boss above and its moves appear here.</div>`;
    }
  }
  for (const [id, k] of Object.entries(bossFields)) {
    $(id).addEventListener('input', e => {
      S.boss[k] = e.target.value;
      if (id === 'boss-name') { S.boss.image = null; $('boss-img').hidden = true; } // picture no longer matches
      save(); renderBossSummary(); renderCounters();
    });
  }
  $('boss-type1').addEventListener('change', e => { S.boss.types[0] = e.target.value; save(); renderCounters(); });
  $('boss-type2').addEventListener('change', e => { S.boss.types[1] = e.target.value; save(); renderCounters(); });
  $('boss-tier').addEventListener('change', e => {
    const t = GO.TIERS[e.target.value];
    S.boss.tier = e.target.value;
    if (e.target.value !== 'custom') Object.assign(S.boss, { hp: t.hp, cpm: t.cpm, time: t.time });
    save(); renderBossForm();
  });
  document.querySelector('#tab-boss').addEventListener('change', e => {
    const cb = e.target;
    if (cb.type !== 'checkbox' || !cb.dataset.key) return;
    const arr = S.boss[cb.dataset.key];
    if (cb.checked) { if (!arr.includes(cb.value)) arr.push(cb.value); } else S.boss[cb.dataset.key] = arr.filter(x => x !== cb.value);
    save(); renderCounters();
  });

  /* ---------- BOSS PICKER (this month's bosses from data/bosses.js) ---------- */
  /* The saved list (data/bosses.js) shows at once; the live list from Leek Duck replaces it when it arrives.
     The last live list is kept in the browser, so it also shows at once next time. */
  let BD = window.BOSS_DATA;
  let liveState = 'loading'; // loading | live | failed
  let liveError = '';
  {
    const c = window.LiveBosses && LiveBosses.cached();
    if (c && (!BD || c.fetchedAt > new Date(String(BD.generated).replace(' ', 'T')).getTime())) BD = c;
  }
  function refreshLiveBosses() {
    if (!window.LiveBosses) return;
    liveState = 'loading'; renderBossPicker();
    LiveBosses.refresh()
      .then(data => { BD = data; liveState = 'live'; })
      .catch(e => { liveState = 'failed'; liveError = e && e.message ? e.message : String(e); })
      .finally(renderBossPicker);
  }
  const TIER_ORDER = ['t5', 'megaleg', 'elite', 'shadow5', 'mega', 't3', 'shadow3', 't1', 'shadow1'];
  const arr = x => (x == null ? [] : Array.isArray(x) ? x : [x]);
  const fmtDay = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  const fmtTime = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  /* Dates come from Leek Duck's event schedule. Overlapping or back-to-back windows are merged,
     so a boss staying for the next rotation shows its real last day. */
  function bossStatus(b) {
    const now = new Date();
    // a raid day can stop the usual raids while it runs
    if (b.paused && new Date(b.paused.start) <= now && new Date(b.paused.end) >= now) {
      return { state: 'paused', label: 'Paused today', title: `No raids during ${b.paused.by}` };
    }
    const wins = arr(b.windows).filter(w => !w.hours).map(w => ({ s: new Date(w.start), e: new Date(w.end), est: !!w.estimated })).sort((x, y) => x.s - y.s);
    const ranges = [];
    for (const w of wins) {
      const last = ranges[ranges.length - 1];
      if (last && w.s - last.e <= 12 * 36e5) { if (w.e > last.e) last.e = w.e; last.est = last.est || w.est; }
      else ranges.push({ ...w });
    }
    const est = r => (r.est ? ' (estimated)' : '');
    const live = ranges.find(r => r.s <= now && r.e >= now);
    if (live) return { state: 'now', label: `Now · until ${fmtDay(live.e)}${est(live)}`, title: `${fmtDay(live.s)} – ${fmtDay(live.e)}${est(live)}` };
    // raid day hours ("Today 14:00 – 17:00"), kept apart because the exact times matter
    const hours = arr(b.windows).filter(w => w.hours).map(w => ({ s: new Date(w.start), e: new Date(w.end) })).filter(w => w.e >= now).sort((x, y) => x.s - y.s);
    if (hours.length) {
      const day = fmtDay(hours[0].s), on = hours[0].s <= now;
      const times = hours.filter(w => fmtDay(w.s) === day).map(w => `${fmtTime(w.s)} – ${fmtTime(w.e)}`).join(', ');
      return { state: on ? 'now' : 'soon', label: `${on ? 'Now ·' : day === fmtDay(now) ? 'Today' : day} ${times}`, title: 'Local time' };
    }
    const next = ranges.find(r => r.s > now);
    if (next) return { state: 'soon', label: `${fmtDay(next.s)} – ${fmtDay(next.e)}${est(next)}`, title: '' };
    if (ranges.length) {
      const end = ranges[ranges.length - 1].e;
      return { state: 'ended', label: `Ended ${fmtDay(end)} — run update-data.cmd`, title: '' };
    }
    if (arr(b.windows).length) return { state: 'ended', label: 'Raid day over', title: '' };
    return { state: 'now', label: 'Now · end date not announced', title: '' };
  }

  function renderBossPicker() {
    if (!BD || !Array.isArray(BD.bosses)) {
      $('boss-picker').innerHTML = liveState === 'loading' ? '<div class="empty">Checking Leek Duck for the current raid list…</div>'
        : '<div class="empty">No boss data found and Leek Duck could not be reached. Double-click <b>update-data.cmd</b> in the app folder, then reload this page.</div>';
      $('boss-data-info').textContent = '';
      return;
    }
    const q = $('boss-search').value.trim().toLowerCase();
    const stateOrder = { now: 0, soon: 1, paused: 2, ended: 3 };
    const items = BD.bosses.map((b, i) => ({ b, i, st: bossStatus(b) }))
      .filter(x => !q || x.b.name.toLowerCase().includes(q) || arr(x.b.types).some(t => t.includes(q)))
      .sort((x, y) => stateOrder[x.st.state] - stateOrder[y.st.state] ||
        TIER_ORDER.indexOf(x.b.tier) - TIER_ORDER.indexOf(y.b.tier) || x.b.name.localeCompare(y.b.name));
    $('boss-picker').innerHTML = items.length ? `<div class="boss-grid">${items.map(({ b, i, st }) => `
        <button class="boss-card ${S.boss.name === b.name ? 'selected' : ''} ${st.state === 'ended' || st.state === 'paused' ? 'ended' : ''}" data-boss="${i}" title="${esc(st.title)}">
          <span class="tier-tag">${esc((GO.TIERS[b.tier] || {}).label || b.tier)}</span>
          ${b.image ? `<img src="${esc(b.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
          <span class="bname">${esc(pn(b.name))}</span>
          <span>${arr(b.types).map(typeBadge).join('')}</span>
          <span class="bmeta">${esc(st.label)}</span>
        </button>`).join('')}</div>` : '<div class="empty">No bosses match.</div>';
    const ageDays = Math.floor((Date.now() - new Date(BD.generated.replace(' ', 'T'))) / 864e5);
    const age = ageDays > 0 ? ` (${ageDays} day${ageDays > 1 ? 's' : ''} ago)` : '';
    const kind = BD.live ? 'last live list' : 'saved copy';
    const status = liveState === 'live' ? `<b>Raid list: live, updated just now.</b>`
      : liveState === 'loading' ? `<b>Checking Leek Duck for the current raid list…</b> Showing the ${kind} from ${esc(BD.generated)}${age} meanwhile.`
        : `<b>Raid list: ${kind} from ${esc(BD.generated)}${age}</b> — couldn't reach Leek Duck (${esc(liveError)}). <a href="#" id="boss-retry">Try again</a>`;
    const missing = BD.missing && BD.missing.length
      ? ` Not in the Pokémon lookup file yet (run <b>update-data.cmd</b>): ${BD.missing.map(esc).join(', ')}.` : '';
    const gone = BD.rotatedOut && BD.rotatedOut.length
      ? ` Left out because their raid dates are over (Leek Duck's raid page still lists them): ${BD.rotatedOut.map(esc).join(', ')}.` : '';
    $('boss-data-info').innerHTML = `${status}${missing}${gone} ${esc(BD.source || '')}
      Official announcements: <a href="https://pokemongo.com/en/news" target="_blank" rel="noopener">pokemongo.com/en/news</a>.`;
  }
  $('boss-data-info').addEventListener('click', e => {
    if (e.target.id === 'boss-retry') { e.preventDefault(); refreshLiveBosses(); }
  });

  function applyBoss(b) {
    const ids = { fast: [], charged: [] };
    for (const m of [...arr(b.fastMoves), ...arr(b.chargedMoves)]) ids[m.kind].push(ensureMove(m));
    const t = GO.TIERS[b.tier] || GO.TIERS.t5;
    const types = arr(b.types);
    S.boss = {
      name: b.name, types: [types[0] || '', types[1] || ''], atk: b.atk, def: b.def,
      tier: GO.TIERS[b.tier] ? b.tier : 'custom', hp: t.hp, cpm: t.cpm, time: t.time,
      fastMoves: ids.fast, chargedMoves: ids.charged, image: b.image || null,
    };
    S.teamManual = false; // a new boss gets a fresh automatic party
    save();
    renderAll();
    autoPickParty();
  }

  /* ---------- RECOMMENDED COUNTERS: a quick estimate for every Pokémon against the picked boss ----------
     For each Pokémon and moveset: damage per second against the boss (fast moves until the charged move is
     affordable, then the charged move, minus the energy left over when it faints) and how long it lasts against the boss's attacks (averaged over the
     boss's possible movesets). Score = (DPS³ × total damage)^¼, the usual community "rating". */
  const CTR_TOP = 9;
  const ctrOpt = Object.assign({ mine: false, mega: true, shadow: true, legend: true, legacy: true, level: 40 },
    (() => { try { return JSON.parse(localStorage.getItem('pgr.counters')) || {}; } catch { return {}; } })());
  function rankCounters() {
    const b = S.boss;
    const bf = b.fastMoves.map(moveById).filter(Boolean), bc = b.chargedMoves.map(moveById).filter(Boolean);
    const bTypes = b.types.filter(Boolean);
    const cpmB = num(b.cpm);
    if (!bf.length || !bc.length || !bTypes.length || isNaN(cpmB) || isNaN(num(b.atk))) return null;
    const bAtk = (num(b.atk) + 15) * cpmB, bDef = (num(b.def) + 15) * cpmB;
    const wTypes = (GO.WEATHER[S.settings.weather] || GO.WEATHER.none).types;
    const mult = (m, aT, dT) => GO.effectiveness(m.type, dT) * (aT.includes(m.type) ? 1.2 : 1) * (wTypes.includes(m.type) ? 1.2 : 1);
    const dmg = (m, atk, def, aT, dT) => Math.floor(0.5 * m.power * (atk / def) * mult(m, aT, dT)) + 1;
    const E = m => Math.max(1, Math.abs(m.energy));
    function rate(a, fasts, chargeds) {
      // boss damage per second to this attacker (a boss attack is followed by about 2 s of waiting)
      let inc = 0;
      for (const f of bf) for (const c of bc) {
        const k = E(c) / E(f);
        inc += (k * dmg(f, bAtk, a.def, bTypes, a.types) + dmg(c, bAtk, a.def, bTypes, a.types)) / (k * (f.duration + 2) + c.duration + 2);
      }
      inc /= bf.length * bc.length;
      const lasts = a.hp / inc;
      let best = null;
      for (const f of fasts) {
        const fd = dmg(f, a.atk, bDef, a.types, bTypes), fdps = fd / f.duration;
        const feps = E(f) / f.duration;
        for (const c of chargeds) {
          // Charged moves used in one life: energy from fast moves and from damage taken, minus what is wasted by
          // fainting with energy left (half a move on average; a whole one for 100-energy moves, which also need a
          // full bar and lose the overflow). Checked against the battle simulator: same best move in 93% of cases.
          const waste = E(c) >= 100 ? E(c) : E(c) / 2;
          const n = Math.min(lasts / c.duration, Math.max(0, (lasts * (feps + 0.5 * inc) - waste) / (E(c) + feps * c.duration)));
          const dps = Math.max(fdps, (n * dmg(c, a.atk, bDef, a.types, bTypes) + (lasts - n * c.duration) * fdps) / lasts);
          const score = Math.pow(dps * dps * dps * dps * lasts, 0.25);
          if (!best || score > best.score) best = { score, dps, lasts, f, c };
        }
      }
      return best;
    }
    const out = [];
    if (ctrOpt.mine) {
      for (const p of S.pokemon) {
        const sp = dexByName.get(p.name.toLowerCase());
        if ((p.mega && !ctrOpt.mega) || (p.shadow && !ctrOpt.shadow) || (sp && sp.l && !ctrOpt.legend)) continue;
        const cpm = GO.cpmAt(p.level), sh = p.shadow ? GO.BATTLE.shadowAtk : 1, shd = p.shadow ? GO.BATTLE.shadowDef : 1;
        const a = { types: p.types.filter(Boolean), atk: (p.atk + p.ivA) * cpm * sh, def: (p.def + p.ivD) * cpm * shd, hp: Math.max(10, Math.floor((p.sta + p.ivS) * cpm)) };
        const fasts = [moveById(p.fast)].filter(m => m && m.power != null), chargeds = (p.charged || []).map(moveById).filter(m => m && m.power != null);
        if (!fasts.length || !chargeds.length) continue;
        const r = rate(a, fasts, chargeds);
        if (r) out.push({ ...r, name: (p.shadow ? 'Shadow ' : '') + p.name, look: p.name, sp, types: a.types, sub: `Lv ${p.level} · ${p.ivA}/${p.ivD}/${p.ivS}`, fx: false, cx: false });
      }
      return out.sort((x, y) => y.score - x.score).slice(0, CTR_TOP);
    }
    const cpm = GO.cpmAt(ctrOpt.level), seen = new Map();
    for (const sp of DEX.pokemon) {
      if (/Eternamax/.test(sp.n) || (sp.mega && !ctrOpt.mega) || (sp.l && !ctrOpt.legend) || notOut(sp)) continue; // Eternamax and not-yet-released Pokémon can't be owned
      const x = new Set(sp.x || []);
      const ok = id => hasRaidData(id) && (ctrOpt.legacy || (!x.has(id) && id !== 'RETURN'));
      const variants = [{ name: sp.n, sh: false }];
      if (ctrOpt.shadow && sp.sh && !sp.mega) variants.push({ name: 'Shadow ' + sp.n, sh: true });
      for (const v of variants) {
        const fasts = sp.f.filter(ok).map(id => ({ id, ...DEX.moves[id] }));
        const chargeds = sp.c.filter(ok).filter(id => !(v.sh && id === 'RETURN')).map(id => ({ id, ...DEX.moves[id] }));
        if (!fasts.length || !chargeds.length) continue;
        const a = { types: sp.t, atk: sp.a * cpm * (v.sh ? GO.BATTLE.shadowAtk : 1), def: sp.df * cpm * (v.sh ? GO.BATTLE.shadowDef : 1), hp: Math.max(10, Math.floor(sp.s * cpm)) };
        const r = rate(a, fasts, chargeds);
        if (!r) continue;
        const prev = seen.get(v.name);
        if (prev && prev.score >= r.score) continue;
        seen.set(v.name, { ...r, name: v.name, look: sp.n, sp, types: sp.t, fx: x.has(r.f.id), cx: x.has(r.c.id) || r.c.id === 'RETURN' });
      }
    }
    return [...seen.values()].sort((x, y) => y.score - x.score).slice(0, CTR_TOP);
  }
  /* Pokémon picture from Leek Duck (linked, not copied): the form's own picture, else the normal form's, else none */
  const LD_ICONS = 'https://cdn.leekduck.com/assets/img/pokemon_icons/';
  function monPic(sp, cls = 'ctr-pic') {
    if (!sp) return `<span class="${cls}"></span>`;
    const base = `${LD_ICONS}pm${sp.d}.icon.png`;
    const fm = sp.n.match(/\(([^)]+)\)$/), xy = sp.n.match(/ ([XY])$/);
    const form = /^Primal /.test(sp.n) ? 'PRIMAL' : sp.mega ? 'MEGA' + (xy ? '_' + xy[1] : '')
      : fm ? fm[1].toUpperCase().replace(/[^A-Z0-9]+/g, '_') : null;
    const src = form ? `${LD_ICONS}pm${sp.d}.f${form}.icon.png` : base;
    return `<span class="${cls}"><img src="${src}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fb="${form ? base : ''}"
      onerror="if(this.dataset.fb){this.src=this.dataset.fb;this.dataset.fb=''}else{this.remove()}"></span>`;
  }
  function renderCounters() {
    document.querySelectorAll('#ctr-opts [data-ctr]').forEach(el => {
      const k = el.dataset.ctr;
      if (el.type === 'checkbox') el.checked = !!ctrOpt[k]; else el.value = String(ctrOpt[k]);
    });
    document.querySelectorAll('#ctr-opts .ctr-all').forEach(l => (l.hidden = ctrOpt.mine && !l.classList.contains('ctr-mine')));
    const list = rankCounters();
    const w = GO.WEATHER[S.settings.weather] || GO.WEATHER.none;
    if (!list) { $('ctr-out').innerHTML = '<div class="empty">Pick a boss above to see the best Pokémon to fight it.</div>'; $('ctr-note').textContent = ''; return; }
    if (!list.length) {
      $('ctr-out').innerHTML = `<div class="empty">${ctrOpt.mine && !S.pokemon.length ? 'No Pokémon in My Pokémon (with moves) to rank yet.' : 'Nothing to show with these switches.'}</div>`;
    } else {
      const top = list[0].score;
      $('ctr-out').innerHTML = `<div class="ctr-grid">${list.map((r, i) => `<button type="button" class="ctr-card" data-look="${esc(r.look)}" title="Open ${esc(r.look)} in the Moves tab">
        ${monPic(r.sp)}<span class="ctr-rank">${i + 1}</span>
        <span class="ctr-name">${esc(pn(r.name))} ${r.types.map(typeIcon).join('')}</span>
        <span class="ctr-moves"><span class="tc-${r.f.type}">${esc(mvn(r.f.name))}${r.fx ? '*' : ''}</span> / <span class="tc-${r.c.type}">${esc(mvn(r.c.name))}${r.cx ? '*' : ''}</span></span>
        <span class="ctr-bar"><span style="width:${Math.max(4, Math.round(r.score / top * 100))}%"></span></span>
        <span class="ctr-sub">${r.sub ? r.sub + ' · ' : ''}${Math.round(r.score / top * 100)}% · ${fmt(r.dps, 1)} DPS · lasts ~${Math.round(r.lasts)}s</span>
      </button>`).join('')}</div>`;
    }
    $('ctr-note').innerHTML = (ctrOpt.mine
      ? 'Your own Pokémon with their saved level, IVs and moves.'
      : `Every Pokémon at level ${ctrOpt.level} with IVs 0/0/0 (yours with better IVs do better), each with its best moveset. * = legacy / Elite TM move.`)
      + ` Weather: ${esc(w.label)} (change it on the Simulate tab). A quick estimate against the boss's possible moves — the Simulate tab runs full battles with your own Pokémon.`;
  }
  $('ctr-opts').addEventListener('change', e => {
    const k = e.target.dataset.ctr;
    if (!k) return;
    ctrOpt[k] = e.target.type === 'checkbox' ? e.target.checked : num(e.target.value);
    localStorage.setItem('pgr.counters', JSON.stringify(ctrOpt));
    renderCounters();
  });
  $('ctr-out').addEventListener('click', e => {
    const c = e.target.closest('.ctr-card');
    if (!c) return;
    $('mvl-name').value = pn(c.dataset.look);
    showTab('moves');
    renderMoveLookup();
    window.scrollTo(0, 0);
  });

  $('boss-picker').addEventListener('click', e => {
    const card = e.target.closest('[data-boss]');
    if (!card) return;
    applyBoss(BD.bosses[+card.dataset.boss]);
    // on phones the counters are below the long boss list: bring them into view
    if (matchMedia('(max-width: 600px)').matches) $('counters-card').scrollIntoView({ behavior: 'smooth' });
  });
  $('boss-search').addEventListener('input', renderBossPicker);

  /* ---------- MOVE LOOKUP: a Pokémon's moves with raid and PvP numbers ---------- */
  /* Small type icon, linked from Leek Duck (nothing copied); offline it becomes a 3-letter label */
  const typeIcon = t => (t ? `<span class="ticon" data-abbr="${t.slice(0, 3).toUpperCase()}" title="${cap(t)}"><img src="https://leekduck.com/assets/img/types/${t}.png" alt="${cap(t)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.parentNode.classList.add('fallback','tc-${t}');this.remove()"></span>` : '');
  /* How much damage the Pokémon takes from each attacking type (Pokémon GO multipliers); ×1 is left out */
  function typeMatchups(sp) {
    const groups = [[2.56, 'Weak to', '×2.56 (double weakness)'], [1.6, 'Weak to', '×1.6'],
      [0.625, 'Resists', '×0.625'], [0.390625, 'Resists', '×0.39 (double)'], [0.244140625, 'Resists', '×0.244 (triple)']];
    const rows = groups.map(([v, kind, label]) => {
      const types = GO.TYPES.filter(t => Math.abs(GO.effectiveness(t, sp.t) - v) < 1e-6);
      return types.length ? `<tr><td class="mu-kind ${kind === 'Weak to' ? 'bad' : 'good'}">${kind} <b>${label}</b></td>
        <td>${types.map(t => `<span class="mu-type">${typeIcon(t)}<span class="tc-${t}">${esc(tyn(t))}</span></span>`).join('')}</td></tr>` : '';
    }).join('');
    return `<h3>Type matchups <span class="count">damage ${esc(pn(sp.n))} takes from each attack type</span></h3>
      <div class="table-scroll"><table class="matchups"><tbody>${rows}</tbody></table></div>
      <p class="hint move-key">Types not listed do normal damage (×1).</p>`;
  }
  function pvpEffect(b) {
    if (!b) return '';
    const names = ['Self Atk', 'Self Def', 'Opp Atk', 'Opp Def'];
    const parts = names.map((n, i) => (b[i] ? `${n} ${b[i] > 0 ? '+' : '−'}${Math.abs(b[i])}` : '')).filter(Boolean);
    if (!parts.length) return '';
    return parts.join(', ') + (b[4] < 1 ? ` (${Math.round(b[4] * 1000) / 10}%)` : '');
  }
  // Raid or PvP numbers; the choice is remembered in this browser
  let moveMode = localStorage.getItem('pgr.moveMode') === 'pvp' ? 'pvp' : 'raid';
  function renderMoveLookup() {
    document.querySelectorAll('#mvl-mode button').forEach(b => b.classList.toggle('active', b.dataset.mode === moveMode));
    const q = $('mvl-name').value.trim();
    const sp = dexByName.get(q.toLowerCase());
    if (!sp) {
      const mids = moveByName.get(q.toLowerCase());
      if (mids) return renderMoveLearners(mids);
      $('mvl-out').innerHTML = q ? '<div class="empty">No Pokémon or move with that name — pick one from the suggestions.</div>' : '';
      return;
    }
    const pvp = moveMode === 'pvp';
    const elite = new Set(sp.x || []);
    const f1 = n => fmt(n, 1), f2 = n => fmt(n, 2);
    const table = (ids, kind) => {
      const list = ids.map(id => ({ id, m: DEX.moves[id] })).filter(r => r.m && (!pvp || r.m.pvp)).map(r => {
        const stab = sp.t.includes(r.m.type) ? 1.2 : 1, m = r.m, p = m.pvp;
        const score = !pvp ? (m.power != null && m.duration ? m.power * stab / m.duration : -1)
          : kind === 'fast' ? p.power * stab / p.turns : (p.energy ? p.power * stab / p.energy : 0);
        return { ...r, stab, score };
      }).sort((a, b) => b.score - a.score);
      const head = !pvp
        ? (kind === 'fast' ? ['Power', 'Energy', 'Time', 'DPS', 'EPS'] : ['Power', 'Energy', 'Time', 'DPS'])
        : (kind === 'fast' ? ['Power', 'Energy', 'Turns', 'DPT', 'EPT'] : ['Power', 'Energy', 'DPE', 'Effect']);
      const body = list.map(({ id, m, score }) => {
        const mark = elite.has(id) ? '*' : id === 'RETURN' ? '**' : '';
        const p = m.pvp;
        const cells = !pvp
          ? (m.power == null ? Array(kind === 'fast' ? 5 : 4).fill('—') // too new: no raid numbers yet
            : [m.power, m.energy, `${m.duration}s`, f1(score), ...(kind === 'fast' ? [f1(m.energy / m.duration)] : [])])
          : kind === 'fast' ? [p.power, p.energy, `${p.turns} (${p.turns / 2}s)`, f2(score), f2(p.energy / p.turns)]
            : [p.power, p.energy, f2(score)];
        return `<tr><td class="mname tc-${m.type}" title="${esc(tyn(m.type))}">${esc(mvn(m.name))}${mark} ${typeIcon(m.type)}</td>
          ${cells.map(c => `<td class="num">${c}</td>`).join('')}
          ${pvp && kind === 'charged' ? `<td class="effect">${esc(pvpEffect(p.b))}</td>` : ''}</tr>`;
      }).join('');
      return `<div class="table-scroll"><table class="move-table"><thead><tr><th>${kind === 'fast' ? 'Fast' : 'Charged'}</th>
        ${head.map(h => `<th class="${h === 'Effect' ? '' : 'num'}">${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
    };
    $('mvl-out').innerHTML = `<div class="mvl-head${notOut(sp) ? ' nig' : ''}">${monPic(sp, 'mvl-pic')}<h3>${esc(pn(sp.n))} ${sp.t.map(t => typeIcon(t) + typeBadge(t)).join(' ')}${notOut(sp) ? ` <span class="nig-tag">${NIG_TEXT}</span>` : ''}</h3></div>
      ${evoHtml(sp)}
      ${table(sp.f, 'fast')}${table(sp.c, 'charged')}
      <ul class="hint move-key">${[
        '* Legacy / Elite TM move',
        '** Purified only (Return)',
        '+ after a name = stronger Mega-only version of the move (not the same as the normal move)',
        'Move names are colored by type.',
        ...(pvp ? ['DPT = damage per turn', 'EPT = energy per turn', 'DPE = damage per energy (a turn is 0.5 s)',
          'Effect = attack/defense change after the move']
          : ['DPS = damage per second', 'EPS = energy per second', '— = move too new: no raid numbers yet']),
        "Damage numbers include STAB (×1.2 when the move matches the Pokémon's type)."].map(s => `<li>${esc(s)}</li>`).join('')}</ul>
      ${typeMatchups(sp)}`;
  }
  // The Pokémon's evolution family as picture chips (click one to open it); what each evolution needs in small text
  function evoHtml(sp) {
    const fam = evoFamily(sp);
    if (fam.size < 2) return '';
    const chip = ({ sp: s, need, from }, showFrom) => `<button type="button" class="mon-chip evo-chip${s.n === sp.n ? ' current' : ''}${notOut(s) ? ' nig' : ''}"
      data-mon="${esc(s.n)}" title="${esc(notOut(s) ? NIG_TEXT : 'Show its moves')}">${monPic(s, 'chip-pic')}<span class="evo-txt"><span>${esc(pn(s.n))}</span>${
      need || showFrom ? `<small>${esc([showFrom && from ? `from ${pn(from.n)}` : '', need].filter(Boolean).join(' · '))}</small>` : ''}</span></button>`;
    const groups = fam.stages.map((st, i) => {
      // "from X" only where the stage before has more than one Pokémon (e.g. Silcoon / Cascoon)
      const showFrom = i > 0 && fam.stages[i - 1].length > 1;
      return `<div class="evo-stage">${st.map(x => chip(x, showFrom)).join('')}</div>`;
    });
    if (fam.megas.length) groups.push(`<div class="evo-stage">${fam.megas.map(x => chip(x, false)).join('')}</div>`);
    return `<div class="evo"><div class="evo-title">Evolution family</div><div class="evo-row">${groups.join('<span class="evo-arrow">→</span>')}</div></div>`;
  }
  // Move names for the search box (a Pokémon name wins if both match)
  const moveByName = new Map();
  if (DEX) {
    for (const [id, m] of Object.entries(DEX.moves)) {
      const k = m.name.toLowerCase();
      if (!moveByName.has(k)) moveByName.set(k, []);
      moveByName.get(k).push(id);
      // a Thai move name finds the move too
      const t = TH && TH.moves[m.name] && TH.moves[m.name].toLowerCase();
      if (t && t !== k) { if (!moveByName.has(t)) moveByName.set(t, []); if (!moveByName.get(t).includes(id)) moveByName.get(t).push(id); }
    }
  }
  // search suggestions in the current language
  function fillMoveLookupList() {
    if (!DEX) return;
    const moveNames = [...new Set(Object.values(DEX.moves).map(m => mvn(m.name)))].filter(n => !dexByName.has(n.toLowerCase())).sort();
    $('mvl-list').innerHTML = DEX.pokemon.map(nameOption).join('') + moveNames.map(n => `<option value="${esc(n)}">`).join('');
  }
  fillMoveLookupList();
  // A move: its numbers, then every Pokémon that can learn it (strongest attackers first)
  function renderMoveLearners(ids) {
    const pvp = moveMode === 'pvp';
    const f1 = n => fmt(n, 1), f2 = n => fmt(n, 2);
    const m = DEX.moves[ids[0]], fast = m.kind === 'fast', p = m.pvp;
    const head = !pvp ? (fast ? ['Power', 'Energy', 'Time', 'DPS', 'EPS'] : ['Power', 'Energy', 'Time', 'DPS'])
      : (fast ? ['Power', 'Energy', 'Turns', 'DPT', 'EPT'] : ['Power', 'Energy', 'DPE', 'Effect']);
    let cells;
    if (!pvp) cells = m.power == null ? Array(head.length).fill('—')
      : [m.power, m.energy, `${m.duration}s`, f1(m.power / m.duration), ...(fast ? [f1(m.energy / m.duration)] : [])];
    else if (!p) cells = Array(head.length).fill('—');
    else cells = fast ? [p.power, p.energy, `${p.turns} (${p.turns / 2}s)`, f2(p.power / p.turns), f2(p.energy / p.turns)]
      : [p.power, p.energy, f2(p.energy ? p.power / p.energy : 0), pvpEffect(p.b)];
    const table = `<div class="table-scroll"><table class="move-table"><thead><tr><th>${fast ? 'Fast' : 'Charged'}</th>
      ${head.map(h => `<th class="${h === 'Effect' ? '' : 'num'}">${h}</th>`).join('')}</tr></thead>
      <tbody><tr><td class="mname tc-${m.type}">${esc(mvn(m.name))} ${typeIcon(m.type)}</td>
      ${cells.map((c, i) => `<td class="${head[i] === 'Effect' ? 'effect' : 'num'}">${esc(String(c))}</td>`).join('')}</tr></tbody></table></div>`;
    const idSet = new Set(ids);
    // released Pokémon first (strongest first), then the ones not in the game yet
    const learners = DEX.pokemon.filter(s => [...s.f, ...s.c].some(id => idSet.has(id))).sort((a, b) => notOut(a) - notOut(b) || b.a - a.a);
    const legacy = s => (s.x || []).some(id => idSet.has(id));
    const chip = s => `<button type="button" class="mon-chip${s.t.includes(m.type) ? ` stab tc-${m.type}` : ''}${notOut(s) ? ' nig' : ''}" data-mon="${esc(s.n)}">${monPic(s, 'chip-pic')}<span
        title="${esc(s.t.map(tyn).join(' / '))} · Attack ${s.a}${notOut(s) ? ` · ${NIG_TEXT}` : ''}">${esc(pn(s.n))}${legacy(s) ? '*' : ''}</span></button>`;
    const group = (title, list) => list.length ? `<h3>${title} <span class="sub">(${list.length})</span></h3><div class="mon-chips">${list.map(chip).join('')}</div>` : '';
    const normal = learners.filter(s => !legacy(s)), old = learners.filter(legacy);
    $('mvl-out').innerHTML = `<h3>${esc(mvn(m.name))} ${typeIcon(m.type)}${typeBadge(m.type)} <span class="sub">${fast ? 'Fast' : 'Charged'} move</span></h3>
      ${table}
      ${learners.length ? group('Pokémon that learn it', normal) + group('Legacy / Elite TM only', old) : '<div class="empty">No Pokémon learns this move right now.</div>'}
      <ul class="hint move-key">${[
        'Strongest attackers first (highest base Attack). Click a Pokémon to see all its moves.',
        `Colored and outlined = same type as the move (STAB, ×1.2 damage).`,
        '* Legacy / Elite TM only for that Pokémon',
        `Greyed out = ${NIG_TEXT} (listed last).`,
        ...(pvp ? ['DPT = damage per turn', 'EPT = energy per turn', 'DPE = damage per energy (a turn is 0.5 s)']
          : ['DPS = damage per second', 'EPS = energy per second']),
        'Numbers here are without STAB.'].map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
  }
  $('mvl-out').addEventListener('click', e => {
    const b = e.target.closest('.mon-chip');
    if (!b) return;
    $('mvl-name').value = pn(b.dataset.mon);
    renderMoveLookup();
    $('mvl-name').scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  $('mvl-mode').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    moveMode = b.dataset.mode;
    localStorage.setItem('pgr.moveMode', moveMode);
    renderMoveLookup();
  });
  renderMoveLookup();
  $('mvl-name').addEventListener('input', renderMoveLookup);
  $('mvl-name').addEventListener('change', renderMoveLookup);

  /* ---------- MOVES ---------- */
  let editingMove = null;
  function syncEnergyLabel() { $('mv-energy-label').textContent = $('mv-kind').value === 'fast' ? 'Energy gained' : 'Energy cost'; }
  $('mv-kind').addEventListener('change', syncEnergyLabel);

  function clearMoveForm() {
    editingMove = null;
    ['mv-name', 'mv-power', 'mv-energy', 'mv-duration', 'mv-window'].forEach(id => ($(id).value = ''));
    $('mv-type').value = '';
    $('mv-form-title').textContent = 'Add Move';
    $('mv-save').textContent = 'Add Move';
    $('mv-cancel').hidden = true;
    syncEnergyLabel();
  }
  function editMove(id) {
    const m = moveById(id);
    if (!m) return;
    editingMove = id;
    $('mv-name').value = m.name; $('mv-type').value = m.type; $('mv-kind').value = m.kind;
    $('mv-power').value = m.power; $('mv-energy').value = m.energy; $('mv-duration').value = m.duration;
    $('mv-window').value = m.window ?? '';
    $('mv-form-title').textContent = `Edit ${m.name}`;
    $('mv-save').textContent = 'Save changes';
    $('mv-cancel').hidden = false;
    syncEnergyLabel();
    $('mv-name').focus();
  }
  $('mv-cancel').addEventListener('click', clearMoveForm);
  $('mv-save').addEventListener('click', () => {
    const m = {
      name: $('mv-name').value.trim(), type: $('mv-type').value, kind: $('mv-kind').value,
      power: num($('mv-power').value), energy: num($('mv-energy').value), duration: num($('mv-duration').value),
      window: $('mv-window').value === '' ? null : num($('mv-window').value),
    };
    const errs = [];
    if (!m.name) errs.push('name');
    if (!m.type) errs.push('type');
    if (isNaN(m.power) || m.power < 0) errs.push('power');
    if (isNaN(m.energy) || m.energy < 0 || (m.kind === 'charged' && m.energy <= 0)) errs.push('energy');
    if (isNaN(m.duration) || m.duration <= 0) errs.push('duration');
    if (m.window != null && (isNaN(m.window) || m.window < 0 || m.window > m.duration)) errs.push('damage delay (must be ≤ duration)');
    if (errs.length) { alert('Please check: ' + errs.join(', ')); return; }
    if (editingMove) Object.assign(moveById(editingMove), m);
    else S.moves.push({ id: uid(), ...m });
    save(); clearMoveForm(); renderAll();
  });

  function usedBy(id) {
    const names = S.pokemon.filter(p => p.fast === id || (p.charged || []).includes(id)).map(pkLabel);
    if (S.boss.fastMoves.includes(id) || S.boss.chargedMoves.includes(id)) names.unshift(`Boss (${S.boss.name || '?'})`);
    return [...new Set(names)];
  }
  const usageCount = id => usedBy(id).length;
  function renderMoves() {
    $('mv-count').textContent = `(${S.moves.length})`;
    if (!S.moves.length) { $('mv-list').innerHTML = '<div class="empty">No moves yet. Add the moves your Pokémon and the boss use.</div>'; return; }
    const sorted = [...S.moves].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'fast' ? -1 : 1));
    $('mv-list').innerHTML = `<table><thead><tr>
      <th>Name</th><th>Type</th><th>Kind</th><th class="num">Power</th><th class="num">Energy</th>
      <th class="num">Duration</th><th class="num">Delay</th><th class="num">Power/s</th><th>Used by</th><th></th></tr></thead><tbody>
      ${sorted.map(m => `<tr>
        <td>${esc(mvn(m.name))}</td><td>${typeBadge(m.type)}</td><td>${m.kind === 'fast' ? 'Fast' : 'Charged'}</td>
        <td class="num">${m.power}</td><td class="num">${m.kind === 'fast' ? '+' : '−'}${m.energy}</td>
        <td class="num">${m.duration}s</td><td class="num">${m.window != null ? m.window + 's' : 'auto'}</td>
        <td class="num">${fmt(m.power / m.duration, 1)}</td><td class="usedby">${esc(usedBy(m.id).join(', ')) || '<span class="muted">not used</span>'}</td>
        <td class="actions"><button class="small" data-act="edit-mv" data-id="${m.id}">Edit</button>
          <button class="small danger" data-act="del-mv" data-id="${m.id}">Delete</button></td></tr>`).join('')}
      </tbody></table>`;
  }
  $('mv-list').addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'edit-mv') editMove(b.dataset.id);
    if (b.dataset.act === 'del-mv') {
      const m = moveById(b.dataset.id), n = usageCount(m.id);
      if (!confirm(`Delete ${m.name}?` + (n ? ` It is used ${n} time(s) and will be removed from those Pokémon/boss.` : ''))) return;
      S.moves = S.moves.filter(x => x.id !== m.id);
      S.pokemon.forEach(p => { if (p.fast === m.id) p.fast = ''; p.charged = (p.charged || []).filter(c => c !== m.id); });
      S.boss.fastMoves = S.boss.fastMoves.filter(x => x !== m.id);
      S.boss.chargedMoves = S.boss.chargedMoves.filter(x => x !== m.id);
      save(); renderAll();
    }
  });

  /* ---------- MY POKEMON ---------- */
  let editingPk = null;
  /* Move dropdowns: only the moves the Pokémon can learn (moves not yet in your list get a "dex:" value and
     are added when you save). A name the Pokédex file doesn't know offers every move in your list instead. */
  function fillMoveSelects() {
    const sp = pkFormEntry(); // the chosen Mega when "Mega" is ticked, so its own "+" move is offered
    for (const [id, kind, empty] of [['pk-fast', 'fast', '— choose —'], ['pk-charged1', 'charged', '— choose —'], ['pk-charged2', 'charged', '— none —']]) {
      const v = $(id).value;
      const own = S.moves.filter(m => m.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
      let html = `<option value="">${empty}</option>`;
      if (sp) {
        const pids = (kind === 'fast' ? sp.f : sp.c).filter(hasRaidData); // moves too new for raid numbers can't be simulated
        const pool = pids.map(mid => DEX.moves[mid]);
        html += `<optgroup label="${esc(pn(sp.n))} can learn">` + pool.map(m => {
          const mine = own.find(x => x.name.toLowerCase() === m.name.toLowerCase());
          const mid = pids[pool.indexOf(m)];
          return `<option value="${mine ? mine.id : 'dex:' + mid}">${esc(mvn(m.name))} (${esc(tyn(m.type))})</option>`;
        }).join('') + '</optgroup>';
      } else if ($('pk-name').value.trim()) {
        html += own.map(m => `<option value="${m.id}">${esc(mvn(m.name))} (${esc(tyn(m.type))})</option>`).join('');
      }
      $(id).innerHTML = html;
      setMove(id, v);
    }
  }
  // a move this Pokémon can't learn leaves the menu on "choose"
  function setMove(id, v) { $(id).value = v || ''; if ($(id).selectedIndex < 0) $(id).value = ''; }
  // Picking a known Pokémon name fills in its types and base stats
  $('pk-name').addEventListener('input', () => {
    const sp = dexByName.get($('pk-name').value.trim().toLowerCase());
    const megas = sp ? megasFor(sp) : [];
    $('pk-mega-wrap').hidden = !(megas.length || (sp && sp.mega));
    $('pk-mega').checked = !!(sp && sp.mega) || (megas.length > 0 && $('pk-mega').checked);
    $('pk-mega').disabled = !!(sp && sp.mega);
    $('pk-mega-form').innerHTML = megas.map(m => `<option value="${esc(m.n)}">${esc(m.n)}</option>`).join('');
    applyPkSpecies();
    fillMoveSelects();
  });
  // Mega forms of a base Pokémon (e.g. Charizard → Mega Charizard X / Y)
  function megasFor(sp) {
    return sp.mega ? [] : DEX.pokemon.filter(m => m.mega && m.d === sp.d && m.b === sp.n);
  }
  // The Pokédex entry the form stands for: the chosen Mega form when "Mega" is ticked
  function pkFormEntry() {
    const sp = dexByName.get($('pk-name').value.trim().toLowerCase());
    if (!sp) return null;
    const megas = megasFor(sp);
    if ($('pk-mega').checked && megas.length) return megas.find(m => m.n === $('pk-mega-form').value) || megas[0];
    return sp;
  }
  function applyPkSpecies() {
    const megas = (() => { const sp = dexByName.get($('pk-name').value.trim().toLowerCase()); return sp ? megasFor(sp) : []; })();
    $('pk-mega-form-wrap').hidden = !($('pk-mega').checked && megas.length > 1);
    const e = pkFormEntry();
    if (!e) return;
    $('pk-type1').value = e.t[0] || ''; $('pk-type2').value = e.t[1] || '';
    $('pk-atk').value = e.a; $('pk-def').value = e.df; $('pk-sta').value = e.s;
    if ($('pk-mega').checked) $('pk-shadow').checked = false;
  }
  $('pk-mega').addEventListener('input', () => { applyPkSpecies(); fillMoveSelects(); });
  $('pk-mega-form').addEventListener('input', () => { applyPkSpecies(); fillMoveSelects(); });
  function readPkForm() {
    const e = pkFormEntry();
    const mega = $('pk-mega').checked && !!e && !!e.mega;
    return {
      name: mega ? e.n : ((dexByName.get($('pk-name').value.trim().toLowerCase()) || {}).n || $('pk-name').value.trim()), types: [$('pk-type1').value, $('pk-type2').value],
      atk: num($('pk-atk').value), def: num($('pk-def').value), sta: num($('pk-sta').value),
      level: num($('pk-level').value), ivA: num($('pk-iva').value), ivD: num($('pk-ivd').value), ivS: num($('pk-ivs').value),
      fast: $('pk-fast').value, charged: [$('pk-charged1').value, $('pk-charged2').value].filter(Boolean),
      shadow: !mega && $('pk-shadow').checked, mega,
    };
  }
  function pkValid(p) {
    const errs = [];
    if (!p.name) errs.push('name');
    if (!p.types[0]) errs.push('type 1');
    for (const k of ['atk', 'def', 'sta']) if (isNaN(p[k]) || p[k] <= 0) errs.push('base ' + k);
    if (isNaN(p.level) || p.level < 1 || p.level > 55 || (p.level * 2) % 1) errs.push('level (1–55, steps of 0.5)');
    for (const k of ['ivA', 'ivD', 'ivS']) if (isNaN(p[k]) || p[k] < 0 || p[k] > 15 || p[k] % 1) errs.push(k.replace('iv', '') + ' IV');
    if (!p.fast) errs.push('fast move');
    if (!p.charged.length) errs.push('charged move');
    return errs;
  }
  function pkCP(p) { return GO.cp(p.atk, p.def, p.sta, p.level, p.ivA, p.ivD, p.ivS); }
  function updatePkPreview() {
    const p = readPkForm();
    const ok = ['atk', 'def', 'sta', 'level', 'ivA', 'ivD', 'ivS'].every(k => !isNaN(p[k])) && p.level >= 1 && p.level <= 55;
    if (!ok) { $('pk-preview').textContent = ''; return; }
    const st = Sim.attackerStats(p);
    $('pk-preview').innerHTML = `CP <b>${fmt(pkCP(p))}</b> · HP ${st.hp} · Attack ${fmt(st.atk, 1)} · Defense ${fmt(st.def, 1)}`;
  }
  document.querySelectorAll('#tab-pokemon input, #tab-pokemon select').forEach(el => el.addEventListener('input', updatePkPreview));

  function clearPkForm() {
    editingPk = null;
    ['pk-name', 'pk-atk', 'pk-def', 'pk-sta'].forEach(id => ($(id).value = ''));
    $('pk-level').value = 40; $('pk-iva').value = 15; $('pk-ivd').value = 15; $('pk-ivs').value = 15;
    ['pk-type1', 'pk-type2', 'pk-fast', 'pk-charged1', 'pk-charged2'].forEach(id => ($(id).value = ''));
    $('pk-shadow').checked = false;
    $('pk-mega').checked = false; $('pk-mega').disabled = false;
    $('pk-mega-wrap').hidden = true; $('pk-mega-form-wrap').hidden = true;
    $('pk-form-title').textContent = 'Add Pokémon';
    $('pk-save').textContent = 'Add Pokémon';
    $('pk-cancel').hidden = true;
    updatePkPreview();
  }
  function editPk(id, asCopy) {
    const p = pkById(id);
    if (!p) return;
    editingPk = asCopy ? null : id;
    $('pk-name').value = pn(p.name); $('pk-type1').value = p.types[0] || ''; $('pk-type2').value = p.types[1] || '';
    $('pk-atk').value = p.atk; $('pk-def').value = p.def; $('pk-sta').value = p.sta;
    $('pk-level').value = p.level; $('pk-iva').value = p.ivA; $('pk-ivd').value = p.ivD; $('pk-ivs').value = p.ivS;
    fillMoveSelects();
    setMove('pk-fast', p.fast); setMove('pk-charged1', p.charged[0]); setMove('pk-charged2', p.charged[1]);
    $('pk-shadow').checked = !!p.shadow;
    const sp = dexByName.get(p.name.toLowerCase());
    $('pk-mega').checked = !!p.mega; $('pk-mega').disabled = !!(sp && sp.mega);
    $('pk-mega-wrap').hidden = !p.mega && !(sp && megasFor(sp).length);
    $('pk-mega-form-wrap').hidden = true;
    $('pk-form-title').textContent = asCopy ? `Add another ${p.name}` : `Edit ${p.name}`;
    $('pk-save').textContent = asCopy ? 'Add Pokémon' : 'Save changes';
    $('pk-cancel').hidden = false;
    updatePkPreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  $('pk-cancel').addEventListener('click', clearPkForm);
  $('pk-save').addEventListener('click', () => {
    const p = readPkForm();
    const errs = pkValid(p);
    if (errs.length) { alert('Please check: ' + errs.join(', ')); return; }
    p.fast = resolveMoveValue(p.fast);
    p.charged = p.charged.map(resolveMoveValue);
    const old = editingPk && pkById(editingPk), wasMega = !!(old && old.mega);
    const saved = old || { id: uid() };
    Object.assign(saved, p);
    if (!old) S.pokemon.push(saved);
    if (saved.mega && !wasMega) newMega(saved);
    clearSimOutput(); save(); clearPkForm(); renderAll();
  });

  function pkLabel(p) {
    return pn(`${p.shadow ? 'Shadow ' : ''}${p.name}`);
  }
  function pkMoves(p) { return `${esc(moveName(p.fast))} / ${p.charged.map(c => esc(moveName(c))).join(', ')}`; }
  function renderPokemon() {
    $('pk-count').textContent = `(${S.pokemon.length})`;
    if (!S.pokemon.length) { $('pk-list').innerHTML = '<div class="empty">No Pokémon yet. Scan a screenshot above, or add one by hand below.</div>'; return; }
    $('pk-list').innerHTML = `<table><thead><tr><th>Pokémon</th><th>Types</th><th class="num">CP</th><th class="num">Level</th>
      <th class="num">IVs</th><th>Moves</th><th></th></tr></thead><tbody>
      ${S.pokemon.map(p => `<tr>
        <td><b>${esc(pkLabel(p))}</b></td><td>${p.types.map(typeBadge).join('')}</td>
        <td class="num">${fmt(pkCP(p))}</td><td class="num">${p.level}</td><td class="num">${p.ivA}/${p.ivD}/${p.ivS}</td>
        <td>${pkMoves(p)}</td>
        <td class="actions"><button class="small" data-act="edit" data-id="${p.id}">Edit</button>
          <button class="small" data-act="copy" data-id="${p.id}">Copy</button>
          <button class="small danger" data-act="del" data-id="${p.id}">Delete</button></td></tr>`).join('')}
      </tbody></table>`;
  }
  $('pk-list').addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === 'edit') editPk(id);
    if (b.dataset.act === 'copy') editPk(id, true);
    if (b.dataset.act === 'del') {
      const p = pkById(id);
      if (!confirm(`Delete ${pkLabel(p)}?`)) return;
      S.pokemon = S.pokemon.filter(x => x.id !== id);
      if (S.team.includes(id)) S.teamManual = false; // the party lost a member: let the app pick again
      S.team = S.team.map(t => (t === id ? '' : t));
      clearSimOutput(); save(); renderAll();
    }
  });

  /* ---------- SCAN SCREENSHOTS ---------- */
  const scans = [];
  let scanQueue = Promise.resolve();
  $('scan-note').innerHTML = Scanner.available
    ? 'Screenshots are read inside your browser and never uploaded. The first scan downloads the text reader (a few MB) once. Always check the result before saving.'
    : 'Pokémon lookup data is missing — double-click <b>update-data.cmd</b> in the app folder, then reload.';

  function addScanFiles(files, into) {
    if (!Scanner.available) { alert('Pokémon lookup data is missing — run update-data.cmd first.'); return; }
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      const item = into || { id: uid(), texts: [], read: {}, status: 'Waiting…', busy: true, charged: [] };
      if (!into) scans.unshift(item);
      item.busy = true; item.status = 'Waiting…';
      renderScans();
      scanQueue = scanQueue.then(() => runScan(item, f, !!into));
    }
  }

  async function runScan(item, file, extra) {
    try {
      item.status = 'Loading reader…'; updateScanStatus(item);
      const r = await Scanner.ocr(file, (st, p) => {
        item.status = `${cap(st)}${p ? ' ' + Math.round(p * 100) + '%' : ''}`;
        updateScanStatus(item);
      });
      if (!item.url) item.url = r.url; else URL.revokeObjectURL(r.url);
      item.texts.push(r.text);
      const p = Scanner.parse(item.texts.join('\n'));
      item.read = p;
      const fill = (k, v) => { if (v != null && v !== '' && (!extra || item[k] == null || item[k] === '')) item[k] = v; };
      fill('sp', p.species); fill('cp', p.cp); fill('hp', p.hp); fill('dust', p.dust); fill('fast', p.fast);
      if (!extra || !item.charged.length) item.charged = p.charged;
      if (!extra) item.shadow = p.shadow;
      recomputeCandidates(item);
      item.status = '';
    } catch (e) {
      item.status = 'Could not read this screenshot: ' + e.message;
      console.error(e);
    }
    item.busy = false;
    renderScans();
  }

  function recomputeCandidates(item) {
    item.cands = Scanner.solve(item.sp, item.cp, item.hp, item.dust);
    item.manualIV = false;
    if (item.cands.length) {
      // default to the middle of the possible IVs; the dropdown shows the rest
      const bySum = [...item.cands].sort((x, y) => (x.a + x.d + x.s) - (y.a + y.d + y.s));
      item.pick = item.cands.indexOf(bySum[Math.floor(bySum.length / 2)]);
      Object.assign(item, candValues(item.cands[item.pick]));
    } else item.pick = -1;
  }
  const candValues = c => ({ level: c.level, ivA: c.a, ivD: c.d, ivS: c.s });

  function updateScanStatus(item) {
    const el = document.querySelector(`[data-scan="${item.id}"] .status`);
    if (el) el.textContent = item.status;
  }

  function moveOptions(item, kind, value, empty) {
    const megas = item.sp && item.mega ? megasFor(item.sp) : [];
    const e = megas.length ? (megas.find(m => m.n === item.megaForm) || megas[0]) : item.sp; // a Mega also gets its own "+" move
    const ids = e ? (kind === 'fast' ? e.f : e.c).filter(hasRaidData) : [];
    return `<option value="">${empty}</option>` + ids.map(id =>
      `<option value="${id}" ${id === value ? 'selected' : ''}>${esc(mvn(DEX.moves[id].name))} (${esc(tyn(DEX.moves[id].type))})</option>`).join('');
  }

  function renderScans() {
    $('scan-list').innerHTML = scans.map(item => {
      const r = item.read || {};
      const sp = item.sp;
      const cands = item.cands || [];
      const megas = sp ? megasFor(sp) : [];
      const ivPct = c => Math.round((c.a + c.d + c.s) / 45 * 100);
      const candHtml = cands.length
        ? cands.slice(0, 400).map((c, i) => `<option value="${i}" ${i === item.pick ? 'selected' : ''}>Level ${c.level} · ${c.a}/${c.d}/${c.s} (${ivPct(c)}%)</option>`).join('') +
          (item.manualIV ? '<option value="-1" selected>Your own values (below)</option>' : '')
        : `<option value="-1">${sp && item.cp ? 'No match — check species, CP and HP' : 'Need species and CP'}</option>`;
      const levels = cands.length ? [...new Set(cands.map(c => c.level))] : [];
      const summary = cands.length
        ? `${cands.length} possible combination${cands.length > 1 ? 's' : ''}, level ${levels[0]}${levels.length > 1 ? '–' + levels[levels.length - 1] : ''}, IV ${Math.min(...cands.map(ivPct))}–${Math.max(...cands.map(ivPct))}%. For exact IVs, use the in-game appraisal and type them below.`
        : '';
      return `<div class="scan-item" data-scan="${item.id}">
        ${item.url ? `<img class="thumb" src="${item.url}" alt="screenshot">` : '<div></div>'}
        <div>
          <div class="status">${esc(item.status || '')}</div>
          ${item.busy && !item.texts.length ? '' : `
          <div class="grid">
            <label>Pokémon<input data-f="species" list="species-list" autocomplete="off" value="${esc(sp ? pn(sp.n) : '')}" placeholder="type to search"></label>
            <label>CP<input data-f="cp" type="number" value="${item.cp ?? ''}"></label>
            <label>Max HP<input data-f="hp" type="number" value="${item.hp ?? ''}"></label>
            <label>Power-up stardust<input data-f="dust" type="number" value="${item.dust ?? ''}"></label>
            <label class="check"><input data-f="shadow" type="checkbox" ${item.shadow ? 'checked' : ''}> Shadow</label>
            ${megas.length ? `<label class="check"><input data-f="mega" type="checkbox" ${item.mega ? 'checked' : ''}> Mega (save with Mega stats)</label>` : ''}
            ${megas.length > 1 && item.mega ? `<label>Mega form<select data-f="megaForm">${megas.map(m => `<option ${m.n === item.megaForm ? 'selected' : ''}>${esc(m.n)}</option>`).join('')}</select></label>` : ''}
          </div>
          <h3>Level &amp; IVs</h3>
          <select class="cand" data-f="cand">${candHtml}</select>
          <p class="hint">${summary}</p>
          <div class="grid">
            <label>Level<input data-f="level" type="number" step="0.5" min="1" max="55" value="${item.level ?? ''}"></label>
            <label>Attack IV<input data-f="ivA" type="number" min="0" max="15" value="${item.ivA ?? ''}"></label>
            <label>Defense IV<input data-f="ivD" type="number" min="0" max="15" value="${item.ivD ?? ''}"></label>
            <label>Stamina IV<input data-f="ivS" type="number" min="0" max="15" value="${item.ivS ?? ''}"></label>
          </div>
          <h3>Moves</h3>
          <div class="grid">
            <label>Fast move<select data-f="fast">${moveOptions(item, 'fast', item.fast, '— choose —')}</select></label>
            <label>Charged move<select data-f="c1">${moveOptions(item, 'charged', item.charged[0], '— choose —')}</select></label>
            <label>2nd charged move<select data-f="c2">${moveOptions(item, 'charged', item.charged[1], '— none —')}</select></label>
          </div>
          <p class="found">Read from screenshot: name <b>${esc(r.species ? r.species.n : '?')}</b> · CP <b>${r.cp ?? '?'}</b> · HP <b>${r.hp ?? '?'}</b>
            · stardust <b>${r.dust ?? '?'}</b> · types <b>${(r.types || []).join('/') || '?'}</b> · moves <b>${[r.fast, ...(r.charged || [])].filter(Boolean).map(id => DEX.moves[id].name).join(', ') || '?'}</b></p>
          <div class="row">
            <button class="primary" data-act="save" ${item.busy ? 'disabled' : ''}>Save to My Pokémon</button>
            <label class="button ghost">Add another screenshot (e.g. moves)<input type="file" accept="image/*" data-act="more" hidden></label>
            <button class="ghost danger" data-act="discard">Discard</button>
          </div>
          <details><summary>What the reader saw</summary><pre>${esc(item.texts.join('\n-----\n'))}</pre></details>`}
        </div></div>`;
    }).join('');
  }

  $('scan-list').addEventListener('change', e => {
    const box = e.target.closest('[data-scan]');
    if (!box) return;
    const item = scans.find(s => s.id === box.dataset.scan);
    const f = e.target.dataset.f, v = e.target.value;
    if (e.target.dataset.act === 'more') { addScanFiles(e.target.files, item); return; }
    if (!f) return;
    if (f === 'species') {
      item.sp = dexByName.get(v.trim().toLowerCase()) || null;
      if (item.sp) {
        if (!item.sp.f.includes(item.fast)) item.fast = '';
        item.charged = item.charged.filter(c => item.sp.c.includes(c));
      }
      recomputeCandidates(item);
    } else if (['cp', 'hp', 'dust'].includes(f)) {
      item[f] = v === '' ? null : Number(v);
      recomputeCandidates(item);
    } else if (f === 'shadow') { item.shadow = e.target.checked; if (item.shadow) item.mega = false; }
    else if (f === 'mega') { item.mega = e.target.checked; if (item.mega) item.shadow = false; }
    else if (f === 'megaForm') item.megaForm = v;
    else if (f === 'cand') {
      item.pick = Number(v);
      if (item.pick >= 0) { Object.assign(item, candValues(item.cands[item.pick])); item.manualIV = false; }
    } else if (['level', 'ivA', 'ivD', 'ivS'].includes(f)) {
      item[f] = v === '' ? null : Number(v);
      item.manualIV = true; item.pick = -1;
      // with IVs known (from appraisal), CP pins down the level
      if (f !== 'level' && item.sp && item.cp && [item.ivA, item.ivD, item.ivS].every(x => x != null)) {
        const lv = Scanner.levelFor(item.sp, item.cp, item.ivA, item.ivD, item.ivS);
        if (lv) item.level = lv;
      }
    } else if (f === 'fast') item.fast = v;
    else if (f === 'c1') item.charged = [v, item.charged[1]].filter(Boolean);
    else if (f === 'c2') item.charged = [item.charged[0], v].filter(Boolean);
    renderScans();
  });

  $('scan-list').addEventListener('click', e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const box = btn.closest('[data-scan]');
    const idx = scans.findIndex(s => s.id === box.dataset.scan);
    const item = scans[idx];
    if (btn.dataset.act === 'discard') {
      if (item.url) URL.revokeObjectURL(item.url);
      scans.splice(idx, 1);
      renderScans();
    }
    if (btn.dataset.act === 'save') {
      const errs = [];
      if (!item.sp) errs.push('Pokémon');
      if (!(item.level >= 1 && item.level <= 55)) errs.push('level');
      for (const k of ['ivA', 'ivD', 'ivS']) if (!(item[k] >= 0 && item[k] <= 15)) errs.push(k.replace('iv', '') + ' IV');
      if (!item.fast) errs.push('fast move');
      if (!item.charged.length) errs.push('charged move');
      if (errs.length) { alert('Please fill in: ' + errs.join(', ')); return; }
      // IVs and level were solved from the normal form; a Mega is saved with its Mega stats and types
      const megas = megasFor(item.sp);
      const sp = item.mega && megas.length ? (megas.find(m => m.n === item.megaForm) || megas[0]) : item.sp;
      const saved = {
        id: uid(), name: sp.n, types: [sp.t[0] || '', sp.t[1] || ''], atk: sp.a, def: sp.df, sta: sp.s,
        level: item.level, ivA: item.ivA, ivD: item.ivD, ivS: item.ivS,
        fast: ensureDexMove(item.fast), charged: item.charged.map(ensureDexMove),
        shadow: !sp.mega && !!item.shadow, ...(sp.mega ? { mega: true } : {}),
      };
      S.pokemon.push(saved);
      if (saved.mega) newMega(saved);
      clearSimOutput();
      if (item.url) URL.revokeObjectURL(item.url);
      scans.splice(idx, 1);
      save(); renderScans(); renderAll();
    }
  });

  $('scan-files').addEventListener('change', e => { addScanFiles(e.target.files); e.target.value = ''; });
  const drop = $('scan-drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addScanFiles(e.dataTransfer.files));
  document.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    showTab('pokemon');
    addScanFiles(files);
  });

  /* ---------- SIMULATE ---------- */
  /* Only one Pokémon can be Mega Evolved at a time, so a party keeps one Mega: the one in slot `keep`, or the first. */
  function oneMega(team, keep = -1) {
    const isMega = id => !!(pkById(id) || {}).mega;
    const k = isMega(team[keep]) ? keep : team.findIndex(isMega);
    return team.map((id, i) => (i !== k && isMega(id) ? '' : id));
  }
  // A Mega you just added (or evolved by editing) is the one you want to use now
  function newMega(p) {
    S.settings.megaId = p.id;
    S.team = oneMega(S.team, S.team.indexOf(p.id));
  }
  // Results and ranking belong to the Pokémon they were made with
  function clearSimOutput() {
    $('results').innerHTML = ''; $('rank-out').innerHTML = ''; redrawResults = null; lastRank = null;
  }
  function renderTeam() {
    const team = S.team = oneMega(S.team.slice(0, 6));
    while (team.length < 6) team.push('');
    const opts = `<option value="">— empty —</option>` + S.pokemon.map(p =>
      `<option value="${p.id}">${esc(pkLabel(p))} · CP ${fmt(pkCP(p))} · ${esc(moveName(p.fast))}/${p.charged.map(c => esc(moveName(c))).join(', ')}</option>`).join('');
    $('team-slots').innerHTML = team.map((id, i) => `<label><span>Slot ${i + 1}</span><select data-slot="${i}">${opts}</select></label>`).join('');
    $('team-slots').querySelectorAll('select').forEach((sel, i) => { sel.value = pkById(team[i]) ? team[i] : ''; });
  }
  $('team-slots').addEventListener('change', e => {
    const i = +e.target.dataset.slot;
    while (S.team.length < 6) S.team.push('');
    S.team[i] = e.target.value;
    setParty(S.team, i);
  });
  // Saves a hand-changed party; a second Mega replaces the one already there, and the note says so
  function setParty(team, changed) {
    const fixed = oneMega(team, changed);
    const out = team.map((id, i) => (id && !fixed[i] && id !== team[changed] ? pkById(id) : null)).find(Boolean);
    S.team = fixed; S.teamManual = true;
    save(); renderTeam(); renderTeamNote();
    if (out) $('team-note').insertAdjacentHTML('beforeend', ` <b>${esc(pkLabel(out))} was taken out: only one Mega can be active at a time.</b>`);
  }
  $('btn-clear-team').addEventListener('click', () => { S.team = []; S.teamManual = true; save(); renderTeam(); renderTeamNote(); });

  /* Automatic party: the best 6 of your Pokémon vs the current boss. It re-picks when the boss or your
     Pokémon list changes, until you change a slot yourself (picking a new boss turns it back on). */
  const autoKey = () => `${S.boss.name}|${S.boss.fastMoves.join(',')}|${S.boss.chargedMoves.join(',')}|${S.pokemon.map(p => [p.id, p.name, p.level, p.ivA, p.ivD, p.ivS, p.fast, p.charged, p.shadow].join(',')).join(';')}`;
  let autoPicking = false;
  async function autoPickParty(force) {
    if (autoPicking || (!force && (S.teamManual || S.teamAutoKey === autoKey()))) return;
    if (!S.pokemon.length) return;
    try { bossForSim(); } catch (e) { return; } // boss not complete yet
    autoPicking = true;
    const key = autoKey(), wasManual = S.teamManual;
    $('team-note').textContent = 'Picking your best Pokémon for this boss…';
    try {
      const list = await rankAll();
      // ignore the list if something changed while it was being made
      if (key === autoKey() && S.teamManual === wasManual) {
        const bestMega = list.find(x => x.p.mega);
        S.team = list.filter(x => !x.p.mega || x === bestMega).slice(0, 6).map(x => x.p.id);
        S.teamManual = false;
        S.teamAutoKey = key;
        save(); renderTeam(); renderRank(list);
      }
    } catch (e) { console.warn(e); }
    autoPicking = false;
    renderTeamNote();
    if (key !== autoKey()) autoPickParty();
  }
  function renderTeamNote() {
    $('team-note').innerHTML = S.settings.megaOnly ? '<b>"Mega only" is on</b>, so just your chosen Mega fights and the slots below are locked. <button type="button" id="btn-mega-off" class="small">Use the full party</button>'
      : !S.pokemon.length ? 'Add your Pokémon in the My Pokémon tab and the best 6 for this boss are picked here automatically.'
      : S.teamManual ? 'You changed the party yourself, so it stays as is. Press <b>Auto-pick best 6</b> to let the app choose again.'
        : `Party picked automatically: your best 6 against <b>${esc(pn(S.boss.name) || 'the boss')}</b>. Change any slot to set your own.`;
    renderPartyDetails();
  }
  $('team-note').addEventListener('click', e => {
    if (e.target.id !== 'btn-mega-off') return;
    S.settings.megaOnly = false;
    save(); renderSettings(); renderTeam(); renderTeamNote(); autoPickParty();
  });
  /* Read-only table of the party (or just the chosen Mega with "Mega only"), like the My Pokémon list */
  function renderPartyDetails() {
    let party;
    if (S.settings.megaOnly) {
      const megas = S.pokemon.filter(p => p.mega);
      const m = megas.find(p => p.id === S.settings.megaId) || megas[0];
      party = m ? [{ slot: 'Mega', p: m }] : [];
    } else {
      party = S.team.slice(0, 6).map((id, i) => ({ slot: i + 1, p: pkById(id) })).filter(x => x.p);
    }
    $('party-count').textContent = party.length ? `(${party.length})` : '';
    $('party-details').innerHTML = !party.length
      ? `<div class="empty">${S.settings.megaOnly ? 'No Mega Pokémon yet — tick "Mega" when scanning or adding one in My Pokémon.' : 'No Pokémon in the party yet.'}</div>`
      : `<table><thead><tr><th>Slot</th><th>Pokémon</th><th>Types</th><th class="num">CP</th><th class="num">Level</th>
        <th class="num">IVs</th><th>Moves</th></tr></thead><tbody>
        ${party.map(({ slot, p }) => `<tr><td class="muted">${slot}</td>
          <td><b>${esc(pkLabel(p))}</b></td><td>${p.types.map(typeBadge).join('')}</td>
          <td class="num">${fmt(pkCP(p))}</td><td class="num">${p.level}</td><td class="num">${p.ivA}/${p.ivD}/${p.ivS}</td>
          <td>${pkMoves(p)}</td></tr>`).join('')}
        </tbody></table>`;
  }

  function renderSettings() {
    const s = S.settings;
    $('set-weather').value = s.weather; $('set-friend').value = s.friendship;
    $('set-others').value = s.others; $('set-relobby').value = s.relobby;
    $('set-party').value = s.partySize; $('set-dodge').checked = !!s.dodge; $('set-dodge-pct').value = s.dodgePct;
    $('set-mega-only').checked = !!s.megaOnly; $('set-mega-self').checked = !!s.megaSelf;
    const megas = S.pokemon.filter(p => p.mega);
    $('set-mega-pick').innerHTML = megas.length
      ? megas.map(p => `<option value="${p.id}">${esc(pkLabel(p))} · CP ${fmt(pkCP(p))}</option>`).join('')
      : '<option value="">— no Mega Pokémon yet —</option>';
    if (megas.some(p => p.id === s.megaId)) $('set-mega-pick').value = s.megaId;
    $('set-dodge-pct').disabled = !s.dodge;
    $('mega-pick-wrap').hidden = !s.megaOnly;
    $('team-slots').classList.toggle('disabled', !!s.megaOnly);
    renderPartyDetails();
    const partyNote = s.partySize ? `Party Power: every ${Sim.PARTY_POWER_ATTACKS[s.partySize]} attacks, your next charged attack does double damage (commonly reported numbers, an estimate). ` : '';
    const total = totalPlayers();
    $('settings-note').textContent = `${partyNote}Total in raid: ${total} player${total > 1 ? 's' : ''} (you${total > 1 ? ` + ${total - 1} with the same team` : ''}). Each setting is simulated for ${Sim.BATTLES} battles per boss moveset.`;
  }
  for (const [id, k, kind] of [['set-weather', 'weather'], ['set-friend', 'friendship', 'num'], ['set-others', 'others', 'num'],
    ['set-relobby', 'relobby', 'num'], ['set-party', 'partySize', 'num'], ['set-dodge', 'dodge', 'bool'], ['set-dodge-pct', 'dodgePct', 'num'],
    ['set-mega-only', 'megaOnly', 'bool'], ['set-mega-self', 'megaSelf', 'bool'], ['set-mega-pick', 'megaId']]) {
    $(id).addEventListener('change', e => {
      S.settings[k] = kind === 'bool' ? e.target.checked : kind === 'num' ? num(e.target.value) : e.target.value;
      save(); renderSettings();
      if (k === 'megaOnly') renderTeamNote();
    });
  }
  // Party Play members are in the same raid, so the player total is at least the party size
  function totalPlayers() {
    const s = S.settings;
    const others = Math.min(19, Math.max(0, Math.round(num(s.others)) || 0));
    return Math.max(1 + others, num(s.partySize) || 0);
  }

  function showError(msg) { $('sim-error').textContent = msg; $('sim-error').hidden = !msg; }

  function bossForSim() {
    const b = S.boss;
    const boss = {
      name: b.name || 'Boss', types: b.types.filter(Boolean),
      atk: num(b.atk), def: num(b.def), hp: num(b.hp), cpm: num(b.cpm), time: num(b.time),
      fastMoves: b.fastMoves.filter(moveById), chargedMoves: b.chargedMoves.filter(moveById),
    };
    const errs = [];
    if (!boss.types.length) errs.push('type');
    for (const k of ['atk', 'def', 'hp', 'cpm', 'time']) if (isNaN(boss[k]) || boss[k] <= 0) errs.push(k);
    if (!boss.fastMoves.length) errs.push('at least one fast move');
    if (!boss.chargedMoves.length) errs.push('at least one charged move');
    if (errs.length) throw new Error('Raid Boss tab is incomplete: ' + errs.join(', ') + '.');
    return boss;
  }
  function simOptions(team) {
    const s = S.settings;
    return {
      boss: bossForSim(), team, moves: S.moves, weather: s.weather,
      friendship: GO.FRIENDSHIP[s.friendship]?.mult || 1, relobbySec: isNaN(num(s.relobby)) ? 10 : num(s.relobby),
      dodge: { on: !!s.dodge, pct: isNaN(num(s.dodgePct)) ? 50 : num(s.dodgePct) },
      partySize: num(s.partySize) || 0, megaSelfBoost: !!s.megaSelf,
      players: totalPlayers(),
    };
  }
  function currentTeam() {
    if (S.settings.megaOnly) {
      const megas = S.pokemon.filter(p => p.mega);
      const m = megas.find(p => p.id === S.settings.megaId) || megas[0];
      if (!m) throw new Error('"Mega only" is ticked, but you have no Mega Pokémon. Tick "Mega" when scanning or adding one in My Pokémon.');
      return [m];
    }
    const team = S.team.map(pkById).filter(Boolean);
    if (!team.length) throw new Error('Choose at least one Pokémon for your battle party.');
    return team;
  }
  async function withBusy(fn) {
    const btns = document.querySelectorAll('#tab-sim button');
    btns.forEach(b => (b.disabled = true));
    showError('');
    try { await sleep(); await fn(); } catch (e) { showError(e.message); console.error(e); }
    finally { btns.forEach(b => (b.disabled = false)); }
  }

  const rateClass = r => (r >= 0.9 ? 'good' : r >= 0.5 ? 'warn' : 'bad');
  const pctRange = d => `${pct(d.min)}–${pct(d.max)}`;
  function verdict(winRate, players) {
    if (players === 1) {
      if (winRate === 0) return { text: 'Unable to solo', cls: 'bad' };
      if (winRate < 1) return { text: `Solo possible sometimes (${pct(winRate)})`, cls: 'warn' };
      return { text: 'Can solo', cls: 'good' };
    }
    if (winRate === 0) return { text: `Unable to win with ${players} players`, cls: 'bad' };
    if (winRate < 1) return { text: `Wins sometimes with ${players} players (${pct(winRate)})`, cls: 'warn' };
    return { text: `Wins with ${players} players`, cls: 'good' };
  }

  $('btn-run').addEventListener('click', () => withBusy(async () => {
    const team = currentTeam();
    const opts = simOptions(team);
    const ctx = Sim.prepare(opts);
    const res = Sim.runAllMovesets(ctx, opts.players);
    const hardestMs = ctx.movesets.find(m => m.label === res.hardest.moveset);
    const log = Sim.sampleLog(ctx, opts.players, hardestMs);
    renderResults(res, ctx, opts, log);
  }));

  /* Which boss the simulation fights: picture, name, tier and types at the top of the Simulate tab */
  const bossThumb = (b, cls = 'boss-thumb') => (b && b.image
    ? `<img class="${cls}" src="${esc(b.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '');
  function renderFightBar() {
    const b = S.boss;
    if (!b.name) {
      $('fight-bar').innerHTML = `<div><div class="fight-label">Fighting</div>
        <div class="fight-meta">No boss picked yet — choose one on the <a href="#" data-goto="boss">Raid Boss</a> tab.</div></div>`;
      return;
    }
    const tier = (GO.TIERS[b.tier] || {}).label || '';
    $('fight-bar').innerHTML = `${bossThumb(b, '')}
      <div><div class="fight-label">Fighting</div>
        <div class="fight-name">${esc(pn(b.name))}</div>
        <div class="fight-meta">${tier ? `<span>${esc(tier)}</span> ·` : ''} ${b.types.filter(Boolean).map(typeBadge).join('')}</div></div>
      <a href="#" class="fight-change button ghost" data-goto="boss">Change boss</a>`;
  }

  let redrawResults = null; // shows the last results again (after a language switch)
  function renderResults(res, ctx, opts, log, again) {
    redrawResults = () => renderResults(res, ctx, opts, log, true);
    const r = res.overall;
    const totalDmg = r.slots.reduce((a, s) => a + s.dmg, 0) || 1;
    const b = opts.boss;
    const P = opts.players;
    const extras = [
      S.settings.megaOnly ? `Mega only: ${esc(pn(ctx.megaName))}` : '',
      ctx.megaName && !S.settings.megaOnly ? `Mega boost from ${esc(pn(ctx.megaName))}` : '',
      opts.dodge.on ? `dodging ${opts.dodge.pct}%` : '',
      opts.partySize ? `Party Play (${opts.partySize})` : '',
    ].filter(Boolean).join(' · ');
    const sub = `${esc(pn(b.name))} · ${P} player${P > 1 ? 's' : ''} · ${GO.WEATHER[opts.weather].label}${extras ? ' · ' + extras : ''}`;
    // Overall verdict: driven by the movesets (all fail → unable; some fail → depends on moveset)
    const allFail = res.rows.every(x => x.winRate === 0), allWin = res.rows.every(x => x.winRate === 1);
    const head = allFail ? verdict(0, P) : allWin ? verdict(1, P)
      : { text: `${P === 1 ? 'Solo' : `With ${P} players`}: depends on the boss's moves — hardest is ${esc(mvLabel(res.hardest.moveset))} (${pct(res.hardest.winRate)} wins)`, cls: 'warn' };
    const ownShare = r.slots.reduce((a, s) => a + s.dmg, 0) / ctx.bossHp;

    let html = `<div class="card"><h2>Results ${bossThumb(S.boss)}<span class="count">${sub}</span></h2>
      <div class="verdict ${head.cls}">${head.text}</div>
      <div class="stats">
        <div class="stat"><div class="label">Win rate (all boss movesets)</div><div class="value ${rateClass(r.winRate)}">${pct(r.winRate)}</div></div>
        <div class="stat"><div class="label">Damage to boss</div><div class="value">${pctRange(r.dmg)}</div>
          <div class="sub">average ${pct(r.dmg.avg)} of its HP${P > 1 ? ` · your own team ≈ ${pct(ownShare)}` : ''}</div></div>
        <div class="stat"><div class="label">Avg time to win</div><div class="value">${r.avgWinTime != null ? fmt(r.avgWinTime, 0) + 's' : '—'}</div>
          <div class="sub">of ${fmt(b.time)}s</div></div>
        <div class="stat"><div class="label">Pokémon fainted / player</div><div class="value">${fmt(r.avgDeaths, 1)}</div>
          <div class="sub">${fmt(r.avgRelobbies, 1)} rejoins per battle${r.dodgeRate != null ? ` · ${pct(r.dodgeRate)} of dodges succeeded` : ''}</div></div>
      </div>
      <h3>If the boss has…</h3>
      <table><thead><tr><th>Boss moveset</th><th>Result</th><th class="num">Win rate</th><th>Damage to boss</th><th class="num">Avg</th>
        <th class="num">Time to win</th><th class="num">Faints</th></tr></thead><tbody>
      ${[...res.rows].sort((x, y) => x.winRate - y.winRate || x.dmg.avg - y.dmg.avg).map(m => {
        const v = verdict(m.winRate, P);
        return `<tr><td>${esc(mvLabel(m.moveset))}</td><td><span class="${v.cls}">${v.text}</span></td>
          <td class="num">${pct(m.winRate)}</td>
          <td style="width:22%"><div class="bar range"><div class="${rateClass(m.winRate)}" style="left:${(m.dmg.min * 100).toFixed(1)}%;width:${Math.max(1, (m.dmg.max - m.dmg.min) * 100).toFixed(1)}%"></div></div>
            <span class="sub">${pctRange(m.dmg)}</span></td>
          <td class="num">${pct(m.dmg.avg)}</td>
          <td class="num">${m.avgWinTime != null ? fmt(m.avgWinTime, 0) + 's' : '—'}</td><td class="num">${fmt(m.avgDeaths, 1)}</td></tr>`;
      }).join('')}
      </tbody></table>
      <p class="hint">${Sim.BATTLES} battles for each of the boss's ${res.rows.length} possible moveset${res.rows.length > 1 ? 's' : ''}. "Damage to boss" is the share of its HP all players together took off (lowest–highest battle).</p>
      <h3>Your party (per player, average over all movesets)</h3>
      <table><thead><tr><th>Pokémon</th><th>Moves</th><th class="num">Fast dmg</th><th class="num">Charged dmg</th>
        <th class="num">Damage dealt</th><th>Share</th><th class="num">DPS</th><th class="num">Faints</th></tr></thead><tbody>
      ${r.slots.map((s, i) => {
        const a = ctx.attackers[i];
        return `<tr><td><b>${esc(pkLabel(a.p))}</b></td><td>${pkMoves(a.p)}</td>
          <td class="num">${a.fast.dmg}</td><td class="num">${a.charged.map(c => c.dmg).join(' / ')}</td>
          <td class="num">${fmt(s.dmg)}</td><td><div class="bar"><div style="width:${(s.dmg / totalDmg * 100).toFixed(1)}%"></div></div></td>
          <td class="num">${fmt(s.dps, 1)}</td><td class="num">${fmt(s.faints, 2)}</td></tr>`;
      }).join('')}
      </tbody></table>
      ${ctx.megaName ? `<p class="hint">Mega boost from your ${esc(pn(ctx.megaName))}: ×1.3 for attacks of its type, ×1.1 for others${S.settings.megaSelf ? ', including its own attacks' : ' (not applied to its own attacks)'}.</p>` : ''}
      <details><summary>Sample battle log (hardest moveset)</summary><pre class="log">${esc(log.join('\n'))}</pre></details></div>`;
    $('results').innerHTML = html;
    if (!again) $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  $('btn-players').addEventListener('click', () => withBusy(async () => {
    const team = currentTeam();
    const opts = simOptions(team);
    const ctx = Sim.prepare(opts);
    const rows = [];
    let streak = 0;
    for (let n = Math.max(1, opts.partySize || 0); n <= 20; n++) {
      $('results').innerHTML = `<div class="card"><h2>How many players?</h2><p class="hint">Simulating ${n} player${n > 1 ? 's' : ''}…</p></div>`;
      await sleep();
      const res = Sim.runAllMovesets(ctx, n);
      rows.push({ n, ...res.overall, hardest: res.hardest });
      streak = res.hardest.winRate >= 0.99 ? streak + 1 : 0;
      if (streak >= 2) break;
    }
    const firstAt = t => (rows.find(r => r.hardest.winRate >= t) || {}).n;
    const n50 = (rows.find(r => r.winRate >= 0.5) || {}).n, n90 = firstAt(0.9);
    const drawPlayers = () => ($('results').innerHTML = `<div class="card"><h2>How many players? ${bossThumb(S.boss)}<span class="count">${esc(pn(opts.boss.name))} · everyone uses your party · ${Sim.BATTLES} battles per boss moveset</span></h2>
      <div class="stats">
        <div class="stat"><div class="label">Safe (≥90% win, even vs hardest moveset)</div><div class="value good">${n90 ?? '20+'}</div></div>
        <div class="stat"><div class="label">Coin flip (≥50% win on average)</div><div class="value warn">${n50 ?? '20+'}</div></div>
      </div>
      <table><thead><tr><th class="num">Players</th><th>Win rate (average)</th><th class="num"></th><th class="num">Hardest moveset</th><th>Damage to boss</th><th class="num">Time to win</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="num">${r.n}</td>
        <td style="width:35%"><div class="bar"><div class="${rateClass(r.winRate)}" style="width:${(r.winRate * 100).toFixed(1)}%"></div></div></td>
        <td class="num">${pct(r.winRate)}</td><td class="num">${pct(r.hardest.winRate)}</td><td>${pctRange(r.dmg)}</td>
        <td class="num">${r.avgWinTime != null ? fmt(r.avgWinTime, 0) + 's' : '—'}</td></tr>`).join('')}
      </tbody></table></div>`);
    drawPlayers();
    redrawResults = drawPlayers;
  }));

  async function rankAll() {
    const base = simOptions([]);
    const valid = S.pokemon.filter(p => !pkValid(p).length);
    if (!valid.length) throw new Error('Add some Pokémon (with moves) in the My Pokémon tab first.');
    const out = [];
    for (const p of valid) {
      try { out.push({ p, ...Sim.rankOne({ ...base, team: Array(6).fill(p) }) }); } catch (e) { /* skip incomplete */ }
      await sleep();
    }
    return out.sort((a, b) => b.score - a.score);
  }
  let lastRank = null;
  function renderRank(list) {
    lastRank = list;
    const best = list[0]?.score || 1;
    $('rank-out').innerHTML = `<h3>My Pokémon ranked vs ${esc(pn(S.boss.name) || 'boss')}</h3>
      <table><thead><tr><th>#</th><th>Pokémon</th><th>Moves</th><th class="num">DPS</th><th class="num">TDO</th><th>Overall</th><th></th></tr></thead><tbody>
      ${list.map((x, i) => `<tr><td>${i + 1}</td><td><b>${esc(pkLabel(x.p))}</b> ${x.p.types.map(typeBadge).join('')}</td><td>${pkMoves(x.p)}</td>
        <td class="num">${fmt(x.dps, 1)}</td><td class="num">${fmt(x.tdo)}</td>
        <td style="width:20%"><div class="bar"><div style="width:${(x.score / best * 100).toFixed(1)}%"></div></div></td>
        <td class="actions"><button class="small" data-add="${x.p.id}">Add to party</button></td></tr>`).join('')}
      </tbody></table>
      <p class="hint">DPS = damage per second while on the field. TDO = damage dealt before fainting. "Overall" balances both (DPS³×TDO), the usual raid-counter metric.</p>`;
  }
  $('rank-out').addEventListener('click', e => {
    const id = e.target.dataset.add;
    if (!id) return;
    const team = S.team.slice(0, 6);
    while (team.length < 6) team.push('');
    // a Mega takes the place of the Mega already in the party
    const megaAt = pkById(id) && pkById(id).mega ? team.findIndex(t => (pkById(t) || {}).mega) : -1;
    const slot = megaAt >= 0 ? megaAt : team.indexOf('');
    if (slot < 0) { alert('Your party is full — clear a slot first.'); return; }
    team[slot] = id;
    setParty(team, slot);
  });
  $('btn-rank').addEventListener('click', () => withBusy(async () => renderRank(await rankAll())));
  $('btn-autopick').addEventListener('click', () => withBusy(async () => {
    simOptions([]); // surfaces a clear error if the boss is incomplete
    await autoPickParty(true);
  }));

  /* ---------- header actions ---------- */
  $('btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `raid-sim-${(S.boss.name || 'data').replace(/\W+/g, '-').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('file-import').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = normalizeState(JSON.parse(await f.text()));
      if (!confirm('Replace everything with the imported data?')) return;
      S = data;
      save(); renderAll();
    } catch (err) { alert('Import failed: ' + err.message); }
  });
  $('btn-reset').addEventListener('click', () => {
    if (!confirm('Delete your boss, Pokémon and moves? (Export first if you want a backup.)')) return;
    S = defaultState(); save(); clearPkForm(); clearMoveForm(); $('results').innerHTML = ''; $('rank-out').innerHTML = ''; redrawResults = null; lastRank = null; renderAll();
  });
  $('btn-example').addEventListener('click', () => {
    if ((S.moves.length || S.pokemon.length) && !confirm('Replace your current data with the Groudon example?')) return;
    S = exampleState(); save(); clearPkForm(); clearMoveForm(); $('results').innerHTML = ''; $('rank-out').innerHTML = ''; redrawResults = null; lastRank = null; renderAll();
  });

  /* ---------- data file on this computer ---------- */
  function renderFileButton(st) {
    const b = $('btn-file');
    b.hidden = !st.supported;
    b.classList.toggle('linked', st.linked && st.granted);
    b.classList.toggle('warn', st.linked && !st.granted);
    b.textContent = !st.linked ? 'Save to file…' : st.granted ? `Saving to ${st.name}` : `Reconnect ${st.name}`;
    b.title = st.linked && !st.granted ? 'Click to let the browser keep saving to this file' : 'Data file settings';
    $('file-status').textContent = !st.linked ? 'No file linked yet.'
      : st.granted ? `Linked to ${st.name} — every change is saved to it.${st.error ? ' Last error: ' + st.error : ''}`
        : `Linked to ${st.name}, but the browser needs your OK again (it asks after a restart).`;
    $('file-unlink').hidden = !st.linked;
  }
  FileStore.onChange(renderFileButton);
  FileStore.init();
  const fileErr = e => { if (e.name !== 'AbortError') alert('File error: ' + e.message); };
  $('btn-file').addEventListener('click', async () => {
    const st = FileStore.status();
    if (st.linked && !st.granted) {
      try { if (await FileStore.reconnect()) FileStore.schedule(S); } catch (e) { fileErr(e); }
      return;
    }
    $('file-dialog').showModal();
  });
  $('file-close').addEventListener('click', () => $('file-dialog').close());
  $('file-new').addEventListener('click', async () => {
    try { await FileStore.createNew(S); $('file-dialog').close(); } catch (e) { fileErr(e); }
  });
  $('file-open').addEventListener('click', async () => {
    try {
      const data = normalizeState(await FileStore.openExisting());
      if (confirm(`Load ${data.pokemon.length} Pokémon and ${data.moves.length} moves from this file? This replaces what is in the app now.`)) {
        S = data; save(); renderAll();
      } else {
        await FileStore.unlink(); // don't overwrite a file the user chose not to load
      }
      $('file-dialog').close();
    } catch (e) { fileErr(e); }
  });
  $('file-unlink').addEventListener('click', async () => { await FileStore.unlink(); });

  function exampleState() {
    const s = defaultState();
    const M = (name, type, kind, power, energy, duration, window) => { const m = { id: uid(), name, type, kind, power, energy, duration, window }; s.moves.push(m); return m.id; };
    const mudShot = M('Mud Shot', 'ground', 'fast', 4, 6, 0.5, 0.25);
    const dragonTail = M('Dragon Tail', 'dragon', 'fast', 14, 8, 1.0, 0.75);
    const waterfall = M('Waterfall', 'water', 'fast', 13, 7, 1.0, 0.75);
    const razorLeaf = M('Razor Leaf', 'grass', 'fast', 13, 7, 1.0, 0.6);
    const waterGun = M('Water Gun', 'water', 'fast', 5, 5, 0.5, 0.3);
    const powderSnow = M('Powder Snow', 'ice', 'fast', 6, 15, 1.0, 0.85);
    const bulletSeed = M('Bullet Seed', 'grass', 'fast', 7, 13, 1.0, 0.75);
    const earthquake = M('Earthquake', 'ground', 'charged', 140, 100, 3.5, 2.6);
    const solarBeam = M('Solar Beam', 'grass', 'charged', 180, 100, 5.0, 2.8);
    const firePunch = M('Fire Punch', 'fire', 'charged', 50, 33, 2.0, 1.3);
    const precipice = M('Precipice Blades', 'ground', 'charged', 120, 100, 1.5, 1.2);
    const originPulse = M('Origin Pulse', 'water', 'charged', 120, 100, 1.5, 1.2);
    const surf = M('Surf', 'water', 'charged', 60, 50, 1.5, 1.2);
    const grassKnot = M('Grass Knot', 'grass', 'charged', 90, 50, 2.5, 1.6);
    const hydroCannon = M('Hydro Cannon', 'water', 'charged', 90, 50, 2.0, 0.6);
    const avalanche = M('Avalanche', 'ice', 'charged', 85, 50, 2.5, 1.5);
    const hydroPump = M('Hydro Pump', 'water', 'charged', 135, 100, 3.5, 1.1);
    const frenzyPlant = M('Frenzy Plant', 'grass', 'charged', 100, 50, 2.5, 2.045);

    Object.assign(s.boss, {
      name: 'Groudon', types: ['ground', ''], atk: 270, def: 228, tier: 't5', hp: 15000, cpm: 0.79, time: 300,
      fastMoves: [mudShot, dragonTail], chargedMoves: [earthquake, solarBeam, firePunch, precipice],
    });
    const P = (name, types, atk, def, sta, level, ivA, ivD, ivS, fast, charged, shadow = false) => {
      const p = { id: uid(), name, types, atk, def, sta, level, ivA, ivD, ivS, fast, charged, shadow };
      s.pokemon.push(p); return p.id;
    };
    s.team = [
      P('Kyogre', ['water', ''], 270, 228, 205, 40, 15, 14, 13, waterfall, [originPulse, surf]),
      P('Swampert', ['water', 'ground'], 208, 175, 225, 40, 14, 15, 15, waterGun, [hydroCannon]),
      P('Roserade', ['grass', 'poison'], 243, 185, 155, 35, 15, 13, 14, razorLeaf, [grassKnot]),
      P('Mamoswine', ['ice', 'ground'], 247, 146, 242, 30, 13, 12, 15, powderSnow, [avalanche], true),
      P('Gyarados', ['water', 'flying'], 237, 186, 216, 35, 12, 15, 13, waterfall, [hydroPump]),
      P('Sceptile', ['grass', ''], 223, 169, 172, 30, 15, 15, 12, bulletSeed, [frenzyPlant]),
    ];
    s.settings.others = 1;
    return s;
  }

  /* ---------- init ---------- */
  /* ---------- PvP tab: stat ranking under a league's CP cap (cups from data/pvp.js) ----------
     Each Pokémon is powered up to the highest level that keeps its CP at or under the cap (IVs 0/0/0, or your own
     Pokémon's IVs), then ranked by stat product = Attack × Defense × HP at that level. */
  const PV = window.PVP;
  const pvpOpt = Object.assign({ cup: null, mine: false, megas: true, buddy: false },
    (() => { try { return JSON.parse(localStorage.getItem('pgr.pvp')) || {}; } catch { return {}; } })());
  let pvpShow = 100;
  const fmtCupDay = ms => new Date(ms).toLocaleDateString('en', { month: 'short', day: 'numeric' });
  // the cup's dates joined into runs: [[start, end], ...]
  function cupRuns(cup) {
    const runs = [];
    for (const [a, b] of [...(cup.dates || [])].sort((x, y) => x[0] - y[0])) {
      const last = runs.at(-1);
      if (last && a <= last[1]) last[1] = Math.max(last[1], b); else runs.push([a, b]);
    }
    return runs;
  }
  function cupWhen(cup, now = Date.now()) {
    const runs = cupRuns(cup);
    const cur = runs.find(([a, b]) => a <= now && now < b);
    if (cur) return { now: true, text: `now · until ${fmtCupDay(cur[1] - 1)}` };
    const next = runs.find(([a]) => a > now);
    if (next) return { next: next[0], text: `${fmtCupDay(next[0])} – ${fmtCupDay(next[1] - 1)}` };
    return { text: runs.length ? 'ended' : '' };
  }
  function fillCupSelect() {
    if (!PV) return;
    const now = Date.now();
    const items = PV.cups.map(c => ({ c, w: cupWhen(c, now) }));
    const opt = ({ c, w }) => `<option value="${esc(c.id)}">${esc(c.name)}${w.text && w.text !== 'ended' || !c.std && w.text ? ` · ${esc(w.text)}` : ''}</option>`;
    const group = (label, list) => list.length ? `<optgroup label="${label}">${list.map(opt).join('')}</optgroup>` : '';
    $('pvp-cup').innerHTML = group('Now in GO Battle League', items.filter(x => x.w.now))
      + group('Coming', items.filter(x => !x.w.now && x.w.next).sort((a, b) => a.w.next - b.w.next))
      + group('Standard leagues', items.filter(x => x.c.std && !x.w.now && !x.w.next))
      + group('Ended', items.filter(x => !x.c.std && !x.w.now && !x.w.next));
    if (!PV.cups.some(c => c.id === pvpOpt.cup)) pvpOpt.cup = (items.find(x => x.w.now) || items[0]).c.id;
    $('pvp-cup').value = pvpOpt.cup;
  }
  // can this Pokédex entry enter the cup?
  function cupAllows(cup, sp) {
    if (!sp || /Eternamax/.test(sp.n) || notOut(sp)) return false;
    if (sp.mega && !(cup.megas && pvpOpt.megas)) return false;
    const has = list => list.includes(sp.g) || list.includes(`${sp.g}|${sp.mega ? '' : sp.fm || ''}`);
    if (cup.white && !has(cup.white)) return false;
    if (cup.ban && has(cup.ban)) return false;
    if (cup.types && !sp.t.some(t => cup.types.includes(t))) return false;
    return true;
  }
  // highest level with CP <= cap, and the stats there
  function capStats(a, d, s, ivA, ivD, ivS, cap, maxLvl, shadow) {
    let lvl = 0;
    for (let L = 1; L <= maxLvl; L += 0.5) { if (GO.cp(a, d, s, L, ivA, ivD, ivS) <= cap) lvl = L; else break; }
    if (!lvl) return null;
    const m = GO.cpmAt(lvl);
    const A = (a + ivA) * m * (shadow ? GO.BATTLE.shadowAtk : 1), D = (d + ivD) * m * (shadow ? GO.BATTLE.shadowDef : 1);
    const H = Math.max(10, Math.floor((s + ivS) * m));
    return { lvl, cp: GO.cp(a, d, s, lvl, ivA, ivD, ivS), A, D, H, prod: A * D * H };
  }
  function renderPvp() {
    if (!PV || !DEX) { $('pvp-out').innerHTML = '<div class="empty">PvP data not loaded — run update-data.cmd.</div>'; return; }
    const cup = PV.cups.find(c => c.id === pvpOpt.cup) || PV.cups[0];
    const maxLvl = Math.min(cup.lvl || 51, pvpOpt.buddy ? 51 : 50);
    document.querySelectorAll('#pvp-opts [data-pvp]').forEach(i => { i.checked = !!pvpOpt[i.dataset.pvp]; });
    const megaBox = document.querySelector('#pvp-opts [data-pvp="megas"]');
    megaBox.disabled = !cup.megas;
    if (!cup.megas) megaBox.checked = false;
    megaBox.parentElement.title = cup.megas ? '' : 'Megas are not allowed in this league';
    // every allowed Pokémon at 0/0/0 (the score is measured against the best of these)
    const all = [], seenName = new Set();
    for (const sp of DEX.pokemon) {
      // one row per Pokémon (the game data can list one twice with different move lists)
      if (seenName.has(sp.n) || !cupAllows(cup, sp)) continue;
      seenName.add(sp.n);
      const r = capStats(sp.a, sp.df, sp.s, 0, 0, 0, cup.cp, maxLvl);
      if (r) all.push({ sp, name: sp.n, ...r });
    }
    all.sort((x, y) => y.prod - x.prod);
    // the league's spread of each stat, for "better than X%" and the Attack / Bulk ranks
    const asc = k => all.map(r => r[k]).sort((a, b) => a - b);
    for (const r of all) r.bulk = r.D * r.H;
    const spread = { A: asc('A'), D: asc('D'), H: asc('H'), bulk: asc('bulk'), prod: asc('prod') };
    const below = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; };
    const above = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return arr.length - lo; };
    const betterThan = (k, v) => Math.min(99, Math.round(100 * below(spread[k], v) / Math.max(1, all.length)));
    const rankBy = (k, v) => above(spread[k], v) + 1;
    const best = { prod: spread.prod.at(-1) || 1, A: spread.A.at(-1) || 1, bulk: spread.bulk.at(-1) || 1 };
    const sortKey = { overall: 'prod', atk: 'A', bulk: 'bulk' }[pvpOpt.sort] || 'prod';
    document.querySelectorAll('#pvp-sort button').forEach(b => b.classList.toggle('active', (b.dataset.sort || 'overall') === (pvpOpt.sort || 'overall')));
    let list = [...all].sort((x, y) => y[sortKey] - x[sortKey]);
    if (pvpOpt.mine) {
      list = [];
      for (const p of S.pokemon) {
        const sp = dexByName.get(p.name.toLowerCase());
        if (sp ? !cupAllows(cup, sp) : (p.mega && !(cup.megas && pvpOpt.megas)) || (cup.types && !p.types.some(t => cup.types.includes(t)))) continue;
        const r = capStats(p.atk, p.def, p.sta, p.ivA, p.ivD, p.ivS, cup.cp, maxLvl, p.shadow);
        if (r) list.push({ sp, name: (p.shadow ? 'Shadow ' : '') + p.name, mine: p, ...r, bulk: r.D * r.H });
      }
      list.sort((x, y) => y[sortKey] - x[sortKey]);
    }
    const find = $('pvp-find').value.trim().toLowerCase();
    const rows = list.map((r, i) => ({ ...r, rank: i + 1 }))
      .filter(r => !find || r.name.toLowerCase().includes(find) || pn(r.name).toLowerCase().includes(find));
    const w = cupWhen(cup);
    $('pvp-info').innerHTML = [
      cup.cp >= 9999 ? 'No CP cap' : `CP cap ${cup.cp}`,
      w.text && `<b>${esc(w.text)}</b>`,
      cup.types && `Types: ${cup.types.map(t => typeIcon(t) + esc(tyn(t))).join(', ')}`,
      cup.white && `Only ${cup.white.length} listed Pokémon`,
      cup.ban && `${cup.ban.length} banned`,
      cup.megas ? 'Megas allowed' : 'No Megas',
      cup.caught && 'Only Pokémon caught during the cup (not checked here)',
      `max level ${maxLvl}`,
    ].filter(Boolean).join(' · ');
    if (!rows.length) {
      $('pvp-out').innerHTML = `<div class="empty">${pvpOpt.mine ? 'None of your saved Pokémon can enter this league.' : 'No Pokémon found.'}</div>`;
      return;
    }
    const f1 = n => fmt(n, 1);
    const keyOf = r => (r.mine ? `m:${r.mine.id}` : r.sp.n);
    // "Why this rank?": each stat against the league, Attack / Bulk ranks and one plain sentence
    const why = r => {
      const aP = betterThan('A', r.A), dP = betterThan('D', r.D), hP = betterThan('H', r.H), bP = betterThan('bulk', r.bulk);
      const oRank = rankBy('prod', r.prod), oP = betterThan('prod', r.prod);
      const where = oP >= 90 ? 'ranks high' : oP >= 60 ? 'ranks fairly well' : oP >= 35 ? 'ranks in the middle' : 'ranks low';
      const capTxt = cup.cp >= 9999 ? '' : ` ${cup.cp} CP`;
      // the cap is reached when one more half level would go over it; otherwise it stops at the max level
      const reached = cup.cp < 9999 && r.lvl < maxLvl;
      let s = '';
      if (!reached && cup.cp < 9999) s = `Even at level ${r.lvl} it only reaches CP ${r.cp} (below the cap). `;
      if (!reached && bP >= 70 && aP <= 45) s += `Very bulky: Defense and HP are big (bulk better than ${bP}%)`;
      else if (!reached && aP < 40 && bP < 40) s += `Weak in both Attack (${aP}%) and bulk (${bP}%)`;
      else if (!reached) s += `Attack better than ${aP}%, bulk better than ${bP}%`;
      else if (aP >= 70 && bP <= 45) s += `High Attack (better than ${aP}%) uses up the${capTxt} early${cup.cp < 9999 ? ` (level ${r.lvl})` : ''}, leaving low Defense and HP`;
      else if (bP >= 70 && aP <= 45) s += `Low Attack lets it power up${cup.cp < 9999 ? ` to level ${r.lvl}` : ''} before reaching the cap, so its Defense and HP get big (bulk better than ${bP}%)`;
      else if (aP >= 60 && bP >= 60) s += `Strong in both Attack (${aP}%) and bulk (${bP}%)`;
      else if (aP < 40 && bP < 40) s += `Weak in both Attack (${aP}%) and bulk (${bP}%)`;
      else s += `Fairly balanced: Attack better than ${aP}%, bulk better than ${bP}%`;
      s += ` — this ranking favours bulky Pokémon, so it ${where} (#${oRank} of ${all.length}).`;
      const bar = (label, p, val) => `<div class="why-stat"><span>${label}</span><div class="ctr-bar"><span style="width:${Math.max(2, p)}%"></span></div>
        <span class="why-val">${val}</span><span class="why-p">${p >= 99 ? 'top of the league' : `better than ${p}%`}</span></div>`;
      return `<div class="pvp-why">
        ${bar('Attack', aP, f1(r.A))}${bar('Defense', dP, f1(r.D))}${bar('HP', hP, r.H)}
        <div class="why-ranks">Overall #${oRank} · Attack #${rankBy('A', r.A)} · Bulk (Def × HP) #${rankBy('bulk', r.bulk)} <span class="sub">of ${all.length}</span></div>
        <p class="why-text">${esc(s)}</p>
        <button type="button" class="ghost why-moves" data-look="${esc(r.sp ? r.sp.n : r.mine.name)}">Moves →</button></div>`;
    };
    const row = r => {
      const types = (r.sp ? r.sp.t : r.mine.types).filter(Boolean);
      const sub = r.mine
        ? `${r.mine.ivA}/${r.mine.ivD}/${r.mine.ivS} · ${r.mine.level > r.lvl ? `fits at Lv ${r.lvl} (CP ${r.cp}), <span class="bad">yours is Lv ${r.mine.level}: too high</span>` : `power up to Lv ${r.lvl} (CP ${r.cp})`}`
        : `Lv ${r.lvl} · CP ${r.cp}`;
      const score = Math.round(100 * r[sortKey] / best[sortKey]);
      const open = pvpOpen === keyOf(r);
      return `<div class="pvp-row${open ? ' open' : ''}" data-key="${esc(keyOf(r))}" title="Why this rank?">
        <span class="pvp-rank">${r.rank}</span>${monPic(r.sp, 'chip-pic')}
        <div class="pvp-main"><div class="pvp-name">${esc(pn(r.name))} ${types.map(typeIcon).join('')}</div>
          <div class="pvp-sub">${sub} · Atk ${f1(r.A)} · Def ${f1(r.D)} · HP ${r.H}</div></div>
        <div class="pvp-score"><b>${score}</b><div class="ctr-bar"><span style="width:${Math.min(100, score)}%"></span></div></div></div>
        ${open ? why(r) : ''}`;
    };
    const scoreName = { prod: 'stat product (Attack × Defense × HP)', A: 'Attack', bulk: 'bulk (Defense × HP)' }[sortKey];
    $('pvp-out').innerHTML = `<div class="pvp-list">${rows.slice(0, pvpShow).map(row).join('')}</div>
      ${rows.length > pvpShow ? `<button type="button" class="ghost" id="pvp-more">Show more (${rows.length - pvpShow} left)</button>` : ''}
      <ul class="hint move-key">${[
        `Score = ${scoreName} compared with the best Pokémon in this league (= 100). ${all.length} Pokémon can enter.`,
        'Tap a Pokémon to see why it ranks there.',
        pvpOpt.mine ? 'Your Pokémon use their own IVs; a Pokémon already above the level shown cannot be powered down.' : 'All with IVs 0/0/0 — better IVs move a Pokémon a little up or down.',
        'Why high-Attack Pokémon rank low: CP counts Attack fully but Defense and HP only partly (square root), so a high-Attack Pokémon reaches the cap at a lower level and ends up with less Defense and HP.',
        'Shadows: about the same stat product as normal (×1.2 Attack, ×0.83 Defense).',
        'Not counted: moves, typing and matchups — check PvPoke for full battle rankings.'].map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
  }
  let pvpOpen = null; // the row whose "Why this rank?" panel is open
  const savePvp = () => localStorage.setItem('pgr.pvp', JSON.stringify({ cup: pvpOpt.cup, mine: pvpOpt.mine, megas: pvpOpt.megas, buddy: pvpOpt.buddy, sort: pvpOpt.sort }));
  fillCupSelect();
  $('pvp-cup').addEventListener('change', () => { pvpOpt.cup = $('pvp-cup').value; pvpShow = 100; savePvp(); renderPvp(); });
  $('pvp-opts').addEventListener('change', e => {
    const k = e.target.dataset.pvp;
    if (!k) return;
    pvpOpt[k] = e.target.checked; pvpShow = 100; savePvp(); renderPvp();
  });
  $('pvp-find').addEventListener('input', () => renderPvp());
  $('pvp-out').addEventListener('click', e => {
    if (e.target.id === 'pvp-more') { pvpShow += 100; renderPvp(); return; }
    const mv = e.target.closest('.why-moves');
    if (mv) {
      $('mvl-name').value = pn(mv.dataset.look);
      showTab('moves');
      renderMoveLookup();
      window.scrollTo({ top: 0 });
      return;
    }
    const r = e.target.closest('.pvp-row');
    if (!r) return;
    pvpOpen = pvpOpen === r.dataset.key ? null : r.dataset.key;
    renderPvp();
  });
  $('pvp-sort').addEventListener('click', e => {
    const b = e.target.closest('button[data-sort]');
    if (!b) return;
    pvpOpt.sort = b.dataset.sort; savePvp(); renderPvp();
  });

  /* EN / ไทย switch: redraw everything that shows Pokémon, move or type names */
  function applyLangButton() {
    const b = $('btn-lang');
    if (!TH) { b.hidden = true; return; }
    b.textContent = isTh() ? 'EN' : 'ไทย';
    b.title = isTh() ? 'Show Pokémon and move names in English' : 'แสดงชื่อโปเกมอนและท่าเป็นภาษาไทย';
    document.documentElement.lang = isTh() ? 'th' : 'en';
  }
  // a name typed in one language, shown in the other
  function swapNameField(id) {
    const v = $(id).value.trim();
    if (!v) return;
    const sp = dexByName.get(v.toLowerCase());
    if (sp) { $(id).value = pn(sp.n); return; }
    const mids = moveByName.get(v.toLowerCase());
    if (mids) $(id).value = mvn(DEX.moves[mids[0]].name);
  }
  $('btn-lang').addEventListener('click', () => {
    lang = isTh() ? 'en' : 'th';
    localStorage.setItem('pgr.lang', lang);
    applyLangButton();
    fillSpeciesList(); fillMoveLookupList(); fillTypeSelects();
    swapNameField('mvl-name'); swapNameField('pk-name');
    renderAll();
    renderMoveLookup();
    renderScans();
    renderPvp();
    if (redrawResults && $('results').innerHTML) redrawResults();
    if (lastRank && $('rank-out').innerHTML) renderRank(lastRank);
  });
  applyLangButton();

  function renderAll() {
    fillMoveSelects();
    renderBossPicker();
    renderBossForm();
    renderMoves();
    renderPokemon();
    renderFightBar();
    renderTeam();
    renderSettings();
  }
  clearMoveForm();
  renderAll();
  clearPkForm();
  refreshLiveBosses();
})();
