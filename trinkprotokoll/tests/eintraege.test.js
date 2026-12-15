'use strict';
// Einträge aus Home Assistant (Ereignis trinkprotokoll_eintrag). Aufruf: node --test 'tests/*.test.js'
process.env.TZ = 'Europe/Berlin';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createEntryHandler, createListener, entrySpeech, websocketUrl } = require('../app/ha');

const H = 36e5;
const NOW = new Date('2026-12-15T15:10:00+01:00').getTime();

// Kleiner Nachbau von cleanEvent aus server.js (nur was hier gebraucht wird)
const STR_FIELDS = { side: 20, kind: 20, diaper: 20, name: 60, dose: 40, note: 200 };
function cleanEvent(b) {
  const types = ['stillen', 'flasche', 'windel', 'beikost', 'medi', 'vitd'];
  if (!b || !types.includes(b.type) || !Number.isFinite(b.ts)) return null;
  const o = { type: b.type, ts: b.ts };
  for (const k of ['min', 'ml', 'g']) if (b[k] !== undefined && b[k] !== null) { const n = Number(b[k]); if (!Number.isFinite(n) || n < 0) return null; o[k] = n; }
  for (const k of Object.keys(STR_FIELDS)) if (b[k] !== undefined) { if (typeof b[k] !== 'string') return null; o[k] = b[k]; }
  return o;
}
function setup(babies) {
  const state = { order: Object.keys(babies), babies: {} };
  for (const [id, [name, events]] of Object.entries(babies)) state.babies[id] = { settings: { baby: { name } }, events: events || {} };
  let n = 0, touched = 0;
  const add = createEntryHandler({ getState: () => state, cleanEvent, newId: () => 'e' + ++n, touch: () => touched++, strFields: STR_FIELDS, now: () => NOW });
  return { state, add, touched: () => touched };
}

test('Flasche mit Menge, Baby per Name ohne Groß-/Kleinschreibung', () => {
  const t = setup({ main: ['Emma', {}], b1: ['Jördis', {}] });
  const r = t.add({ baby: 'emma', type: 'Flasche', ml: '120', von: 'Alexa' });
  assert.equal(r.ok, true);
  assert.equal(r.ansage, 'Eingetragen: 120 Milliliter Pre-Nahrung für Emma, um 15:10 Uhr.');
  assert.deepEqual(t.state.babies.main.events.e1, { type: 'flasche', ts: NOW, ml: 120, kind: 'pre', by: 'Alexa' });
  assert.equal(t.touched(), 1);
  // auch über die Schreibweise der Entitäts-ID
  assert.equal(t.add({ baby: 'jordis', ml: 60 }).baby, 'Jördis');
});

test('Flasche ohne Menge übernimmt Menge und Nahrung der letzten Flasche', () => {
  const t = setup({ main: ['Emma', { a: { type: 'flasche', ts: NOW - 3 * H, ml: 150, kind: 'muttermilch' }, b: { type: 'flasche', ts: NOW - 6 * H, ml: 90, kind: 'pre' } }] });
  const r = t.add({});
  assert.equal(r.ok, true);
  assert.equal(r.ansage, 'Eingetragen: 150 Milliliter Muttermilch für Emma, um 15:10 Uhr.');
  assert.equal(t.state.babies.main.events.e1.by, 'Home Assistant');
});

test('Fehler: ohne Menge und ohne frühere Flasche, Menge außerhalb, unbekanntes Baby, mehrere Babys ohne Angabe', () => {
  assert.match(setup({ main: ['Emma', {}] }).add({ type: 'flasche' }).fehler, /Menge in Milliliter/);
  assert.match(setup({ main: ['Emma', {}] }).add({ ml: 0 }).fehler, /zwischen 1 und 400/);
  assert.match(setup({ main: ['Emma', {}] }).add({ ml: 401 }).fehler, /zwischen 1 und 400/);
  assert.match(setup({ main: ['Emma', {}] }).add({ baby: 'Paul', ml: 50 }).fehler, /Paul gibt es nicht/);
  assert.match(setup({ main: ['Emma', {}], b1: ['Paul', {}] }).add({ ml: 50 }).fehler, /für welches Baby/);
  assert.match(setup({ main: ['Emma', {}] }).add({ ml: 50, ts: NOW + H }).fehler, /Zukunft/);
  assert.match(setup({ main: ['Emma', {}] }).add({ ml: 50, ts: 'gestern' }).fehler, /Zeitpunkt ist ungültig/);
  assert.match(setup({ main: ['Emma', {}] }).add({ type: 'tanzen' }).fehler, /Ungültiger Eintrag/);
});

