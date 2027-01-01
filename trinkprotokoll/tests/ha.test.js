'use strict';
// Aufruf: node --test tests/   (im Ordner trinkprotokoll)
process.env.TZ = 'Europe/Berlin';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSensors, createSync, slugify } = require('../app/ha');

const H = 36e5;
const NOW = new Date('2026-12-15T15:10:00+01:00').getTime();
const MIDNIGHT = new Date('2026-12-15T00:00:00+01:00').getTime();

const byId = (list) => Object.fromEntries(list.map((s) => [s.entity_id, s]));
const baby = (name, events) => ({ settings: { baby: { name } }, events });

test('slugify wie Home Assistant', () => {
  assert.equal(slugify('Jördis Marie'), 'jordis_marie');
  assert.equal(slugify('Grüße & Co.'), 'grusse_co');
  assert.equal(slugify('  '), '');
});

test('letzte Mahlzeit, letztes Stillen und Windel', () => {
  const s = byId(buildSensors({ order: ['main'], babies: { main: baby('Emma', {
    a: { type: 'stillen', ts: NOW - 5 * H, min: 15, side: 'links', by: 'Mama' },
    b: { type: 'flasche', ts: NOW - 2 * H, ml: 120, kind: 'pre', by: 'Papa' },
    c: { type: 'flasche', ts: NOW + 5 * H, ml: 999 }, // weit in der Zukunft: zählt nicht
    d: { type: 'windel', ts: NOW - H, diaper: 'nass' },
  }) } }, NOW));

  const meal = s['sensor.trinkprotokoll_emma_letzte_mahlzeit'];
  assert.equal(meal.state, new Date(NOW - 2 * H).toISOString());
  assert.equal(meal.attributes.device_class, 'timestamp');
  assert.equal(meal.attributes.friendly_name, 'Emma letzte Mahlzeit');
  assert.equal(meal.attributes.menge_ml, 120);
  assert.equal(meal.attributes.eingetragen_von, 'Papa');
  assert.equal(meal.attributes.ansage, 'Emma hat zuletzt um 13:10 Uhr getrunken: 120 Milliliter Pre-Nahrung aus der Flasche.');

  const st = s['sensor.trinkprotokoll_emma_letztes_stillen'];
  assert.equal(st.state, new Date(NOW - 5 * H).toISOString());
  assert.equal(st.attributes.seite, 'links');
  assert.equal(st.attributes.naechste_seite, 'rechts');
  assert.match(st.attributes.ansage, /Als Nächstes ist rechts dran\.$/);

  assert.equal(s['sensor.trinkprotokoll_emma_letzte_windel'].attributes.inhalt, 'nass');
});

test('heute zählt ab Mitternacht (Ortszeit)', () => {
  const s = byId(buildSensors({ order: ['main'], babies: { main: baby('Emma', {
    a: { type: 'flasche', ts: MIDNIGHT - 10 * 60e3, ml: 100 }, // gestern 23:50
    b: { type: 'flasche', ts: MIDNIGHT + 10 * 60e3, ml: 80 },
    c: { type: 'flasche', ts: NOW - H, ml: 70 },
    d: { type: 'stillen', ts: NOW - 2 * H, min: 20 },
  }) } }, NOW));
  const meals = s['sensor.trinkprotokoll_emma_mahlzeiten_heute'];
  assert.equal(meals.state, '3');
  assert.equal(meals.attributes.flaschen, 2);
  assert.equal(meals.attributes.stillen, 1);
  assert.equal(s['sensor.trinkprotokoll_emma_trinkmenge_heute'].state, '150');
  assert.equal(meals.attributes.ansage, 'Emma hatte heute 3 Mahlzeiten: 2 Flaschen mit zusammen 150 Milliliter und einmal Stillen mit 20 Minuten.');
  // Die Mahlzeit von gestern Abend ist trotzdem die "letzte" am Morgen danach.
  const morning = byId(buildSensors({ order: ['main'], babies: { main: baby('Emma', { a: { type: 'flasche', ts: MIDNIGHT - 10 * 60e3, ml: 100 } }) } }, MIDNIGHT + 6 * H));
  assert.equal(morning['sensor.trinkprotokoll_emma_trinkmenge_heute'].state, '0');
  assert.match(morning['sensor.trinkprotokoll_emma_letzte_mahlzeit'].attributes.ansage, /gestern um 23:50 Uhr/);
});

