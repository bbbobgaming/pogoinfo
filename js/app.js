(() => {
  const STORE = 'pgr.state.v1';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
  const fmt = (n, d = 0) => (n == null || isNaN(n) ? '—' : n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (x, d = 0) => fmt(x * 100, d) + '%';
  const num = v => (v === '' || v == null ? NaN : Number(v));
  const typeBadge = t => (t ? `<span class="type t-${t}">${t}</span>` : '');
  const sleep = () => new Promise(r => setTimeout(r, 0));

  /* ---------- state ---------- */
  function defaultState() {
    return {
      moves: [], pokemon: [], team: [],
      boss: { name: '', types: ['', ''], atk: '', def: '', tier: 't5', hp: 15000, cpm: 0.79, time: 300, fastMoves: [], chargedMoves: [] },
      settings: { weather: 'none', friendship: 0, players: 1, iterations: 1000, relobby: 10 },
    };
  }
  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (s && Array.isArray(s.moves)) {
        const d = defaultState();
        return { ...d, ...s, boss: { ...d.boss, ...s.boss }, settings: { ...d.settings, ...s.settings } };
      }
    } catch (e) { /* ignore */ }
    return defaultState();
  }
  let S = loadState();
  const save = () => localStorage.setItem(STORE, JSON.stringify(S));
  const moveById = id => S.moves.find(m => m.id === id);
  const pkById = id => S.pokemon.find(p => p.id === id);
  const moveName = id => (moveById(id) || {}).name || '?';

  /* ---------- tabs ---------- */
  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
    if (name === 'sim') renderTeam();
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-goto]');
    if (a) { e.preventDefault(); showTab(a.dataset.goto); }
  });

  /* ---------- static selects ---------- */
  document.querySelectorAll('.type-select').forEach(sel => {
    sel.innerHTML = (sel.dataset.optional ? '<option value="">— none —</option>' : '<option value="">— choose —</option>') +
      GO.TYPES.map(t => `<option value="${t}">${cap(t)}</option>`).join('');
  });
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
    renderBossMoves();
    renderBossSummary();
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
        ? list.map(m => `<label><input type="checkbox" data-key="${key}" value="${m.id}" ${S.boss[key].includes(m.id) ? 'checked' : ''}> ${esc(m.name)} ${moveMeta(m)}</label>`).join('')
        : `<div class="empty">No ${kind} moves yet — <a href="#" data-goto="moves">add some</a>.</div>`;
    }
  }
  for (const [id, k] of Object.entries(bossFields)) {
    $(id).addEventListener('input', e => { S.boss[k] = id === 'boss-name' ? e.target.value : e.target.value; save(); renderBossSummary(); });
  }
  $('boss-type1').addEventListener('change', e => { S.boss.types[0] = e.target.value; save(); });
  $('boss-type2').addEventListener('change', e => { S.boss.types[1] = e.target.value; save(); });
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
    save();
  });

  /* ---------- BOSS PICKER (this month's bosses from data/bosses.js) ---------- */
  const BD = window.BOSS_DATA;
  const TIER_ORDER = ['t5', 'megaleg', 'elite', 'shadow5', 'mega', 't3', 'shadow3', 't1', 'shadow1'];
  const arr = x => (x == null ? [] : Array.isArray(x) ? x : [x]);
  const fmtDay = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  function bossStatus(b) {
    const now = new Date();
    const wins = arr(b.windows).map(w => ({ s: new Date(w.start), e: new Date(w.end) })).sort((x, y) => x.s - y.s);
    const live = wins.find(w => w.s <= now && w.e >= now);
    if (live) {
      // merge back-to-back windows so "until" shows the real last day
      let end = live.e;
      for (const w of wins) if (w.s - end <= 12 * 36e5 && w.e > end) end = w.e;
      return { group: 'now', label: `Now · until ${fmtDay(end)}`, sort: 0 };
    }
    const next = wins.find(w => w.s > now);
    if (next) return { group: 'later', label: `${fmtDay(next.s)} – ${fmtDay(next.e)}`, sort: next.s.getTime() };
    if (!wins.length && b.current) return { group: 'now', label: `In rotation (as of ${BD.generated.slice(0, 10)})`, sort: 0 };
    return { group: 'ended', label: 'Ended', sort: Infinity };
  }

  function renderBossPicker() {
    if (!BD || !Array.isArray(BD.bosses)) {
      $('boss-picker').innerHTML = '<div class="empty">No boss data found. Double-click <b>update-bosses.cmd</b> in the app folder, then reload this page.</div>';
      $('boss-data-info').textContent = '';
      return;
    }
    const q = $('boss-search').value.trim().toLowerCase();
    const filter = $('boss-filter').value;
    const list = BD.bosses.map((b, i) => ({ b, i, st: bossStatus(b) }))
      .filter(x => x.st.group !== 'ended')
      .filter(x => filter === 'all' || x.st.group === filter)
      .filter(x => !q || x.b.name.toLowerCase().includes(q) || arr(x.b.types).some(t => t.includes(q)));
    const groups = [['now', 'Available now'], ['later', 'Coming later this month']];
    const html = groups.map(([g, title]) => {
      const items = list.filter(x => x.st.group === g)
        .sort((x, y) => x.st.sort - y.st.sort || TIER_ORDER.indexOf(x.b.tier) - TIER_ORDER.indexOf(y.b.tier) || x.b.name.localeCompare(y.b.name));
      if (!items.length) return '';
      return `<h3>${title}</h3><div class="boss-grid">${items.map(({ b, i, st }) => `
        <button class="boss-card ${S.boss.name === b.name ? 'selected' : ''}" data-boss="${i}">
          <span class="tier-tag">${esc((GO.TIERS[b.tier] || {}).label || b.tier)}</span>
          <span class="bname">${esc(b.name)}</span>
          <span>${arr(b.types).map(typeBadge).join('')}</span>
          <span class="bmeta">${esc(st.label)}</span>
        </button>`).join('')}</div>`;
    }).join('');
    $('boss-picker').innerHTML = html || '<div class="empty">No bosses match.</div>';
    const ageDays = Math.floor((Date.now() - new Date(BD.generated.replace(' ', 'T'))) / 864e5);
    $('boss-data-info').innerHTML = `Boss list updated ${esc(BD.generated)}${ageDays > 0 ? ` (${ageDays} day${ageDays > 1 ? 's' : ''} ago)` : ''}.
      Double-click <b>update-bosses.cmd</b> to refresh it when the rotation changes. ${esc(BD.source || '')}`;
  }

  function applyBoss(b) {
    const ids = { fast: [], charged: [] };
    for (const m of [...arr(b.fastMoves), ...arr(b.chargedMoves)]) {
      let mine = S.moves.find(x => x.kind === m.kind && x.name.toLowerCase() === m.name.toLowerCase());
      if (!mine) {
        mine = { id: uid(), name: m.name, type: m.type, kind: m.kind, power: m.power, energy: m.energy, duration: m.duration, window: m.window };
        S.moves.push(mine);
      }
      ids[m.kind].push(mine.id);
    }
    const t = GO.TIERS[b.tier] || GO.TIERS.t5;
    const types = arr(b.types);
    S.boss = {
      name: b.name, types: [types[0] || '', types[1] || ''], atk: b.atk, def: b.def,
      tier: GO.TIERS[b.tier] ? b.tier : 'custom', hp: t.hp, cpm: t.cpm, time: t.time,
      fastMoves: ids.fast, chargedMoves: ids.charged,
    };
    save();
    renderAll();
  }

  $('boss-picker').addEventListener('click', e => {
    const card = e.target.closest('[data-boss]');
    if (card) applyBoss(BD.bosses[+card.dataset.boss]);
  });
  $('boss-search').addEventListener('input', renderBossPicker);
  $('boss-filter').addEventListener('change', renderBossPicker);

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

  function usageCount(id) {
    return S.pokemon.filter(p => p.fast === id || (p.charged || []).includes(id)).length +
      (S.boss.fastMoves.includes(id) || S.boss.chargedMoves.includes(id) ? 1 : 0);
  }
  function renderMoves() {
    $('mv-count').textContent = `(${S.moves.length})`;
    if (!S.moves.length) { $('mv-list').innerHTML = '<div class="empty">No moves yet. Add the moves your Pokémon and the boss use.</div>'; return; }
    const sorted = [...S.moves].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'fast' ? -1 : 1));
    $('mv-list').innerHTML = `<table><thead><tr>
      <th>Name</th><th>Type</th><th>Kind</th><th class="num">Power</th><th class="num">Energy</th>
      <th class="num">Duration</th><th class="num">Delay</th><th class="num">Power/s</th><th class="num">Used by</th><th></th></tr></thead><tbody>
      ${sorted.map(m => `<tr>
        <td>${esc(m.name)}</td><td>${typeBadge(m.type)}</td><td>${m.kind === 'fast' ? 'Fast' : 'Charged'}</td>
        <td class="num">${m.power}</td><td class="num">${m.kind === 'fast' ? '+' : '−'}${m.energy}</td>
        <td class="num">${m.duration}s</td><td class="num">${m.window != null ? m.window + 's' : 'auto'}</td>
        <td class="num">${fmt(m.power / m.duration, 1)}</td><td class="num">${usageCount(m.id)}</td>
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
  function fillMoveSelects() {
    const opts = (kind, empty) => `<option value="">${empty}</option>` +
      S.moves.filter(m => m.kind === kind).sort((a, b) => a.name.localeCompare(b.name))
        .map(m => `<option value="${m.id}">${esc(m.name)} (${cap(m.type)})</option>`).join('');
    for (const [id, kind, empty] of [['pk-fast', 'fast', '— choose —'], ['pk-charged1', 'charged', '— choose —'], ['pk-charged2', 'charged', '— none —']]) {
      const v = $(id).value;
      $(id).innerHTML = opts(kind, empty);
      $(id).value = v;
    }
  }
  function readPkForm() {
    return {
      name: $('pk-name').value.trim(), types: [$('pk-type1').value, $('pk-type2').value],
      atk: num($('pk-atk').value), def: num($('pk-def').value), sta: num($('pk-sta').value),
      level: num($('pk-level').value), ivA: num($('pk-iva').value), ivD: num($('pk-ivd').value), ivS: num($('pk-ivs').value),
      fast: $('pk-fast').value, charged: [$('pk-charged1').value, $('pk-charged2').value].filter(Boolean),
      shadow: $('pk-shadow').checked,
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
    $('pk-form-title').textContent = 'Add Pokémon';
    $('pk-save').textContent = 'Add Pokémon';
    $('pk-cancel').hidden = true;
    updatePkPreview();
  }
  function editPk(id, asCopy) {
    const p = pkById(id);
    if (!p) return;
    editingPk = asCopy ? null : id;
    $('pk-name').value = p.name; $('pk-type1').value = p.types[0] || ''; $('pk-type2').value = p.types[1] || '';
    $('pk-atk').value = p.atk; $('pk-def').value = p.def; $('pk-sta').value = p.sta;
    $('pk-level').value = p.level; $('pk-iva').value = p.ivA; $('pk-ivd').value = p.ivD; $('pk-ivs').value = p.ivS;
    $('pk-fast').value = p.fast || ''; $('pk-charged1').value = p.charged[0] || ''; $('pk-charged2').value = p.charged[1] || '';
    $('pk-shadow').checked = !!p.shadow;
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
    if (editingPk) Object.assign(pkById(editingPk), p);
    else S.pokemon.push({ id: uid(), ...p });
    save(); clearPkForm(); renderAll();
  });

  function pkLabel(p) {
    return `${p.shadow ? 'Shadow ' : ''}${p.name}`;
  }
  function pkMoves(p) { return `${esc(moveName(p.fast))} / ${p.charged.map(c => esc(moveName(c))).join(', ')}`; }
  function renderPokemon() {
    $('pk-count').textContent = `(${S.pokemon.length})`;
    if (!S.pokemon.length) { $('pk-list').innerHTML = '<div class="empty">No Pokémon yet. Add the Pokémon you plan to raid with (create their moves in the Moves tab first).</div>'; return; }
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
      S.team = S.team.map(t => (t === id ? '' : t));
      save(); renderAll();
    }
  });

  /* ---------- SIMULATE ---------- */
  function renderTeam() {
    const team = S.team.slice(0, 6);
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
    save();
  });
  $('btn-clear-team').addEventListener('click', () => { S.team = []; save(); renderTeam(); });

  function renderSettings() {
    const s = S.settings;
    $('set-weather').value = s.weather; $('set-friend').value = s.friendship;
    $('set-players').value = s.players; $('set-iter').value = s.iterations; $('set-relobby').value = s.relobby;
  }
  for (const [id, k, isNum] of [['set-weather', 'weather'], ['set-friend', 'friendship', 1], ['set-players', 'players', 1], ['set-iter', 'iterations', 1], ['set-relobby', 'relobby', 1]]) {
    $(id).addEventListener('change', e => { S.settings[k] = isNum ? num(e.target.value) : e.target.value; save(); });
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
    const players = Math.min(20, Math.max(1, Math.round(num(s.players)) || 1));
    return {
      boss: bossForSim(), team, moves: S.moves, weather: s.weather,
      friendship: GO.FRIENDSHIP[s.friendship]?.mult || 1, relobbySec: isNaN(num(s.relobby)) ? 10 : num(s.relobby),
      players, iterations: Math.min(20000, Math.max(10, Math.round(num(s.iterations)) || 1000)),
    };
  }
  function currentTeam() {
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

  $('btn-run').addEventListener('click', () => withBusy(async () => {
    const team = currentTeam();
    const opts = simOptions(team);
    const ctx = Sim.prepare(opts);
    const r = Sim.runMany(ctx, opts.players, opts.iterations);
    const log = Sim.sampleLog(ctx, opts.players);
    renderResults(r, ctx, opts, log);
  }));

  function renderResults(r, ctx, opts, log) {
    const totalDmg = r.slots.reduce((a, s) => a + s.dmg, 0) || 1;
    const b = opts.boss;
    const sub = `${esc(b.name)} · ${opts.players} player${opts.players > 1 ? 's' : ''} · ${GO.WEATHER[opts.weather].label} · ${fmt(opts.iterations)} battles`;
    let html = `<div class="card"><h2>Results <span class="count">${sub}</span></h2>
      <div class="stats">
        <div class="stat"><div class="label">Win rate</div><div class="value ${rateClass(r.winRate)}">${pct(r.winRate, 1)}</div></div>
        <div class="stat"><div class="label">Avg time to win</div><div class="value">${r.avgWinTime != null ? fmt(r.avgWinTime, 1) + 's' : '—'}</div>
          <div class="sub">of ${fmt(b.time)}s</div></div>
        <div class="stat"><div class="label">Pokémon fainted / player</div><div class="value">${fmt(r.avgDeaths, 1)}</div>
          <div class="sub">${fmt(r.avgRelobbies, 2)} rejoins per battle</div></div>
        <div class="stat"><div class="label">Boss HP left when lost</div><div class="value">${r.winRate < 1 ? pct(r.avgHpLeftPct, 0) : '—'}</div></div>
      </div>
      <h3>Your party (per player, average per battle)</h3>
      <table><thead><tr><th>Pokémon</th><th>Moves</th><th class="num">Fast dmg</th><th class="num">Charged dmg</th>
        <th class="num">Damage dealt</th><th>Share</th><th class="num">DPS</th><th class="num">Faints</th></tr></thead><tbody>
      ${r.slots.map((s, i) => {
        const a = ctx.attackers[i];
        return `<tr><td><b>${esc(pkLabel(a.p))}</b></td><td>${pkMoves(a.p)}</td>
          <td class="num">${a.fast.dmg}</td><td class="num">${a.charged.map(c => c.dmg).join(' / ')}</td>
          <td class="num">${fmt(s.dmg)}</td><td><div class="bar"><div style="width:${(s.dmg / totalDmg * 100).toFixed(1)}%"></div></div></td>
          <td class="num">${fmt(s.dps, 1)}</td><td class="num">${fmt(s.faints, 2)}</td></tr>`;
      }).join('')}
      </tbody></table>`;
    if (r.movesets.length > 1) {
      html += `<h3>By boss moveset</h3><table><thead><tr><th>Boss moveset</th><th class="num">Battles</th><th>Win rate</th><th class="num">Avg time to win</th></tr></thead><tbody>
        ${r.movesets.sort((x, y) => x.winRate - y.winRate).map(m => `<tr><td>${esc(m.moveset)}</td><td class="num">${m.n}</td>
          <td><span class="${rateClass(m.winRate)}">${pct(m.winRate, 1)}</span></td><td class="num">${m.avgWinTime != null ? fmt(m.avgWinTime, 1) + 's' : '—'}</td></tr>`).join('')}
        </tbody></table>`;
    }
    html += `<details><summary>Sample battle log</summary><pre class="log">${esc(log.join('\n'))}</pre></details></div>`;
    $('results').innerHTML = html;
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  $('btn-players').addEventListener('click', () => withBusy(async () => {
    const team = currentTeam();
    const opts = simOptions(team);
    const ctx = Sim.prepare(opts);
    const iters = Math.min(opts.iterations, 300);
    const rows = [];
    let streak = 0;
    for (let n = 1; n <= 20; n++) {
      const r = Sim.runMany(ctx, n, iters);
      rows.push({ n, ...r });
      $('results').innerHTML = `<div class="card"><h2>How many players?</h2><p class="hint">Simulating ${n} player${n > 1 ? 's' : ''}…</p></div>`;
      await sleep();
      streak = r.winRate >= 0.99 ? streak + 1 : 0;
      if (streak >= 2) break;
    }
    const firstAt = t => (rows.find(r => r.winRate >= t) || {}).n;
    const n50 = firstAt(0.5), n90 = firstAt(0.9);
    $('results').innerHTML = `<div class="card"><h2>How many players? <span class="count">${esc(opts.boss.name)} · everyone uses your party · ${iters} battles each</span></h2>
      <div class="stats">
        <div class="stat"><div class="label">Recommended (≥90% win)</div><div class="value good">${n90 ?? '20+'}</div></div>
        <div class="stat"><div class="label">Coin flip (≥50% win)</div><div class="value warn">${n50 ?? '20+'}</div></div>
      </div>
      <table><thead><tr><th class="num">Players</th><th>Win rate</th><th class="num"></th><th class="num">Avg time to win</th><th class="num">Faints / player</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="num">${r.n}</td>
        <td style="width:45%"><div class="bar"><div class="${rateClass(r.winRate)}" style="width:${(r.winRate * 100).toFixed(1)}%"></div></div></td>
        <td class="num">${pct(r.winRate, 0)}</td><td class="num">${r.avgWinTime != null ? fmt(r.avgWinTime, 1) + 's' : '—'}</td>
        <td class="num">${fmt(r.avgDeaths, 1)}</td></tr>`).join('')}
      </tbody></table></div>`;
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
  function renderRank(list) {
    const best = list[0]?.score || 1;
    $('rank-out').innerHTML = `<h3>My Pokémon ranked vs ${esc(S.boss.name || 'boss')}</h3>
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
    const slot = team.indexOf('');
    if (slot < 0) { alert('Your party is full — clear a slot first.'); return; }
    team[slot] = id;
    S.team = team; save(); renderTeam();
  });
  $('btn-rank').addEventListener('click', () => withBusy(async () => renderRank(await rankAll())));
  $('btn-autopick').addEventListener('click', () => withBusy(async () => {
    const list = await rankAll();
    S.team = list.slice(0, 6).map(x => x.p.id);
    save(); renderTeam(); renderRank(list);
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
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.moves) || !Array.isArray(data.pokemon)) throw new Error('Not a Raid Simulator export file.');
      if (!confirm('Replace everything with the imported data?')) return;
      const d = defaultState();
      S = { ...d, ...data, boss: { ...d.boss, ...data.boss }, settings: { ...d.settings, ...data.settings } };
      save(); renderAll();
    } catch (err) { alert('Import failed: ' + err.message); }
  });
  $('btn-reset').addEventListener('click', () => {
    if (!confirm('Delete your boss, Pokémon and moves? (Export first if you want a backup.)')) return;
    S = defaultState(); save(); clearPkForm(); clearMoveForm(); $('results').innerHTML = ''; $('rank-out').innerHTML = ''; renderAll();
  });
  $('btn-example').addEventListener('click', () => {
    if ((S.moves.length || S.pokemon.length) && !confirm('Replace your current data with the Groudon example?')) return;
    S = exampleState(); save(); clearPkForm(); clearMoveForm(); $('results').innerHTML = ''; $('rank-out').innerHTML = ''; renderAll();
  });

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
    s.settings.players = 2;
    return s;
  }

  /* ---------- init ---------- */
  function renderAll() {
    fillMoveSelects();
    renderBossPicker();
    renderBossForm();
    renderMoves();
    renderPokemon();
    renderTeam();
    renderSettings();
  }
  clearMoveForm();
  renderAll();
  clearPkForm();
})();
