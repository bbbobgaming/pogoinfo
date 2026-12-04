/* Raid battle engine: event-driven, millisecond timeline, Monte-Carlo over many battles.
   Each trainer fights their own copy of the boss's attacks (as in the game); boss HP is shared. */
const Sim = (() => {
  const B = GO.BATTLE;
  const BATTLES = 30;                         // battles per boss moveset
  const DODGE_DAMAGE_LEFT = 0.25;             // game: a successful dodge removes 75% of the damage
  const DODGE_MS = 500;                       // game: dodge takes 0.5 s
  const MEGA_BOOST = { same: 1.3, other: 1.1 }; // game master: MEGA_EVOLUTION_LEVEL effects
  const PARTY_POWER_ATTACKS = { 2: 18, 3: 9, 4: 6 }; // commonly reported; not in the game master

  const damage = (power, atk, def, mult) => Math.floor(0.5 * power * (atk / def) * mult) + 1;

  function timing(m) {
    const dur = Math.max(100, Math.round(m.duration * 1000));
    const hasWin = m.window !== undefined && m.window !== null && m.window !== '';
    const dws = hasWin ? Math.round(m.window * 1000) : Math.round(dur * (m.kind === 'fast' ? 0.6 : 0.75));
    return { dur, dws: Math.min(Math.max(0, dws), dur) };
  }

  function multiplier(move, atkTypes, defTypes, weather, extra) {
    let x = GO.effectiveness(move.type, defTypes);
    if (atkTypes.includes(move.type)) x *= B.stab;
    if ((GO.WEATHER[weather] || GO.WEATHER.none).types.includes(move.type)) x *= B.weatherBoost;
    return x * extra;
  }

  function attackerStats(p) {
    const cpm = GO.cpmAt(p.level);
    return {
      atk: (p.atk + p.ivA) * cpm * (p.shadow ? B.shadowAtk : 1),
      def: (p.def + p.ivD) * cpm * (p.shadow ? B.shadowDef : 1),
      hp: Math.max(10, Math.floor((p.sta + p.ivS) * cpm)),
    };
  }

  /* Build an immutable context: precomputed damage for every move pairing.
     opts: boss, team, moves, weather, friendship, relobbySec, dodge {on, pct}, partySize (0|2|3|4),
           megaSelfBoost, overrideHp, overrideTimeSec */
  function prepare(opts) {
    const { boss, team, moves, weather, friendship, relobbySec, overrideHp, overrideTimeSec } = opts;
    const mv = id => moves.find(m => m.id === id);
    const bossAtk = (boss.atk + 15) * boss.cpm;
    const bossDef = (boss.def + 15) * boss.cpm;
    const bossTypes = boss.types.filter(Boolean);

    const bFast = boss.fastMoves.map(mv).filter(Boolean);
    const bCharged = boss.chargedMoves.map(mv).filter(Boolean);
    if (!bFast.length || !bCharged.length) throw new Error('The boss needs at least one fast and one charged move.');
    if (!team.length) throw new Error('Pick at least one Pokémon for your team.');

    // Your own Mega (first one in the party) boosts your attacks; other players' Megas are ignored.
    const mega = team.find(p => p.mega);
    const megaTypes = mega ? mega.types.filter(Boolean) : [];
    const megaBoost = (p, move) => {
      if (!mega || (p === mega && !opts.megaSelfBoost)) return 1;
      return megaTypes.includes(move.type) ? MEGA_BOOST.same : MEGA_BOOST.other;
    };

    const attackers = team.map(p => {
      const st = attackerStats(p);
      const types = p.types.filter(Boolean);
      const f = mv(p.fast);
      const cs = (p.charged || []).map(mv).filter(Boolean);
      if (!f || !cs.length) throw new Error(`${p.name} needs a fast move and at least one charged move.`);
      const fm = multiplier(f, types, bossTypes, weather, friendship * megaBoost(p, f));
      const fast = { name: f.name, ...timing(f), gain: Math.abs(f.energy), dmg: damage(f.power, st.atk, bossDef, fm) };
      const charged = cs.map(c => {
        const m = multiplier(c, types, bossTypes, weather, friendship * megaBoost(p, c));
        return {
          name: c.name, ...timing(c), cost: Math.max(1, Math.abs(c.energy)),
          dmg: damage(c.power, st.atk, bossDef, m),
          dmgParty: damage(c.power, st.atk, bossDef, m * 2), // Party Power doubles a charged attack
        };
      }).sort((a, b) => b.dmg / b.dur - a.dmg / a.dur); // prefer best damage-per-second when affordable
      return { p, name: p.name, hp: st.hp, fast, charged, types, def: st.def };
    });

    const bossMove = m => ({
      name: m.name, ...timing(m), gain: Math.abs(m.energy), cost: Math.max(1, Math.abs(m.energy)),
      dmgTo: attackers.map(a => damage(m.power, bossAtk, a.def, multiplier(m, bossTypes, a.types, weather, 1))),
    });
    const bossFast = bFast.map(bossMove), bossCharged = bCharged.map(bossMove);
    const movesets = [];
    bossFast.forEach((f, fi) => bossCharged.forEach((c, ci) => movesets.push({ fi, ci, label: `${f.name} / ${c.name}` })));

    return {
      bossHp: overrideHp || boss.hp,
      timeLimitMs: (overrideTimeSec || boss.time) * 1000,
      relobbyMs: (relobbySec ?? 10) * 1000,
      dodgePct: opts.dodge && opts.dodge.on ? Math.min(1, Math.max(0, opts.dodge.pct / 100)) : 0,
      partyAttacks: PARTY_POWER_ATTACKS[opts.partySize] || 0,
      megaName: mega ? mega.name : null,
      attackers, bossFast, bossCharged, movesets,
    };
  }

  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const fmtT = ms => (ms / 1000).toFixed(1).padStart(6) + 's';

  /* One battle. moveset = {fi, ci} picks the boss moves; random if omitted. */
  function battle(ctx, nPlayers, log, moveset) {
    const { attackers, timeLimitMs, relobbyMs, dodgePct, partyAttacks } = ctx;
    const ms = moveset || pick(ctx.movesets);
    const bf = ctx.bossFast[ms.fi], bc = ctx.bossCharged[ms.ci];
    let bossHp = ctx.bossHp;
    const events = [];
    const trainers = [];

    for (let i = 0; i < nPlayers; i++) {
      trainers.push({
        party: attackers.map(a => ({ a, hp: a.hp, energy: 0 })),
        cur: 0, tok: 0, swapping: false, since: 0, deaths: 0, relobbies: 0, busyUntil: 0,
        bossEnergy: 0, bossCount: 0, partyMeter: 0, partyReady: false, dodges: 0, dodgeTries: 0,
        stats: attackers.map(() => ({ dmg: 0, activeMs: 0, faints: 0 })),
      });
      events.push({ t: 0, type: 'atk', p: i, tok: 0 });
      events.push({ t: 1000, type: 'boss', p: i });
    }

    const L = (p, t, msg) => { if (log && p === 0) log.push(`${fmtT(t)}  ${msg}`); };
    let now = 0, win = false;

    while (events.length) {
      let mi = 0;
      for (let i = 1; i < events.length; i++) if (events[i].t < events[mi].t) mi = i;
      const e = events.splice(mi, 1)[0];
      now = e.t;
      if (now > timeLimitMs) { now = timeLimitMs; break; }
      const tr = trainers[e.p];

      if (e.type === 'atk') {
        if (e.tok !== tr.tok) continue;
        if (tr.busyUntil > now) { events.push({ t: tr.busyUntil, type: 'atk', p: e.p, tok: tr.tok }); continue; } // dodging
        const slot = tr.party[tr.cur];
        const c = slot.a.charged.find(c => c.cost <= slot.energy);
        if (c) {
          slot.energy -= c.cost;
          const boosted = tr.partyReady;
          if (boosted) { tr.partyReady = false; tr.partyMeter = 0; }
          events.push({ t: now + c.dws, type: 'hit', p: e.p, tok: tr.tok, dmg: boosted ? c.dmgParty : c.dmg, gain: 0, name: c.name, charged: true, boosted });
          events.push({ t: now + c.dur, type: 'atk', p: e.p, tok: tr.tok });
        } else {
          const f = slot.a.fast;
          events.push({ t: now + f.dws, type: 'hit', p: e.p, tok: tr.tok, dmg: f.dmg, gain: f.gain, name: f.name });
          events.push({ t: now + f.dur, type: 'atk', p: e.p, tok: tr.tok });
        }
        if (partyAttacks && !tr.partyReady && ++tr.partyMeter >= partyAttacks) tr.partyReady = true;
      } else if (e.type === 'hit') {
        if (e.tok !== tr.tok) continue; // attacker fainted before the hit landed
        const slot = tr.party[tr.cur];
        bossHp -= e.dmg;
        tr.stats[tr.cur].dmg += e.dmg;
        slot.energy = Math.min(B.maxEnergy, slot.energy + e.gain);
        tr.bossEnergy = Math.min(B.maxEnergy, tr.bossEnergy + Math.ceil(e.dmg * B.energyPerHpLost));
        if (e.charged) L(e.p, now, `${slot.a.name} used ${e.name}${e.boosted ? ' with Party Power' : ''} for ${e.dmg} (boss HP ${Math.max(0, bossHp)})`);
        if (bossHp <= 0) { win = true; break; }
      } else if (e.type === 'boss') {
        tr.bossCount++;
        let m, charged = false;
        if (tr.bossCount > 2 && tr.bossEnergy >= bc.cost && Math.random() < 0.5) {
          m = bc; charged = true; tr.bossEnergy -= bc.cost;
        } else {
          m = bf; tr.bossEnergy = Math.min(B.maxEnergy, tr.bossEnergy + bf.gain);
        }
        events.push({ t: now + m.dws, type: 'bhit', p: e.p, m, charged });
        const next = tr.bossCount < 2 ? now + 1000 : now + m.dur + 1500 + Math.random() * 1000;
        events.push({ t: next, type: 'boss', p: e.p });
      } else if (e.type === 'bhit') {
        if (tr.swapping) continue;
        const slot = tr.party[tr.cur];
        let d = e.m.dmgTo[tr.cur];
        let dodged = false;
        if (e.charged && dodgePct) {
          tr.dodgeTries++;
          tr.busyUntil = Math.max(tr.busyUntil, now + DODGE_MS); // the dodge costs attack time either way
          if (Math.random() < dodgePct) { dodged = true; tr.dodges++; d = Math.max(1, Math.floor(d * DODGE_DAMAGE_LEFT)); }
        }
        slot.hp -= d;
        slot.energy = Math.min(B.maxEnergy, slot.energy + Math.ceil(d * B.energyPerHpLost));
        if (e.charged) L(e.p, now, `Boss used ${e.m.name}: ${slot.a.name} ${dodged ? 'dodged, took' : 'took'} ${d} (HP ${Math.max(0, slot.hp)}/${slot.a.hp})`);
        if (slot.hp <= 0) {
          tr.stats[tr.cur].activeMs += now - tr.since;
          tr.stats[tr.cur].faints++;
          tr.deaths++;
          tr.tok++;
          tr.swapping = true;
          L(e.p, now, `${slot.a.name} fainted`);
          let next = -1;
          for (let k = 1; k <= tr.party.length; k++) {
            const idx = (tr.cur + k) % tr.party.length;
            if (tr.party[idx].hp > 0) { next = idx; break; }
          }
          if (next >= 0) {
            tr.cur = next;
            events.push({ t: now + B.swapMs, type: 'enter', p: e.p, tok: tr.tok });
          } else {
            tr.relobbies++;
            tr.party.forEach(s => { s.hp = s.a.hp; s.energy = 0; });
            tr.cur = 0;
            L(e.p, now, `${tr.party.length === 1 ? 'Fainted — reviving and rejoining' : 'Whole team fainted — rejoining'} (${relobbyMs / 1000}s)`);
            events.push({ t: now + relobbyMs, type: 'enter', p: e.p, tok: tr.tok });
          }
        }
      } else if (e.type === 'enter') {
        if (e.tok !== tr.tok) continue;
        tr.swapping = false;
        tr.since = now;
        L(e.p, now, `${tr.party[tr.cur].a.name} enters battle`);
        events.push({ t: now, type: 'atk', p: e.p, tok: tr.tok });
      }
    }

    for (const tr of trainers) if (!tr.swapping) tr.stats[tr.cur].activeMs += now - tr.since;
    if (log) log.push(`${fmtT(now)}  ${win ? 'Boss defeated!' : 'Time is up — raid failed'}`);

    // Average per-trainer stats (all trainers use the same team)
    const slots = attackers.map((_, i) => {
      const s = { dmg: 0, activeMs: 0, faints: 0 };
      for (const tr of trainers) { s.dmg += tr.stats[i].dmg; s.activeMs += tr.stats[i].activeMs; s.faints += tr.stats[i].faints; }
      s.dmg /= nPlayers; s.activeMs /= nPlayers; s.faints /= nPlayers;
      return s;
    });
    const sum = k => trainers.reduce((a, t) => a + t[k], 0) / nPlayers;
    return {
      win, timeMs: now,
      deaths: sum('deaths'), relobbies: sum('relobbies'), dodges: sum('dodges'), dodgeTries: sum('dodgeTries'),
      dmgPct: Math.min(1, (ctx.bossHp - Math.max(0, bossHp)) / ctx.bossHp), // all players together
      moveset: ms.label,
      slots,
    };
  }

  function runMany(ctx, nPlayers, iterations = BATTLES, moveset) {
    const a = { wins: 0, winTimeMs: 0, deaths: 0, relobbies: 0, dodges: 0, dodgeTries: 0, pcts: [],
      slots: ctx.attackers.map(x => ({ name: x.name, dmg: 0, activeMs: 0, faints: 0 })) };
    for (let i = 0; i < iterations; i++) {
      const r = battle(ctx, nPlayers, null, moveset);
      if (r.win) { a.wins++; a.winTimeMs += r.timeMs; }
      for (const k of ['deaths', 'relobbies', 'dodges', 'dodgeTries']) a[k] += r[k];
      a.pcts.push(r.dmgPct);
      r.slots.forEach((s, k) => { a.slots[k].dmg += s.dmg; a.slots[k].activeMs += s.activeMs; a.slots[k].faints += s.faints; });
    }
    return {
      moveset: moveset ? moveset.label : 'random',
      battles: iterations,
      winRate: a.wins / iterations,
      avgWinTime: a.wins ? a.winTimeMs / a.wins / 1000 : null,
      avgDeaths: a.deaths / iterations,
      avgRelobbies: a.relobbies / iterations,
      dodgeRate: a.dodgeTries ? a.dodges / a.dodgeTries : null,
      dmg: { min: Math.min(...a.pcts), max: Math.max(...a.pcts), avg: a.pcts.reduce((x, y) => x + y, 0) / iterations },
      slots: a.slots.map(s => ({
        name: s.name,
        dmg: s.dmg / iterations,
        activeMs: s.activeMs / iterations,
        faints: s.faints / iterations,
      })),
    };
  }

  /* 30 battles for every boss moveset; overall = equal-weight average of the movesets. */
  function runAllMovesets(ctx, nPlayers, iterations = BATTLES) {
    const rows = ctx.movesets.map(ms => runMany(ctx, nPlayers, iterations, ms));
    const n = rows.length;
    const avg = f => rows.reduce((a, r) => a + f(r), 0) / n;
    const wins = rows.filter(r => r.avgWinTime != null);
    const overall = {
      winRate: avg(r => r.winRate),
      avgWinTime: wins.length ? wins.reduce((a, r) => a + r.avgWinTime * r.winRate, 0) / wins.reduce((a, r) => a + r.winRate, 0) : null,
      avgDeaths: avg(r => r.avgDeaths),
      avgRelobbies: avg(r => r.avgRelobbies),
      dodgeRate: rows[0].dodgeRate == null ? null : avg(r => r.dodgeRate || 0),
      dmg: { min: Math.min(...rows.map(r => r.dmg.min)), max: Math.max(...rows.map(r => r.dmg.max)), avg: avg(r => r.dmg.avg) },
      slots: ctx.attackers.map((x, i) => {
        const dmg = avg(r => r.slots[i].dmg), activeMs = avg(r => r.slots[i].activeMs);
        return { name: x.name, dmg, dps: activeMs ? dmg / (activeMs / 1000) : 0, faints: avg(r => r.slots[i].faints) };
      }),
    };
    const hardest = rows.reduce((w, r) => (r.winRate < w.winRate || (r.winRate === w.winRate && r.dmg.avg < w.dmg.avg) ? r : w), rows[0]);
    return { overall, rows, hardest, battles: iterations * n };
  }

  function sampleLog(ctx, nPlayers, moveset) {
    const log = [];
    const r = battle(ctx, nPlayers, log, moveset);
    log.unshift(`Boss moveset: ${r.moveset}   (log shows your battle only)`);
    return log;
  }

  /* Rank individual Pokémon: a team of six copies vs an endless boss for the time limit. */
  function rankOne(opts, iterations = BATTLES) {
    const ctx = prepare({ ...opts, overrideHp: 1e12 });
    const r = runMany(ctx, 1, iterations);
    const s = r.slots.reduce((a, x) => ({ dmg: a.dmg + x.dmg, faints: a.faints + x.faints, ms: a.ms + x.activeMs }), { dmg: 0, faints: 0, ms: 0 });
    const dps = s.ms ? s.dmg / (s.ms / 1000) : 0;
    const tdo = s.dmg / Math.max(1, s.faints);
    return { dps, tdo, score: Math.pow(dps ** 3 * tdo, 0.25) };
  }

  return { prepare, runMany, runAllMovesets, sampleLog, rankOne, attackerStats, BATTLES, PARTY_POWER_ATTACKS };
})();