test('Schlaf, Gewicht, Temperatur, Medikamente', () => {
  const s = byId(buildSensors({ order: ['main'], babies: { main: baby('Emma', {
    a: { type: 'schlaf', ts: NOW - 20 * H, min: 600, wach: 30, kind: 'nacht' },
    b: { type: 'schlaf', ts: NOW - 30 * H, min: 60, kind: 'nap' },
    c: { type: 'wachstum', ts: NOW - 72 * H, g: 4250, len: 54 },
    d: { type: 'wachstum', ts: NOW - 24 * H, len: 55 }, // ohne Gewicht: zählt nicht fürs Gewicht
    e: { type: 'temp', ts: NOW - 26 * H, c: 38.2, where: 'rektal' },
    f: { type: 'medi', ts: NOW - 6 * H, name: 'Paracetamol', dose: '2,5 ml' },
    g: { type: 'medi', ts: NOW - 30 * H, name: 'Vitamin D' },
    h: { type: 'medi', ts: NOW - 40 * H, name: 'paracetamol' },
  }) } }, NOW));
  const wake = s['sensor.trinkprotokoll_emma_wach_seit'];
  assert.equal(wake.state, new Date(NOW - 10 * H).toISOString());
  assert.equal(wake.attributes.geschlafen_min, 570);
  assert.equal(wake.attributes.ansage, 'Emma ist um 05:10 Uhr aufgewacht. Der Nachtschlaf dauerte 9 Stunden und 30 Minuten.');
  assert.equal(s['sensor.trinkprotokoll_emma_gewicht'].state, '4250');
  const temp = s['sensor.trinkprotokoll_emma_temperatur'];
  assert.equal(temp.state, '38.2');
  assert.equal(temp.attributes.fieber, true);
  assert.match(temp.attributes.ansage, /38,2 Grad, gemessen gestern um 13:10 Uhr/);
  const medi = s['sensor.trinkprotokoll_emma_letztes_medikament'];
  assert.equal(medi.attributes.medikament, 'Paracetamol');
  assert.deepEqual(Object.keys(medi.attributes.zuletzt_je_medikament), ['Paracetamol', 'Vitamin D']);
});

test('ohne Einträge, ohne Namen und doppelte Namen', () => {
  const list = buildSensors({ order: ['main', 'b1', 'b2'], babies: {
    main: baby('', {}), b1: baby('Emma', {}), b2: baby('emma', {}),
  } }, NOW);
  const s = byId(list);
  assert.equal(list.length, 27);
  assert.equal(s['sensor.trinkprotokoll_baby_1_letzte_mahlzeit'].state, 'unknown');
  assert.equal(s['sensor.trinkprotokoll_baby_1_mahlzeiten_heute'].state, '0');
  assert.ok(s['sensor.trinkprotokoll_emma_letzte_windel']);
  assert.ok(s['sensor.trinkprotokoll_emma_b2_letzte_windel']);
});

/* ---------- Abgleich gegen ein nachgebautes Home Assistant ---------- */
function fakeHa(opts = {}) {
  const states = new Map();
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization });
      if (opts.status) { res.writeHead(opts.status); return res.end('{}'); }
      const m = req.url.match(/^\/api\/states\/(sensor\.[a-z0-9_]+)$/);
      if (!m) { res.writeHead(404); return res.end(); }
      const id = m[1];
      if (req.method === 'GET') { res.writeHead(states.has(id) ? 200 : 404); return res.end(JSON.stringify(states.get(id) || {})); }
      if (req.method === 'POST') { const had = states.has(id); states.set(id, JSON.parse(body)); res.writeHead(had ? 200 : 201); return res.end('{}'); }
      if (req.method === 'DELETE') { const had = states.delete(id); res.writeHead(had ? 200 : 404); return res.end(); }
      res.writeHead(405); res.end();
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: 'http://127.0.0.1:' + server.address().port + '/api', states, calls, close: () => new Promise((r) => server.close(r)),
  })));
}
const quietLog = () => { const lines = []; return { lines, log: (m) => lines.push(m), error: (m) => lines.push('FEHLER ' + m) }; };

