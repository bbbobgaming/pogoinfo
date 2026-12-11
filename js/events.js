/* Events tab: a short list of current and upcoming Pokémon GO events from Leek Duck (via ScrapedDuck).
   Each card links to the event's page on Leek Duck for the details. Raid boss events are left out
   (they are in the Raid Boss tab). The last list that loaded is saved in the browser, so it still
   shows offline; events whose end time has passed are then marked "Ended". */
(() => {
  const EVENTS_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json';
  const CACHE_KEY = 'pgr.events.v1';
  const DAYS_AHEAD = 21;
  const SKIP_TYPES = ['raid-battles'];
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let list = null;      // events shown: [{name, type, link, image, start, end}]
  let state = 'loading'; // loading | live | saved | failed
  let savedAt = null;

  function keep(raw) {
    return raw.filter(e => e.start && e.end && e.link && !SKIP_TYPES.includes(e.eventType))
      .map(e => ({ name: e.name, type: e.heading || e.eventType, link: e.link, image: e.image, start: e.start, end: e.end }));
  }
  function loadSaved() {
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY)); return c && Array.isArray(c.events) ? c : null; } catch (e) { return null; }
  }

  const day = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const time = d => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  function status(e, now) {
    const s = new Date(e.start), en = new Date(e.end);
    if (en < now) return { st: 'ended', label: `Ended ${day(en)}` };
    if (s <= now) return { st: 'now', label: `Now · until ${day(en)} ${time(en)}` };
    return { st: 'soon', label: sameDay(s, en) ? `${day(s)} ${time(s)} – ${time(en)}` : `${day(s)} ${time(s)} – ${day(en)} ${time(en)}` };
  }

  function render() {
    const grid = $('events-grid'), info = $('events-info');
    if (!grid) return;
    const now = new Date(), until = new Date(now.getTime() + DAYS_AHEAD * 864e5);
    const order = { now: 0, soon: 1, ended: 2 };
    const items = (list || []).map(e => ({ e, ...status(e, now) }))
      // a fresh live list only needs what is on now or coming; a saved copy also shows what has ended since
      .filter(x => new Date(x.e.start) <= until && (x.st !== 'ended' || state !== 'live'))
      .sort((a, b) => order[a.st] - order[b.st] || (a.st === 'now' ? new Date(a.e.end) - new Date(b.e.end) : new Date(a.e.start) - new Date(b.e.start)));
    grid.innerHTML = items.length ? `<div class="boss-grid">${items.map(({ e, st, label }) => `
      <a class="boss-card event-card ${st === 'ended' ? 'ended' : ''}" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer" title="Details on Leek Duck">
        ${e.image ? `<img src="${esc(e.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
        <span class="tier-tag">${esc(e.type)}</span>
        <span class="bname">${esc(e.name)}</span>
        <span class="bmeta">${esc(label)}</span>
      </a>`).join('')}</div>`
      : `<div class="empty">${state === 'loading' ? 'Loading events from Leek Duck…' : state === 'failed' ? 'Could not reach Leek Duck, and no saved copy yet.' : 'No events found.'}</div>`;
    const when = savedAt ? `${day(new Date(savedAt))} ${time(new Date(savedAt))}` : '';
    const note = state === 'live' ? '<b>Events: live from Leek Duck, updated just now.</b>'
      : state === 'loading' ? `<b>Checking Leek Duck for events…</b>${list ? ` Showing the saved copy from ${esc(when)} meanwhile.` : ''}`
        : `<b>${list ? `Events: saved copy from ${esc(when)}` : 'No events yet'}</b> — couldn't reach Leek Duck. <a href="#" id="events-retry">Try again</a>`;
    info.innerHTML = `${note} Click an event for the details on Leek Duck. Raid bosses are in the Raid Boss tab.
      Event list and pictures: Leek Duck (via ScrapedDuck).`;
  }

  async function refresh() {
    state = 'loading'; render();
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 15000);
      const r = await fetch(EVENTS_URL, { signal: ctl.signal, cache: 'no-cache' }).finally(() => clearTimeout(t));
      if (!r.ok) throw new Error(r.status);
      const raw = await r.json();
      if (!Array.isArray(raw)) throw new Error('bad data');
      list = keep(raw); savedAt = Date.now(); state = 'live';
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt, events: list })); } catch (e) { /* storage full */ }
    } catch (e) {
      state = list ? 'saved' : 'failed';
    }
    render();
  }

  const saved = loadSaved();
  if (saved) { list = saved.events; savedAt = saved.savedAt; }
  document.addEventListener('click', e => {
    if (e.target.id === 'events-retry') { e.preventDefault(); refresh(); }
  });
  setInterval(render, 60000); // "Now" and "Ended" follow the clock
  refresh();
})();