test('Zeitpunkt als Sekunden (as_timestamp), Millisekunden oder ISO', () => {
  const t = setup({ main: ['Emma', {}] });
  t.add({ ml: 50, ts: (NOW - H) / 1000 });
  t.add({ ml: 50, ts: NOW - 2 * H });
  t.add({ ml: 50, ts: new Date(NOW - 3 * H).toISOString() });
  const ev = t.state.babies.main.events;
  assert.deepEqual([ev.e1.ts, ev.e2.ts, ev.e3.ts], [NOW - H, NOW - 2 * H, NOW - 3 * H]);
});

test('Stillen, Windel und Medikament', () => {
  const t = setup({ main: ['Emma', {}] });
  assert.equal(t.add({ type: 'stillen', min: 15, side: 'links' }).ansage, 'Eingetragen: Stillen für Emma, um 15:10 Uhr, 15 Minuten links.');
  assert.match(t.add({ type: 'stillen', min: 200 }).fehler, /1 und 180 Minuten/);
  assert.equal(t.add({ type: 'windel' }).ansage, 'Eingetragen: Windel für Emma, um 15:10 Uhr, nass.');
  assert.equal(t.add({ type: 'windel', diaper: 'beides' }).ansage, 'Eingetragen: Windel für Emma, um 15:10 Uhr, nass und Stuhl.');
  assert.match(t.add({ type: 'windel', diaper: 'voll' }).fehler, /nass, stuhl oder beides/);
  assert.equal(t.add({ type: 'medi', name: 'Paracetamol', dose: 2.5 }).ansage, 'Eingetragen: Paracetamol, 2.5 für Emma, um 15:10 Uhr.');
});

test('Bestätigung für einen Eintrag von gestern', () => {
  assert.equal(entrySpeech('Emma', { type: 'flasche', ts: NOW - 20 * H, ml: 80 }, NOW), 'Eingetragen: 80 Milliliter für Emma, gestern um 19:10 Uhr.');
});

test('WebSocket-Adresse aus der API-Adresse', () => {
  assert.equal(websocketUrl('http://supervisor/core/api'), 'ws://supervisor/core/websocket');
  assert.equal(websocketUrl('https://ha.example:8123/api/'), 'wss://ha.example:8123/api/websocket');
});

/* ---------- WebSocket-Ablauf mit nachgebautem Home Assistant ---------- */
class FakeWs {
  constructor(url) {
    this.url = url; this.sent = []; this.handlers = { message: [], close: [], error: [] };
    FakeWs.last = this;
    FakeWs.count = (FakeWs.count || 0) + 1;
    // "refuse": wie Node bei abgelehnter Verbindung, nur "error" und kein "close"
    if (FakeWs.mode === 'refuse') setImmediate(() => this.emit('error'));
    else setImmediate(() => this.emit('message', { type: 'auth_required' }));
  }
  addEventListener(type, fn) { this.handlers[type].push(fn); }
  emit(type, data) { for (const fn of this.handlers[type]) fn(type === 'message' ? { data: JSON.stringify(data) } : {}); }
  send(text) {
    const m = JSON.parse(text);
    this.sent.push(m);
    if (m.type === 'auth') setImmediate(() => this.emit('message', m.access_token === 'gut' ? { type: 'auth_ok' } : { type: 'auth_invalid' }));
    if (m.type === 'subscribe_events') setImmediate(() => this.emit('message', { id: m.id, type: 'result', success: true }));
    if (m.type === 'ping' && !FakeWs.noPong) setImmediate(() => this.emit('message', { id: m.id, type: 'pong' }));
  }
  close() { setImmediate(() => this.emit('close')); }
}
const tick = () => new Promise((r) => setTimeout(r, 20));
function replyServer() {
  const got = [];
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { got.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); res.writeHead(200); res.end('{}'); });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ got, url: 'http://127.0.0.1:' + server.address().port + '/api', close: () => new Promise((r) => server.close(r)) })));
}
const quietLog = () => { const lines = []; return { lines, log: (m) => lines.push(m), error: (m) => lines.push('FEHLER ' + m) }; };