test('Abgleich: anlegen, nur Änderungen schicken, nach HA-Neustart neu anlegen, umbenennen', async (t) => {
  // Feste Uhrzeit: zwischen 0 und 1 Uhr läge die Flasche von vor einer Stunde sonst am Vortag.
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const ha = await fakeHa();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trink-ha-'));
  const state = { order: ['main'], babies: { main: baby('Emma', { a: { type: 'flasche', ts: NOW - H, ml: 100 } }) } };
  const log = quietLog();
  const sync = createSync({ enabled: true, url: ha.url, token: 'geheim', dataDir: dir, getState: () => state, log, debounce: 0 });
  try {
    await sync.sync();
    assert.equal(ha.states.size, 9);
    assert.ok(ha.calls.every((c) => c.auth === 'Bearer geheim'));
    assert.equal(ha.states.get('sensor.trinkprotokoll_emma_trinkmenge_heute').state, '100');

    // Nichts geändert: nur die Prüfung, ob HA die Sensoren noch kennt
    ha.calls.length = 0;
    await sync.sync();
    assert.deepEqual(ha.calls.map((c) => c.method), ['GET']);

    // Neuer Eintrag: nur die betroffenen Sensoren
    ha.calls.length = 0;
    state.babies.main.events.b = { type: 'windel', ts: NOW - 60e3, diaper: 'nass' };
    await sync.sync();
    const posted = ha.calls.filter((c) => c.method === 'POST').map((c) => c.url);
    assert.deepEqual(posted, ['/api/states/sensor.trinkprotokoll_emma_letzte_windel']);

    // Home Assistant startet neu und vergisst alles
    ha.states.clear();
    await sync.sync();
    assert.equal(ha.states.size, 9);

    // Baby umbenannt: alte Sensoren weg, neue da, Liste gespeichert
    state.babies.main.settings.baby.name = 'Emma Luise';
    await sync.sync();
    assert.equal(ha.states.size, 9);
    assert.ok(ha.states.has('sensor.trinkprotokoll_emma_luise_letzte_mahlzeit'));
    assert.ok(!ha.states.has('sensor.trinkprotokoll_emma_letzte_mahlzeit'));
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'ha-sensoren.json'), 'utf8')).entities;
    assert.ok(saved.every((id) => id.startsWith('sensor.trinkprotokoll_emma_luise_')));
    assert.deepEqual(log.lines.filter((l) => l.startsWith('FEHLER')), []);
  } finally {
    sync.stop();
    await ha.close();
  }
});

test('Abgleich: alte Sensoren aus einem früheren Lauf werden gelöscht', async () => {
  const ha = await fakeHa();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trink-ha-'));
  ha.states.set('sensor.trinkprotokoll_alt_letzte_mahlzeit', { state: 'unknown' });
  fs.writeFileSync(path.join(dir, 'ha-sensoren.json'), JSON.stringify({ entities: ['sensor.trinkprotokoll_alt_letzte_mahlzeit'] }));
  const state = { order: ['main'], babies: { main: baby('Neu', {}) } };
  const sync = createSync({ enabled: true, url: ha.url, token: 't', dataDir: dir, getState: () => state, log: quietLog() });
  try {
    await sync.sync();
    assert.ok(!ha.states.has('sensor.trinkprotokoll_alt_letzte_mahlzeit'));
    assert.equal(ha.states.size, 9);
  } finally {
    await ha.close();
  }
});

test('Abgleich: Fehler werden einmal gemeldet, nicht geworfen', async () => {
  const ha = await fakeHa({ status: 401 });
  const log = quietLog();
  const state = { order: ['main'], babies: { main: baby('Emma', {}) } };
  const sync = createSync({ enabled: true, url: ha.url, token: 'falsch', getState: () => state, log });
  try {
    await sync.sync();
    await sync.sync();
    const errors = log.lines.filter((l) => l.startsWith('FEHLER'));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /kein Zugriff auf die API/);
  } finally {
    await ha.close();
  }
});

test('Abgleich ist aus ohne Zugang oder wenn abgeschaltet', async () => {
  const state = { order: [], babies: {} };
  assert.equal(createSync({ enabled: true, url: '', token: '', getState: () => state }).enabled, false);
  assert.equal(createSync({ enabled: false, url: 'http://x/api', token: 't', getState: () => state }).enabled, false);
});
