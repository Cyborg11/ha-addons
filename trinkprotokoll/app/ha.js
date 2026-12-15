'use strict';
/*
 * Sensoren in Home Assistant: Für jedes Baby meldet das Add-on einige Datenpunkte (letzte Mahlzeit, letzte Windel …)
 * über die REST-API von Home Assistant. Im Add-on läuft das über den Supervisor (homeassistant_api in config.yaml),
 * außerhalb über TRINK_HA_URL und TRINK_HA_TOKEN (langlebiges Zugriffstoken).
 *
 * Die Sensoren haben keine eindeutige ID: Home Assistant vergisst sie bei einem Neustart. Deshalb prüft das Add-on
 * jede Minute, ob sie noch da sind, und legt sie bei Bedarf neu an. Unveränderte Werte werden nicht erneut geschickt.
 */
const fs = require('fs');
const path = require('path');

const DAY = 864e5;
const FUTURE_SLACK = 10 * 60 * 1000; // Einträge bis 10 Minuten in der Zukunft zählen (Uhren der Handys gehen nicht genau)
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const SIDE = { links: 'links', rechts: 'rechts', beide: 'beide Seiten' };
const SIDE_SPOKEN = { links: 'links', rechts: 'rechts', beide: 'auf beiden Seiten' };
const KIND = { muttermilch: 'Muttermilch', pre: 'Pre-Nahrung', folge: 'Folgemilch' };
const DIA = { nass: 'nass', stuhl: 'Stuhl', beides: 'nass + Stuhl' };
const DIA_SPOKEN = { nass: 'die Windel war nass', stuhl: 'die Windel hatte Stuhl', beides: 'die Windel war nass und hatte Stuhl' };
const WHERE = { rektal: 'rektal', ohr: 'Ohr', stirn: 'Stirn', achsel: 'Achsel' };

