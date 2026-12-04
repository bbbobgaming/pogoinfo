/* Raid battle engine: event-driven, millisecond timeline, Monte-Carlo over many battles.
   Each trainer fights their own copy of the boss's attacks (as in the game); boss HP is shared. */
const Sim = (() => {
  const B = GO.BATTLE;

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

  /* Build an immutable context: precomputed damage for every move pairing. */
  function prepare({ boss, team, moves, weather, friendship, relobbySec, overrideHp, overrideTimeSec }) {
    const mv = id => moves.find(m => m.id === id);
    const bossAtk = (boss.atk + 15) * boss.cpm;
    const bossDef = (boss.def + 15) * boss.cpm;
    const bossTypes = boss.types.filter(Boolean);

    const bFast = boss.fastMoves.map(mv).filter(Boolean);
    const bCharged = boss.chargedMoves.map(mv).filter(Boolean);
    if (!bFast.length || !bCharged.length) throw new Error('The boss needs at least one fast and one charged move.');

    const attackers = team.map(p => {
      const st = attackerStats(p);
      const types = p.types.filter(Boolean);
      const f = mv(p.fast);
      const cs = (p.charged || []).map(mv).filter(Boolean);
      if (!f || !cs.length) throw new Error(`${p.name} needs a fast move and at least one charged move.`);
      const ft = timing(f);
      const fast = {
        name: f.name, ...ft, gain: Math.abs(f.energy),
        dmg: damage(f.power, st.atk, bossDef, multiplier(f, types, bossTypes, weather, friendship)),
      };
      const charged = cs.map(c => {
        const t = timing(c);
        return {
          name: c.name, ...t, cost: Math.max(1, Math.abs(c.energy)),
          dmg: damage(c.power, st.atk, bossDef, multiplier(c, types, bossTypes, weather, friendship)),
        };
      }).sort((a, b) => b.dmg / b.dur - a.dmg / a.dur); // prefer best damage-per-second when affordable
      return { p, name: p.name, hp: st.hp, fast, charged, types };
    });
    if (!attackers.length) throw new Error('Pick at least one Pokémon for your team.');

    // Boss move damage against each attacker
    const bossMove = m => {
      const t = timing(m);
      return {
        name: m.name, ...t, gain: Math.abs(m.energy), cost: Math.max(1, Math.abs(m.energy)),
        dmgTo: attackers.map(a => {
          const st = attackerStats(a.p);
          return damage(m.power, bossAtk, st.def, multiplier(m, bossTypes, a.types, weather, 1));
        }),
      };
    };

    return {
      bossHp: overrideHp || boss.hp,
      timeLimitMs: (overrideTimeSec || boss.time) * 1000,
      relobbyMs: (relobbySec ?? 10) * 1000,
      attackers,
      bossFast: bFast.map(bossMove),
      bossCharged: bCharged.map(bossMove),
    };
  }

  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const fmtT = ms => (ms / 1000).toFixed(1).padStart(6) + 's';

  function battle(ctx, nPlayers, log) {
    const { attackers, timeLimitMs, relobbyMs } = ctx;
    const bf = pick(ctx.bossFast), bc = pick(ctx.bossCharged);
    let bossHp = ctx.bossHp;
    const events = [];
    const trainers = [];

    for (let i = 0; i < nPlayers; i++) {
      trainers.push({
        party: attackers.map(a => ({ a, hp: a.hp, energy: 0 })),
        cur: 0, tok: 0, swapping: false, since: 0, deaths: 0, relobbies: 0,
        bossEnergy: 0, bossCount: 0,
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
        const slot = tr.party[tr.cur];
        const c = slot.a.charged.find(c => c.cost <= slot.energy);
        if (c) {
          slot.energy -= c.cost;
          events.push({ t: now + c.dws, type: 'hit', p: e.p, tok: tr.tok, dmg: c.dmg, gain: 0, name: c.name, charged: true });
          events.push({ t: now + c.dur, type: 'atk', p: e.p, tok: tr.tok });
        } else {
          const f = slot.a.fast;
          events.push({ t: now + f.dws, type: 'hit', p: e.p, tok: tr.tok, dmg: f.dmg, gain: f.gain, name: f.name });
          events.push({ t: now + f.dur, type: 'atk', p: e.p, tok: tr.tok });
        }
      } else if (e.type === 'hit') {
        if (e.tok !== tr.tok) continue; // attacker fainted before the hit landed
        const slot = tr.party[tr.cur];
        bossHp -= e.dmg;
        tr.stats[tr.cur].dmg += e.dmg;
        slot.energy = Math.min(B.maxEnergy, slot.energy + e.gain);
        tr.bossEnergy = Math.min(B.maxEnergy, tr.bossEnergy + Math.ceil(e.dmg * B.energyPerHpLost));
        if (e.charged) L(e.p, now, `${slot.a.name} used ${e.name} for ${e.dmg} (boss HP ${Math.max(0, bossHp)})`);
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
        const d = e.m.dmgTo[tr.cur];
        slot.hp -= d;
        slot.energy = Math.min(B.maxEnergy, slot.energy + Math.ceil(d * B.energyPerHpLost));
        if (e.charged) L(e.p, now, `Boss used ${e.m.name}: ${slot.a.name} took ${d} (HP ${Math.max(0, slot.hp)}/${slot.a.hp})`);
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
            L(e.p, now, `Whole team fainted — rejoining (${relobbyMs / 1000}s)`);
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
    return {
      win, timeMs: now,
      deaths: trainers.reduce((a, t) => a + t.deaths, 0) / nPlayers,
      relobbies: trainers.reduce((a, t) => a + t.relobbies, 0) / nPlayers,
      bossHpLeft: Math.max(0, bossHp),
      moveset: `${bf.name} / ${bc.name}`,
      slots,
    };
  }

  function runMany(ctx, nPlayers, iterations) {
    const agg = {
      iterations, wins: 0, winTimeMs: 0, deaths: 0, relobbies: 0, hpLeftOnLoss: 0, losses: 0,
      slots: ctx.attackers.map(a => ({ name: a.name, dmg: 0, activeMs: 0, faints: 0 })),
      movesets: {},
    };
    for (let i = 0; i < iterations; i++) {
      const r = battle(ctx, nPlayers);
      if (r.win) { agg.wins++; agg.winTimeMs += r.timeMs; } else { agg.losses++; agg.hpLeftOnLoss += r.bossHpLeft; }
      agg.deaths += r.deaths;
      agg.relobbies += r.relobbies;
      r.slots.forEach((s, k) => { agg.slots[k].dmg += s.dmg; agg.slots[k].activeMs += s.activeMs; agg.slots[k].faints += s.faints; });
      const ms = agg.movesets[r.moveset] || (agg.movesets[r.moveset] = { n: 0, wins: 0, winTimeMs: 0 });
      ms.n++; if (r.win) { ms.wins++; ms.winTimeMs += r.timeMs; }
    }
    return {
      winRate: agg.wins / iterations,
      avgWinTime: agg.wins ? agg.winTimeMs / agg.wins / 1000 : null,
      avgDeaths: agg.deaths / iterations,
      avgRelobbies: agg.relobbies / iterations,
      avgHpLeftPct: agg.losses ? agg.hpLeftOnLoss / agg.losses / ctx.bossHp : 0,
      slots: agg.slots.map(s => ({
        name: s.name,
        dmg: s.dmg / iterations,
        dps: s.activeMs ? s.dmg / (s.activeMs / 1000) : 0,
        faints: s.faints / iterations,
      })),
      movesets: Object.entries(agg.movesets).map(([k, v]) => ({
        moveset: k, n: v.n, winRate: v.wins / v.n, avgWinTime: v.wins ? v.winTimeMs / v.wins / 1000 : null,
      })),
    };
  }

  function sampleLog(ctx, nPlayers) {
    const log = [];
    const r = battle(ctx, nPlayers, log);
    log.unshift(`Boss moveset: ${r.moveset}   (log shows trainer #1 only)`);
    return log;
  }

  /* Rank individual Pokémon: a team of six copies vs an endless boss for the time limit. */
  function rankOne(opts, iterations = 40) {
    const ctx = prepare({ ...opts, overrideHp: 1e12 });
    const r = runMany(ctx, 1, iterations);
    const s = r.slots.reduce((a, x) => ({ dmg: a.dmg + x.dmg, faints: a.faints + x.faints, dps: a.dps + x.dps / r.slots.length }), { dmg: 0, faints: 0, dps: 0 });
    const tdo = s.dmg / Math.max(1, s.faints);
    return { dps: s.dps, tdo, score: Math.pow(s.dps ** 3 * tdo, 0.25) };
  }

  return { prepare, runMany, sampleLog, rankOne, attackerStats };
})();
