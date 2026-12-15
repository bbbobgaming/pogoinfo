/* Live raid list: every time the page opens, read the current raid bosses straight from Leek Duck
   (via ScrapedDuck) plus the event dates, and build the same data that tools/update-data.ps1 saves in
   data/bosses.js. Stats and moves come from data/pokedex.js. If anything fails, the saved list is used. */
window.LiveBosses = (() => {
  const RAIDS_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/raids.json';
  const EVENTS_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json';
  const CACHE_KEY = 'pgr.bosses.live';
  const DAYS_AHEAD = 35;
  const RECENT_DAYS = 14;
  const PAGE_TYPES = ['event', 'community-day', 'pokemon-go-tour', 'raid-day', 'season', 'choose-your-path'];
  const REGIONS = { Alolan: 'Alola', Galarian: 'Galarian', Hisuian: 'Hisuian', Paldean: 'Paldea' };
  const STAR_WORDS = { One: '1', Two: '2', Three: '3', Four: '4', Five: '5', Six: '6' };

  const DEX = window.POKEDEX;
  const byName = new Map(DEX ? DEX.pokemon.map(p => [p.n.toLowerCase(), p]) : []);

  async function getJson(url, ms = 15000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-cache' });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return url.endsWith('.json') ? await r.json() : await r.text();
    } finally { clearTimeout(t); }
  }

  /* ---- Name → Pokédex entry ("Shadow Lapras", "Alolan Diglett", "Frillish (Female)", "Holiday Wooloo") ---- */
  const baseEntry = base => byName.get(base.toLowerCase()) ||
    DEX.pokemon.find(p => !p.mega && p.b.toLowerCase() === base.toLowerCase());
  function findSpecies(s) {
    const exact = byName.get(s.toLowerCase());
    if (exact) return exact;
    // form words from "(Origin Forme)" / "(Blaze Breed)" and a region adjective ("Paldean")
    const formWords = [];
    const m = s.match(/^(.+?)\s*\((.+)\)\s*$/);
    if (m) { s = m[1]; formWords.push(...m[2].replace(/\s*(Forme?|Breed|Style|Cloak)$/i, '').toLowerCase().split(/\s+/)); }
    for (const [adj, word] of Object.entries(REGIONS)) {
      const r = s.match(new RegExp(`^${adj}\\s+(.+)$`, 'i'));
      if (r) { s = r[1]; formWords.push(word.toLowerCase()); }
    }
    // costume names: drop leading words until a species matches
    const words = s.split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      const base = words.slice(i).join(' ');
      const b = baseEntry(base);
      if (!b) continue;
      if (formWords.length) {
        // the form entry whose name in brackets contains the most of the form words
        let best = null, bestScore = 0;
        for (const p of DEX.pokemon) {
          if (p.mega || p.b !== b.b) continue;
          const inner = (p.n.match(/\((.+)\)/) || [, ''])[1].toLowerCase();
          const score = formWords.filter(w => inner.includes(w)).length;
          if (score > bestScore) { best = p; bestScore = score; }
        }
        if (best) return best;
      }
      return b;
    }
    return null;
  }

  function resolveBoss(name) {
    let s = name.trim(), shadow = false;
    const sh = s.match(/^Shadow\s+(.+)$/i);
    if (sh) { shadow = true; s = sh[1]; }
    const sp = findSpecies(s);
    if (!sp) return null;
    // raid bosses use the normal move pool: no elite/legacy moves, no Return
    const bad = new Set([...(sp.x || []), 'RETURN']);
    // a Mega's own "+" move (TEMP_EVOLUTION_...) is left out like legacy moves: not known to be used by raid bosses
    const moves = ids => ids.filter(id => !bad.has(id) && !id.startsWith('TEMP_EVOLUTION_') && DEX.moves[id] && DEX.moves[id].power != null).map(id => ({ ...DEX.moves[id] }));
    return {
      name, shadow, legendary: !!sp.l, mega: !!sp.mega, types: [...sp.t], atk: sp.a, def: sp.df, sta: sp.s,
      fastMoves: moves(sp.f), chargedMoves: moves(sp.c), image: null,
    };
  }

  function tierFor(label, b) {
    const mega = /Mega|Primal/i.test(label) || b.mega;
    if (/Elite/i.test(label)) return 'elite';
    if (mega) return b.legendary ? 'megaleg' : 'mega';
    const m = label.match(/(\d)-Star/i);
    const star = m ? +m[1] : /5-star|Legendary/i.test(label) ? 5 : b.legendary ? 5 : 3;
    const t = star <= 2 ? '1' : star <= 4 ? '3' : '5';
    return b.shadow ? `shadow${t}` : `t${t}`;
  }

  /* ---- Leek Duck event page: the "Raids" section lists bosses under headings like "Three-Star Raids" ---- */
  function parseEventPage(html) {
    const out = [];
    const i = html.indexOf('id="raids"');
    if (i < 0) return out;
    let section = html.slice(i);
    const stop = section.indexOf('<h2', 10);
    if (stop > 0) section = section.slice(0, stop);
    const decode = t => { const el = document.createElement('textarea'); el.innerHTML = t; return el.value.trim(); };
    for (const chunk of section.split('<h3')) {
      const h = chunk.match(/^[^>]*>([^<]+)<\/h3>/);
      if (!h) continue;
      let heading = decode(h[1]);
      for (const [w, n] of Object.entries(STAR_WORDS)) heading = heading.replace(new RegExp(`\\b${w}-Star`, 'g'), `${n}-Star`);
      for (const item of chunk.split('<li class="pkmn-list-item"').slice(1)) {
        const n = item.match(/<div class="pkmn-name">([^<]+)<\/div>/);
        if (!n) continue;
        const img = item.match(/<img src="([^"]*pokemon_icons[^"]*)"/);
        out.push({ name: decode(n[1]), heading, image: img ? img[1] : null });
      }
    }
    return out;
  }

  async function build() {
    if (!DEX) throw new Error('Pokémon lookup file (data/pokedex.js) is missing');
    const [raids, events] = await Promise.all([getJson(RAIDS_URL), getJson(EVENTS_URL).catch(() => [])]);
    if (!Array.isArray(raids) || !raids.length) throw new Error('empty raid list');
    const now = new Date(), until = new Date(now.getTime() + DAYS_AHEAD * 864e5);
    const bosses = new Map();
    const missing = [];
    const since = new Date(now.getTime() - RECENT_DAYS * 864e5);
    // events from the last two weeks are read too, so a boss whose raid dates are over can be recognised
    const inRange = e => e.start && e.end && new Date(e.end) >= since && new Date(e.start) <= until;
    const runningNow = e => new Date(e.start) <= now && new Date(e.end) >= now;

    function addBoss(name, label, start, end, current, forceShadow, image) {
      name = name.replace(/\s*\(Male\)\s*$/, '').trim(); // "Frillish (Male)" is the same boss as "Frillish"
      const b = resolveBoss(name);
      if (!b) { if (current) missing.push(name); return; }
      if (forceShadow && !b.shadow) { b.shadow = true; b.name = `Shadow ${b.name}`; }
      const tier = tierFor(label, b);
      const key = `${b.name}|${tier}`;
      if (!bosses.has(key)) {
        if (!current) return; // only current bosses are listed; other events just add dates
        Object.assign(b, { tier, current: false, windows: [] });
        bosses.set(key, b);
      }
      const x = bosses.get(key);
      if (current) x.current = true;
      if (image && !x.image) x.image = image; // a link to Leek Duck's picture, nothing is stored
      if (start) x.windows.push({ start, end });
    }

    for (const r of raids) addBoss(r.name, r.tier || '', null, null, true, false, r.image);
    for (const e of events) {
      const rb = e.extraData && e.extraData.raidbattles;
      if (e.eventType !== 'raid-battles' || !rb || !inRange(e)) continue;
      // a raid event running right now makes its bosses current, even before Leek Duck's raid page shows them
      for (const b of rb.bosses || []) addBoss(b.name, e.name, e.start, e.end, runningNow(e), /Shadow/i.test(e.name), b.image);
    }
    const pages = events.filter(e => PAGE_TYPES.includes(e.eventType) && e.link && inRange(e));
    const results = await Promise.allSettled(pages.map(e => getJson(e.link, 12000)));
    results.forEach((res, i) => {
      if (res.status !== 'fulfilled') return;
      const e = pages[i];
      for (const it of parseEventPage(res.value)) addBoss(it.name, it.heading, e.start, e.end, false, /Shadow/i.test(it.heading), it.image);
    });
    // current bosses with no dates (often lesser Shadow raids) rotate with the current Shadow raid event
    const shadowEvent = events.find(e => e.eventType === 'raid-battles' && /Shadow/i.test(e.name) && e.start && e.end &&
      new Date(e.start) <= now && new Date(e.end) >= now);
    for (const b of bosses.values()) {
      if (!b.windows.length && b.current && b.shadow && shadowEvent) b.windows.push({ start: shadowEvent.start, end: shadowEvent.end, estimated: true });
    }
    // a boss whose announced raid dates are all over has rotated out, even if the raid page still lists it
    const rotatedOut = [];
    for (const [key, b] of bosses) {
      if (b.windows.length && b.windows.every(w => new Date(w.end) < now)) { rotatedOut.push(b.name); bosses.delete(key); }
    }
    const pad = n => String(n).padStart(2, '0');
    return {
      generated: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
      source: 'Raid list, dates and pictures: Leek Duck (via ScrapedDuck and its event pages). Stats and moves: game master (alexelgt copy).',
      bosses: [...bosses.values()], live: true, fetchedAt: now.getTime(), missing, rotatedOut,
    };
  }

  function cached() {
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY)); return c && Array.isArray(c.bosses) ? c : null; } catch (e) { return null; }
  }
  async function refresh() {
    const data = await build();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) { /* storage full: still use it */ }
    return data;
  }
  return { refresh, cached, resolveBoss, parseEventPage };
})();