test('Listener: anmelden, abonnieren, Eintrag annehmen und mit Ereignis antworten', async () => {
  const srv = await replyServer();
  const seen = [];
  const log = quietLog();
  const l = createListener({ enabled: true, url: srv.url, token: 'gut', WebSocket: FakeWs, log, onEntry: (d) => { seen.push(d); return { ok: true, ansage: 'Eingetragen.' }; } });
  try {
    l.start();
    await tick();
    const ws = FakeWs.last;
    assert.equal(ws.url, srv.url.replace('http', 'ws') + '/websocket');
    assert.deepEqual(ws.sent.map((m) => m.type), ['auth', 'subscribe_events']);
    assert.equal(ws.sent[1].event_type, 'trinkprotokoll_eintrag');
    ws.emit('message', { id: 1, type: 'event', event: { event_type: 'trinkprotokoll_eintrag', data: { ml: 120, kennung: 'k1' } } });
    for (let i = 0; i < 50 && !srv.got.length; i++) await tick();
    assert.deepEqual(seen, [{ ml: 120, kennung: 'k1' }]);
    assert.equal(srv.got[0].url, '/api/events/trinkprotokoll_eingetragen');
    assert.equal(srv.got[0].auth, 'Bearer gut');
    assert.deepEqual(srv.got[0].body, { ok: true, ansage: 'Eingetragen.', kennung: 'k1' });
    assert.ok(log.lines.some((x) => /trinkprotokoll_eintrag aktiv/.test(x)));
  } finally {
    l.stop();
    await srv.close();
  }
});

test('Listener: verbindet nach Abbruch neu und meldet den Abbruch nur einmal', async () => {
  const log = quietLog();
  const l = createListener({ enabled: true, url: 'http://127.0.0.1:1/api', token: 'gut', WebSocket: FakeWs, log, onEntry: () => ({ ok: true }) });
  try {
    l.start();
    await tick();
    const first = FakeWs.last;
    first.close();
    await new Promise((r) => setTimeout(r, 2200)); // erster neuer Versuch nach 2 s
    assert.notEqual(FakeWs.last, first);
    assert.equal(log.lines.filter((x) => x.startsWith('FEHLER')).length, 1);
    assert.equal(log.lines.filter((x) => /aktiv/.test(x)).length, 2);
  } finally {
    l.stop();
  }
});

test('Listener: versucht es weiter, auch wenn der Aufbau nur mit "error" scheitert', async () => {
  const log = quietLog();
  FakeWs.mode = 'refuse';
  FakeWs.count = 0;
  const l = createListener({ enabled: true, url: 'http://127.0.0.1:1/api', token: 'gut', WebSocket: FakeWs, log, firstDelay: 20, maxDelay: 40, onEntry: () => ({ ok: true }) });
  try {
    l.start();
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(FakeWs.count >= 4, 'nur ' + FakeWs.count + ' Versuche');
    FakeWs.mode = '';
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(log.lines.filter((x) => x.startsWith('FEHLER')).length, 1);
    assert.ok(log.lines.some((x) => /aktiv/.test(x)));
  } finally {
    FakeWs.mode = '';
    l.stop();
  }
});

test('Listener: baut neu auf, wenn Home Assistant nicht mehr auf Ping antwortet', async () => {
  const log = quietLog();
  const l = createListener({ enabled: true, url: 'http://127.0.0.1:1/api', token: 'gut', WebSocket: FakeWs, log, pingEvery: 30, firstDelay: 20, onEntry: () => ({ ok: true }) });
  try {
    l.start();
    await tick();
    const first = FakeWs.last;
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(FakeWs.last, first, 'mit Pong bleibt die Verbindung');
    assert.ok(first.sent.some((m) => m.type === 'ping'));
    FakeWs.noPong = true;
    await new Promise((r) => setTimeout(r, 150));
    assert.notEqual(FakeWs.last, first);
  } finally {
    FakeWs.noPong = false;
    l.stop();
  }
});

test('Listener ist aus ohne Zugang oder wenn abgeschaltet', () => {
  assert.equal(createListener({ enabled: true, url: '', token: '', WebSocket: FakeWs, onEntry: () => ({}) }).enabled, false);
  assert.equal(createListener({ enabled: false, url: 'http://x/api', token: 't', WebSocket: FakeWs, onEntry: () => ({}) }).enabled, false);
});
