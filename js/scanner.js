/* Reads a Pokémon GO screenshot of one of your Pokémon (OCR in the browser via Tesseract.js),
   matches it against data/pokedex.js, and works out possible level/IV combinations. */
const Scanner = (() => {
  const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  const DEX = window.POKEDEX;
  let workerPromise = null;
  let statusCb = null;

  /* ---------- helpers ---------- */
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');

  function similarity(a, b) {
    if (a === b) return 1;
    if (!a || !b) return 0;
    const m = a.length, n = b.length;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return 1 - prev[n] / Math.max(m, n);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the OCR library — check your internet connection.'));
      document.head.appendChild(s);
    });
  }

  async function getWorker() {
    if (!workerPromise) {
      workerPromise = (async () => {
        if (!window.Tesseract) await loadScript(TESS_URL);
        return Tesseract.createWorker('eng', 1, {
          logger: m => statusCb && m.status && statusCb(m.status, m.progress),
        });
      })();
    }
    try { return await workerPromise; } catch (e) { workerPromise = null; throw e; }
  }

  async function loadImage(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    return { img, url };
  }

  /* Crop (fractions of the image), scale to a sensible width, and apply a pixel filter. */
  function prepare(img, crop, mode) {
    const sx = crop.x * img.naturalWidth, sy = crop.y * img.naturalHeight;
    const sw = crop.w * img.naturalWidth, sh = crop.h * img.naturalHeight;
    const scale = Math.min(2, 1400 / sw);
    const c = document.createElement('canvas');
    c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2];
      let v;
      if (mode === 'white') {
        // keep only bright, unsaturated pixels (white text such as CP) as black on white
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        v = mx > 225 && mx - mn < 30 ? 0 : 255;
      } else {
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        v = Math.max(0, Math.min(255, (y - 128) * 1.5 + 128));
      }
      p[i] = p[i + 1] = p[i + 2] = v;
    }
    ctx.putImageData(d, 0, 0);
    return c;
  }

  const TOP_MARK = '[top of screen]';

  async function ocr(file, onStatus) {
    statusCb = onStatus;
    const worker = await getWorker();
    const { img, url } = await loadImage(file);
    const full = await worker.recognize(prepare(img, { x: 0, y: 0, w: 1, h: 1 }, 'gray'));
    const top = await worker.recognize(prepare(img, { x: 0, y: 0, w: 1, h: 0.3 }, 'white'));
    statusCb = null;
    return { url, text: full.data.text + '\n' + TOP_MARK + '\n' + top.data.text };
  }

  /* ---------- parsing ---------- */
  const DUST_BY_BRACKET = [200, 400, 600, 800, 1000, 1300, 1600, 1900, 2200, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000, 10000];
  const DUST_VALUES = new Set([...DUST_BY_BRACKET, 11000, 12000, 13000, 14000, 15000, 16000, 17000, 18000, 20000,
    ...DUST_BY_BRACKET.map(d => Math.round(d * 1.2)), ...DUST_BY_BRACKET.map(d => Math.round(d * 0.9)), ...DUST_BY_BRACKET.map(d => d / 2)]);
  const digits = s => Number(String(s).replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[^0-9]/g, ''));

  function findTypes(lines) {
    const types = GO.TYPES;
    // "Water / Flying" style
    for (const l of lines) {
      const m = l.toLowerCase().match(/([a-z]+)\s*\/\s*([a-z]+)/);
      if (m && types.includes(m[1]) && types.includes(m[2])) return [m[1], m[2]];
    }
    // type label on the weight/height row
    for (const l of lines) {
      if (!/\d\s*(kg|m)\b|weight|height/i.test(l)) continue;
      const found = types.filter(t => new RegExp(`\\b${t}\\b`, 'i').test(l));
      if (found.length) return found.slice(0, 2);
    }
    return [];
  }

  function matchSpecies(lines, types) {
    if (!DEX) return null;
    const bases = [...new Set(DEX.pokemon.filter(p => !p.mega).map(p => p.b))];
    let best = null;
    for (const raw of lines) {
      const l = norm(raw);
      if (l.length < 3 || l.length > 16) continue;
      for (const b of bases) {
        const s = similarity(l, norm(b));
        if (s >= 0.75 && (!best || s > best.score)) best = { base: b, score: s };
      }
    }
    if (!best) return null;
    const forms = DEX.pokemon.filter(p => p.b === best.base && !p.mega);
    if (types.length) {
      const exact = forms.find(f => f.t.length === types.length && f.t.every(t => types.includes(t)));
      if (exact) return exact;
    }
    return forms[0];
  }

  function matchMoves(lines, species) {
    if (!DEX) return { fast: '', charged: [] };
    const pool = (species ? [...species.f, ...species.c] : Object.keys(DEX.moves)).filter(id => DEX.moves[id] && DEX.moves[id].power != null);
    const scores = {};
    for (const raw of lines) {
      const l = norm(raw.replace(/\d+/g, ''));
      if (l.length < 3) continue;
      for (const id of pool) {
        const s = similarity(l, norm(DEX.moves[id].name));
        if (s >= 0.8 && s > (scores[id] || 0)) scores[id] = s;
      }
    }
    const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]).map(([id]) => id);
    return {
      fast: ranked.find(id => DEX.moves[id].kind === 'fast') || '',
      charged: ranked.filter(id => DEX.moves[id].kind === 'charged').slice(0, 2),
    };
  }

  function parse(text) {
    const lines = text.split(/\n/).map(l => l.trim()).filter(Boolean);
    const all = lines.join('\n');
    const out = { cp: null, hp: null, dust: null, shadow: false, types: [], species: null, fast: '', charged: [] };

    // the small "CP" label is often misread (cr, GP, CF, oP...)
    const cps = [...all.matchAll(/(?:^|\s)[CcGgOo(]\s*[PpRrFfD]\s*[:.]?\s*([0-9OoIl|]{2,5})\b/gm)].map(m => digits(m[1])).filter(n => n >= 10 && n <= 9999);
    if (cps.length) out.cp = cps[0];
    else {
      // fallback: first number in the white-text pass over the top of the screen
      const top = text.split(TOP_MARK).slice(1).join('\n');
      const m = top.match(/\b(\d{2,4})\b/);
      if (m) out.cp = Number(m[1]);
    }

    const hp = all.match(/(\d{1,4})\s*\/\s*([0-9OoIl|]{1,4})\s*H\s*P/i);
    if (hp) out.hp = digits(hp[2]);

    const pu = all.search(/power\s*up/i);
    const after = pu >= 0 ? all.slice(pu) : all;
    for (const m of after.matchAll(/\d{1,2}[,.]\d{3}|\d{3,5}/g)) {
      const n = digits(m[0]);
      if (DUST_VALUES.has(n)) { out.dust = n; break; }
    }

    out.shadow = /purif/i.test(all);
    out.types = findTypes(lines);
    out.species = matchSpecies(lines, out.types);
    Object.assign(out, matchMoves(lines, out.species));
    return out;
  }

  /* ---------- level / IV solving ---------- */
  function dustOk(level, dust) {
    if (!dust) return true;
    if (level >= 40) return dust >= 10000;
    const base = DUST_BY_BRACKET[Math.floor((level - 1) / 2)];
    return [base, Math.round(base * 1.2), Math.round(base * 0.9), base / 2].includes(dust);
  }

  function solve(sp, cp, hp, dust, maxLevel = 51) {
    if (!sp || !cp) return [];
    const run = useDust => {
      const out = [];
      for (let level = 1; level <= maxLevel; level += 0.5) {
        if (useDust && !dustOk(level, dust)) continue;
        const m = GO.cpmAt(level);
        for (let s = 0; s <= 15; s++) {
          const h = Math.max(10, Math.floor((sp.s + s) * m));
          if (hp && h !== hp) continue;
          for (let a = 0; a <= 15; a++) {
            for (let d = 0; d <= 15; d++) {
              const c = Math.max(10, Math.floor((sp.a + a) * Math.sqrt(sp.df + d) * Math.sqrt(sp.s + s) * m * m / 10));
              if (c === cp) out.push({ level, a, d, s });
            }
          }
        }
      }
      return out;
    };
    let res = dust ? run(true) : [];
    if (!res.length) res = run(false);
    return res.sort((x, y) => x.level - y.level || (y.a + y.d + y.s) - (x.a + x.d + x.s));
  }

  /* Level that matches a known CP for given IVs (after in-game appraisal). */
  function levelFor(sp, cp, a, d, s) {
    for (let level = 1; level <= 55; level += 0.5) {
      if (GO.cp(sp.a, sp.df, sp.s, level, a, d, s) === cp) return level;
    }
    return null;
  }

  return { ocr, parse, solve, levelFor, similarity, norm, get available() { return !!DEX; } };
})();