/* ---------- Hilfen für Texte ---------- */
const pad = (n) => String(n).padStart(2, '0');
const iso = (ts) => new Date(ts).toISOString();
const hhmm = (ts) => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
function addDays(ts, n) { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const num = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
function duration(min) {
  min = Math.max(0, Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return plural(m, 'Minute', 'Minuten');
  return m ? plural(h, 'Stunde', 'Stunden') + ' und ' + plural(m, 'Minute', 'Minuten') : plural(h, 'Stunde', 'Stunden');
}
// "um 14:32 Uhr", "gestern um 23:10 Uhr", "am 12. Dezember um 10:00 Uhr"
function spokenWhen(ts, now) {
  const today = startOfDay(now);
  if (ts >= today) return 'um ' + hhmm(ts) + ' Uhr';
  if (ts >= addDays(today, -1)) return 'gestern um ' + hhmm(ts) + ' Uhr';
  const d = new Date(ts);
  return 'am ' + d.getDate() + '. ' + MONTHS[d.getMonth()] + ' um ' + hhmm(ts) + ' Uhr';
}

/* ---------- Entitäts-IDs ---------- */
// Wie Home Assistant: Umlaute ohne Punkte (ä -> a), ß -> ss, alles andere zu Unterstrichen.
function slugify(s) {
  return String(s || '')
    .replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/* ---------- Werte eines Babys ---------- */
function summarize(events, now) {
  const today = startOfDay(now), tomorrow = addDays(today, 1), limit = now + FUTURE_SLACK;
  const r = { feed: null, stillen: null, windel: null, sleep: null, sleepEnd: 0, weight: null, temp: null, medi: null, meds: new Map(),
    t: { stillen: 0, flasche: 0, ml: 0, min: 0 } };
  const later = (a, b) => !a || b.ts > a.ts;
  for (const id of Object.keys(events)) {
    const e = events[id];
    if (!e || !(e.ts <= limit)) continue;
    switch (e.type) {
      case 'stillen':
      case 'flasche':
        if (later(r.feed, e)) r.feed = e;
        if (e.type === 'stillen' && later(r.stillen, e)) r.stillen = e;
        if (e.ts >= today && e.ts < tomorrow) {
          r.t[e.type]++;
          if (e.type === 'flasche') r.t.ml += +e.ml || 0; else r.t.min += +e.min || 0;
        }
        break;
      case 'windel':
        if (later(r.windel, e)) r.windel = e;
        break;
      case 'schlaf': {
        const end = e.ts + (+e.min || 0) * 6e4;
        if (end <= limit && end > r.sleepEnd) { r.sleepEnd = end; r.sleep = e; }
        break;
      }
      case 'gewicht':
      case 'wachstum':
        if (+e.g > 0 && later(r.weight, e)) r.weight = e;
        break;
      case 'temp':
        if (later(r.temp, e)) r.temp = e;
        break;
      case 'medi': {
        if (later(r.medi, e)) r.medi = e;
        const k = String(e.name || '').trim().toLowerCase();
        const have = r.meds.get(k);
        if (k && (!have || e.ts > have.ts)) r.meds.set(k, e);
        break;
      }
    }
  }
  return r;
}

/* ---------- Sensoren ---------- */
function by(e) { return e && e.by ? { eingetragen_von: e.by } : {}; }

function feedSpeech(name, e, now) {
  const when = spokenWhen(e.ts, now);
  if (e.type === 'flasche') {
    const ml = +e.ml || 0;
    return name + ' hat zuletzt ' + when + ' getrunken' + (ml ? ': ' + ml + ' Milliliter' + (KIND[e.kind] ? ' ' + KIND[e.kind] : '') + ' aus der Flasche.' : ' aus der Flasche.');
  }
  const min = +e.min || 0;
  const parts = [min ? plural(min, 'Minute', 'Minuten') : '', SIDE_SPOKEN[e.side] || ''].filter(Boolean).join(' ');
  return name + ' wurde zuletzt ' + when + ' gestillt' + (parts ? ', ' + parts : '') + '.';
}

function feedAttrs(e) {
  if (!e) return {};
  const a = { art: e.type === 'flasche' ? 'Flasche' : 'Stillen', uhrzeit: hhmm(e.ts) };
  if (e.type === 'flasche') {
    a.menge_ml = +e.ml || 0;
    if (KIND[e.kind]) a.nahrung = KIND[e.kind];
  } else {
    a.dauer_min = +e.min || 0;
    if (SIDE[e.side]) a.seite = SIDE[e.side];
  }
  return Object.assign(a, by(e));
}

/* Liefert alle Sensoren aller Babys als [{ entity_id, state, attributes }]. */
function buildSensors(state, now) {
  const out = [];
  const used = new Set();
  const order = state.order || [];
  order.forEach((id, i) => {
    const baby = state.babies[id];
    if (!baby) return;
    const st = (baby.settings && baby.settings.baby) || {};
    const name = String(st.name || '').trim() || (order.length > 1 ? 'Baby ' + (i + 1) : 'Baby');
    let slug = slugify(name) || id;
    if (used.has(slug)) slug += '_' + id;
    used.add(slug);
    const r = summarize(baby.events || {}, now);
    const add = (key, label, icon, value, attrs, extra) => {
      out.push({
        entity_id: 'sensor.trinkprotokoll_' + slug + '_' + key,
        state: value === null || value === undefined ? 'unknown' : String(value),
        attributes: Object.assign({ friendly_name: name + ' ' + label, icon }, extra || {}, attrs, { baby: name }),
      });
    };
    const TS = { device_class: 'timestamp' };

    // Letzte Mahlzeit (Stillen oder Flasche, wie in der App)
    add('letzte_mahlzeit', 'letzte Mahlzeit', 'mdi:baby-bottle-outline', r.feed && iso(r.feed.ts),
      Object.assign(feedAttrs(r.feed), { ansage: r.feed ? feedSpeech(name, r.feed, now) : 'Für ' + name + ' ist noch keine Mahlzeit eingetragen.' }), TS);

    // Letztes Stillen mit der Seite, die als Nächstes dran ist (wie der Vorschlag in der App)
    {
      const e = r.stillen;
      const next = e && e.side === 'links' ? 'rechts' : 'links';
      const a = e ? { uhrzeit: hhmm(e.ts), dauer_min: +e.min || 0, naechste_seite: next } : {};
      if (e && SIDE[e.side]) a.seite = SIDE[e.side];
      a.ansage = e ? feedSpeech(name, e, now) + ' Als Nächstes ist ' + next + ' dran.' : 'Für ' + name + ' ist noch kein Stillen eingetragen.';
      add('letztes_stillen', 'letztes Stillen', 'mdi:mother-nurse', e && iso(e.ts), Object.assign(a, by(e)), TS);
    }

    // Letzte Windel
    {
      const e = r.windel;
      const a = e ? { uhrzeit: hhmm(e.ts) } : {};
      if (e && DIA[e.diaper]) a.inhalt = DIA[e.diaper];
      a.ansage = e
        ? name + ' wurde zuletzt ' + spokenWhen(e.ts, now) + ' gewickelt' + (DIA_SPOKEN[e.diaper] ? ', ' + DIA_SPOKEN[e.diaper] : '') + '.'
        : 'Für ' + name + ' ist noch keine Windel eingetragen.';
      add('letzte_windel', 'letzte Windel', 'mdi:human-baby-changing-table', e && iso(e.ts), Object.assign(a, by(e)), TS);
    }

    // Wach seit: Ende des letzten Schlafs
    {
      const e = r.sleep;
      const a = {};
      if (e) {
        const night = e.kind === 'nacht';
        const slept = Math.max(0, (+e.min || 0) - (night ? +e.wach || 0 : 0));
        Object.assign(a, { uhrzeit: hhmm(r.sleepEnd), letzter_schlaf: night ? 'Nachtschlaf' : 'Nickerchen', geschlafen_min: slept, eingeschlafen: iso(e.ts) });
        a.ansage = name + ' ist ' + spokenWhen(r.sleepEnd, now) + ' aufgewacht. ' + (night ? 'Der Nachtschlaf' : 'Das Nickerchen') + ' dauerte ' + duration(slept) + '.';
      } else {
        a.ansage = 'Für ' + name + ' ist noch kein Schlaf eingetragen.';
      }
      add('wach_seit', 'wach seit', 'mdi:sleep-off', e && iso(r.sleepEnd), Object.assign(a, by(e)), TS);
    }

    // Heute (ab Mitternacht)
    {
      const t = r.t, n = t.stillen + t.flasche;
      const parts = [];
      if (t.flasche) parts.push(plural(t.flasche, 'Flasche', 'Flaschen') + (t.flasche > 1 ? ' mit zusammen ' : ' mit ') + t.ml + ' Milliliter');
      if (t.stillen) parts.push((t.stillen === 1 ? 'einmal' : t.stillen + '-mal') + ' Stillen' + (t.min ? (t.stillen > 1 ? ' mit zusammen ' : ' mit ') + duration(t.min) : ''));
      const ansage = n ? name + ' hatte heute ' + plural(n, 'Mahlzeit', 'Mahlzeiten') + ': ' + parts.join(' und ') + '.' : name + ' hatte heute noch keine Mahlzeit.';
      add('mahlzeiten_heute', 'Mahlzeiten heute', 'mdi:counter', n,
        { stillen: t.stillen, flaschen: t.flasche, trinkmenge_ml: t.ml, stillen_min: t.min, ansage },
        { state_class: 'measurement', unit_of_measurement: 'Mahlzeiten' });
      add('trinkmenge_heute', 'Trinkmenge heute', 'mdi:baby-bottle', t.ml,
        { flaschen: t.flasche, ansage: name + ' hat heute ' + (t.ml ? t.ml + ' Milliliter aus der Flasche getrunken.' : 'noch nichts aus der Flasche getrunken.') },
        { state_class: 'measurement', unit_of_measurement: 'ml' });
    }

    // Gewicht (letzte Messung)
    {
      const e = r.weight;
      const a = {};
      if (e) {
        a.gemessen = iso(e.ts);
        if (+e.len > 0) a.laenge_cm = +e.len;
        if (+e.head > 0) a.kopfumfang_cm = +e.head;
        a.ansage = name + ' wog zuletzt ' + (+e.g) + ' Gramm, gemessen ' + spokenWhen(e.ts, now) + '.';
      } else {
        a.ansage = 'Für ' + name + ' ist noch kein Gewicht eingetragen.';
      }
      add('gewicht', 'Gewicht', 'mdi:scale-bathroom', e && +e.g, Object.assign(a, by(e)),
        { device_class: 'weight', state_class: 'measurement', unit_of_measurement: 'g' });
    }

    // Temperatur (letzte Messung)
    {
      const e = r.temp;
      const a = {};
      if (e) {
        a.gemessen = iso(e.ts);
        if (WHERE[e.where]) a.messort = WHERE[e.where];
        a.fieber = +e.c >= 38;
        a.ansage = 'Die letzte Temperatur von ' + name + ' war ' + num(+e.c) + ' Grad, gemessen ' + spokenWhen(e.ts, now) + '.';
      } else {
        a.ansage = 'Für ' + name + ' ist noch keine Temperatur eingetragen.';
      }
      add('temperatur', 'Temperatur', 'mdi:thermometer', e && +e.c, Object.assign(a, by(e)),
        { device_class: 'temperature', state_class: 'measurement', unit_of_measurement: '°C' });
    }

    // Letztes Medikament, dazu die letzte Gabe je Medikament
    {
      const e = r.medi;
      const a = {};
      if (e) {
        a.uhrzeit = hhmm(e.ts);
        a.medikament = e.name || '';
        if (e.dose) a.menge = e.dose;
        a.zuletzt_je_medikament = Object.fromEntries([...r.meds.values()].sort((x, y) => y.ts - x.ts).slice(0, 10).map((m) => [m.name, iso(m.ts)]));
        a.ansage = name + ' hat zuletzt ' + spokenWhen(e.ts, now) + ' ' + (e.name || 'ein Medikament') + ' bekommen' + (e.dose ? ', ' + e.dose : '') + '.';
      } else {
        a.ansage = 'Für ' + name + ' ist noch kein Medikament eingetragen.';
      }
      add('letztes_medikament', 'letztes Medikament', 'mdi:pill', e && iso(e.ts), Object.assign(a, by(e)), TS);
    }
  });
  return out;
}

/* ---------- Abgleich mit Home Assistant ---------- */
function createSync(opt) {
  const url = String(opt.url || '').replace(/\/+$/, '');
  const token = opt.token || '';
  const log = opt.log || console;
  const file = opt.dataDir ? path.join(opt.dataDir, 'ha-sensoren.json') : '';
  const interval = opt.interval || 60 * 1000;
  const debounce = opt.debounce === undefined ? 1000 : opt.debounce;
  const enabled = !!(opt.enabled && url && token);

  const pushed = new Map(); // entity_id -> zuletzt geschickter Inhalt
  let known = new Set(); // alle Entitäten, die wir angelegt haben (auch aus früheren Läufen, zum Aufräumen)
  if (file) {
    try { known = new Set(JSON.parse(fs.readFileSync(file, 'utf8')).entities || []); } catch (e) { /* noch keine Datei */ }
  }
  let running = null, again = false, timer = null, tick = null, healthy = null;

  async function call(method, entityId, body) {
    const res = await fetch(url + '/states/' + entityId, {
      method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
      body,
      signal: AbortSignal.timeout(10000),
    });
    await res.arrayBuffer().catch(() => null);
    return res.status;
  }
  const failed = (what, status) => {
    const e = new Error(what + ': Antwort ' + status + (status === 401 || status === 403 ? ' (kein Zugriff auf die API von Home Assistant)' : ''));
    e.status = status;
    return e;
  };

  async function run() {
    const want = buildSensors(opt.getState(), Date.now());
    const ids = new Set(want.map((s) => s.entity_id));
    // Nach einem Neustart von Home Assistant fehlen die Sensoren: dann alles neu schicken.
    const probe = want.find((s) => pushed.has(s.entity_id));
    if (probe) {
      const st = await call('GET', probe.entity_id);
      if (st === 404) pushed.clear();
      else if (st !== 200) throw failed('Abfrage von ' + probe.entity_id, st);
    }
    for (const s of want) {
      const body = JSON.stringify({ state: s.state, attributes: s.attributes });
      if (pushed.get(s.entity_id) === body) continue;
      const st = await call('POST', s.entity_id, body);
      if (st !== 200 && st !== 201) throw failed('Sensor ' + s.entity_id, st);
      pushed.set(s.entity_id, body);
    }
    // Sensoren entfernter oder umbenannter Babys löschen
    let changed = false;
    for (const id of new Set([...known, ...pushed.keys()])) {
      if (ids.has(id)) continue;
      const st = await call('DELETE', id);
      if (st !== 200 && st !== 404) throw failed('Löschen von ' + id, st);
      pushed.delete(id);
      known.delete(id);
      changed = true;
    }
    for (const id of ids) if (!known.has(id)) { known.add(id); changed = true; }
    if (changed && file) {
      try { fs.writeFileSync(file, JSON.stringify({ entities: [...known].sort() })); } catch (e) { log.error('ha-sensoren.json: ' + e.message); }
    }
    return want.length;
  }

  async function sync() {
    if (!enabled) return;
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        const n = await run();
        if (healthy !== true) log.log('Home Assistant: ' + n + ' Sensoren aktuell.');
        healthy = true;
      } catch (e) {
        if (healthy !== false) log.error('Home Assistant: Sensoren konnten nicht aktualisiert werden (' + (e.message || e) + '). Neuer Versuch jede Minute.');
        healthy = false;
      } finally {
        running = null;
      }
      if (again) { again = false; await sync(); }
    })();
    return running;
  }

  return {
    enabled,
    sync,
    // Nach jeder Änderung der Einträge: kurz sammeln, dann schicken
    changed() {
      if (!enabled || timer) return;
      timer = setTimeout(() => { timer = null; sync(); }, debounce);
      if (timer.unref) timer.unref();
    },
    start() {
      if (!enabled) return;
      sync();
      tick = setInterval(sync, interval);
      if (tick.unref) tick.unref();
    },
    stop() {
      if (timer) clearTimeout(timer);
      if (tick) clearInterval(tick);
      timer = tick = null;
    },
  };
}

module.exports = { buildSensors, createSync, slugify };
