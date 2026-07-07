'use strict';
// Built-in mSL $identifiers.
// Each receives (args[], ctx, prop) with args already evaluated,
// and returns a string. ctx carries event data + engine references.

function num(v) { const n = parseFloat(v); return isNaN(n) ? 0 : n; }
function pad2(n) { return String(n).padStart(2, '0'); }
function clampByte(v) { return Math.max(0, Math.min(255, parseInt(v, 10) || 0)); }

// mIRC default 16-colour palette: index → canonical name, plus name/alias → index.
const COLOR_BY_INDEX = ['white', 'black', 'blue', 'green', 'red', 'brown', 'purple',
  'orange', 'yellow', 'light green', 'cyan', 'light cyan', 'light blue', 'pink', 'gray', 'light gray'];
const COLOR_BY_NAME = {
  white: 0, black: 1, blue: 2, navy: 2, green: 3, red: 4, brown: 5, maroon: 5,
  purple: 6, orange: 7, olive: 7, yellow: 8, 'light green': 9, lightgreen: 9, lime: 9, ltgreen: 9,
  cyan: 10, teal: 10, 'light cyan': 11, lightcyan: 11, aqua: 11, ltcyan: 11,
  'light blue': 12, lightblue: 12, royal: 12, ltblue: 12, pink: 13, fuchsia: 13, magenta: 13,
  gray: 14, grey: 14, 'dark gray': 14, darkgray: 14, dgray: 14,
  'light gray': 15, 'light grey': 15, lightgray: 15, ltgray: 15, silver: 15,
};
function colorLookup(x) {
  const s = String(x ?? '').trim();
  if (/^\d+$/.test(s)) return COLOR_BY_INDEX[parseInt(s, 10) % 16] ?? '';
  const i = COLOR_BY_NAME[s.toLowerCase()];
  return i === undefined ? '' : String(i);
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// tokenized-string helpers ($gettok family). C is an ascii char code.
function toks(str, c) {
  const sep = String.fromCharCode(parseInt(c, 10) || 32);
  return String(str).split(sep).filter((s) => s !== ''); // mIRC collapses empty tokens
}

const identifiers = {
  null: () => '',
  true: () => '$true',
  false: () => '$false',
  cr: () => '\r',
  lf: () => '\n',
  crlf: () => '\r\n',
  tab: () => '\t',
  chr: (a) => String.fromCharCode(parseInt(a[0], 10) || 0),
  asc: (a) => String((a[0] || '').charCodeAt(0) || ''),

  me: (a, ctx) => (ctx.client ? ctx.client.nick : ''),
  nick: (a, ctx) => ctx.event.nick || '',
  knick: (a, ctx) => ctx.event.knick || '',
  newnick: (a, ctx) => ctx.event.newnick || '',
  chan: (a, ctx) => ctx.event.chan || '',
  target: (a, ctx) => ctx.event.target || '',
  active: (a, ctx) => ctx.activeTarget || ctx.event.chan || ctx.event.target || '',
  network: (a, ctx) => (ctx.client ? ctx.client.network : ''),
  server: (a, ctx) => (ctx.client ? ctx.client.host : ''),
  address: (a, ctx) => (ctx.event.user ? `${ctx.event.user}@${ctx.event.host}` : (ctx.event.host || '')),
  fulladdress: (a, ctx) => (ctx.event.nick ? `${ctx.event.nick}!${ctx.event.user}@${ctx.event.host}` : ''),
  site: (a, ctx) => ctx.event.host || '',
  event: (a, ctx) => ctx.event.name || '',
  version: () => '7.77',
  appversion: () => 'jIRC 0.1.0',

  regex: (a, ctx) => {
    let name = 'default', str, re;
    if (a.length === 2) { str = a[0]; re = a[1]; }
    else if (a.length >= 3) { name = a[0]; str = a[1]; re = a.slice(2).join(','); }
    else return '0';
    let m = re.match(/^\/?(.*?)\/?([a-z]*)$/i);
    if (!m) return '0';
    try {
      const rx = new RegExp(m[1], m[2].includes('g') ? m[2] : m[2] + 'g');
      const matches = [...str.matchAll(rx)];
      ctx.engine.regexMatches.set(name, matches);
      return String(matches.length);
    } catch (e) { console.error(e); return '0'; }
  },
  regml: (a, ctx) => {
    let name = 'default', N = 1;
    if (a.length === 1) { N = parseInt(a[0], 10) || 1; }
    else if (a.length >= 2) { name = a[0]; N = parseInt(a[1], 10) || 1; }
    const matches = ctx.engine.regexMatches.get(name);
    if (!matches || matches.length === 0) return '0';
    const caps = matches.flatMap(m => m.slice(1));
    if (N === 0) return String(caps.length);
    return caps[N - 1] || '';
  },
  regsub: (a, ctx) => {
    let name = 'default', str, re, subtext, varName;
    if (a.length === 4) { str = a[0]; re = a[1]; subtext = a[2]; varName = a[3]; }
    else if (a.length >= 5) { name = a[0]; str = a[1]; re = a[2]; subtext = a[3]; varName = a[4]; }
    else return '0';
    let m = re.match(/^\/?(.*?)\/?([a-z]*)$/i);
    if (!m) return '0';
    try {
      const isG = m[2].includes('g');
      const rx = new RegExp(m[1], isG ? m[2] : m[2] + 'g');
      const matches = [...str.matchAll(rx)];
      ctx.engine.regexMatches.set(name, matches);
      const res = str.replace(new RegExp(m[1], m[2]), subtext); // use original flags for replace
      if (!varName.startsWith('%')) varName = '%' + varName;
      ctx.engine.setVar(varName, res, ctx, { local: ctx.locals.has(varName) });
      return String(isG ? matches.length : (matches.length > 0 ? 1 : 0));
    } catch (e) { console.error(e); return '0'; }
  },

  // script/data directory (mIRC returns it with a trailing separator so
  // `$scriptdir $+ file.ini` composes a full path). jIRC keeps scripts + their
  // data files together under the data dir's scripts folder.
  scriptdir: (a, ctx) => ctx.engine.dataDir.replace(/\/?$/, '') + '/scripts/',
  mircdir: (a, ctx) => ctx.engine.dataDir.replace(/\/?$/, '') + '/scripts/',
  mircdirfolder: (a, ctx) => ctx.engine.dataDir.replace(/\/?$/, '') + '/scripts/',
  getdir: (a, ctx) => ctx.engine.dataDir.replace(/\/?$/, '') + '/downloads/', // default download dir
  mircexe: (a, ctx) => ctx.engine.dataDir.replace(/\/?$/, '') + '/scripts/jirc',

  // ---- file paths & hostmasks ----
  nopath: (a) => String(a[0] ?? '').replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || '',
  // path portion (everything up to and including the final separator)
  nofile: (a) => {
    const s = String(a[0] ?? '').replace(/\\/g, '/');
    const i = s.lastIndexOf('/');
    return i === -1 ? '' : s.slice(0, i + 1);
  },
  // no 8.3 short names off Windows — return the path unchanged
  shortfn: (a) => String(a[0] ?? ''),
  longfn: (a) => String(a[0] ?? ''),
  // quote handling: $qt wraps in quotes if it contains a space; $noqt strips surrounding quotes
  qt: (a) => {
    const s = String(a[0] ?? '');
    if (/^".*"$/.test(s)) return s;
    return /\s/.test(s) ? `"${s}"` : s;
  },
  noqt: (a) => String(a[0] ?? '').replace(/^"(.*)"$/, '$1'),

  // ---- colours ----
  // $rgb(r,g,b) → single packed value (r + g*256 + b*65536); $rgb(N) → "r g b"
  rgb: (a) => {
    if (a.length >= 3) {
      const r = clampByte(a[0]), g = clampByte(a[1]), b = clampByte(a[2]);
      return String(r + g * 256 + b * 65536);
    }
    const v = Math.max(0, parseInt(a[0], 10) || 0);
    return `${v & 255} ${(v >> 8) & 255} ${(v >> 16) & 255}`;
  },
  // $color(name) → mIRC palette index for a standard colour name; $color(N) → the name
  color: (a) => colorLookup(a[0]),
  colour: (a) => colorLookup(a[0]),
  lof: (a, ctx) => String(ctx.engine.fileSize(a[0])),
  mask: (a) => {
    const m = String(a[0] ?? '').match(/^([^!]*)!?([^@]*)@?(.*)$/);
    const nick = m[1] || '*';
    const user = (m[2] || '*').replace(/^[~^=+-]/, '');
    const host = m[3] || '*';
    const wild = host.replace(/^[^.]+\./, '*.');
    switch (parseInt(a[1], 10) || 2) {
      case 0: return `*!${user}@${host}`;
      case 1: return `*!*${user}@${host}`;
      case 2: return `*!*@${host}`;
      case 3: return `*!*${user}@${wild}`;
      case 4: return `*!*@${wild}`;
      case 5: return `${nick}!${user}@${host}`;
      case 6: return `${nick}!*${user}@${host}`;
      case 7: return `${nick}!*@${host}`;
      case 8: return `${nick}!*${user}@${wild}`;
      case 9: return `${nick}!*@${wild}`;
      case 10: return `*!${user}@${wild}`;
      default: return `*!*@${host}`;
    }
  },

  // ---- custom @windows ----
  window: (a, ctx, prop) => ctx.engine.windowValue(a, prop),
  line: (a, ctx, prop) => ctx.engine.lineValue(a, prop),
  fline: (a, ctx) => ctx.engine.flineValue(a),
  sline: (a, ctx, prop) => ctx.engine.slineValue(a, prop),

  // ---- hash tables & file I/O (Phase 4) ----
  hget: (a, ctx, prop) => ctx.engine.hashGet(a, prop),
  hfind: (a, ctx, prop) => ctx.engine.hashFind(a, prop),
  read: (a, ctx) => ctx.engine.readFile(a),
  lines: (a, ctx) => ctx.engine.fileLines(a[0]),
  readini: (a, ctx) => ctx.engine.readIni(a[0], a[1], a[2]),
  isfile: (a, ctx) => (ctx.engine.fileExists(a[0]) ? '$true' : '$false'),
  exists: (a, ctx) => (ctx.engine.fileExists(a[0]) ? '$true' : '$false'),
  isdir: (a, ctx) => (ctx.engine.isDir(a[0]) ? '$true' : '$false'),
  // $findfile/$finddir(dir, mask, N) → Nth match (N=0 → count), recursive
  findfile: (a, ctx) => ctx.engine.findFile(a[0], a[1], a[2] ?? 1, false),
  finddir: (a, ctx) => ctx.engine.findFile(a[0], a[1], a[2] ?? 1, true),
  // $file(name) → name if it exists; $file(name).size/.ctime/.mtime/.attr for details
  file: (a, ctx, prop) => (prop ? ctx.engine.fileInfo(a[0], prop)
    : (ctx.engine.fileExists(a[0]) ? String(a[0]) : '')),
  // $ini(file,N | file,section,N | file,section,item)
  ini: (a, ctx) => ctx.engine.iniEnum(a[0], a[1], a[2]),
  // $script(N) → Nth loaded script's filename (N=0/none → count)
  script: (a, ctx) => ctx.engine.scriptName(a[0]),

  // ---- custom sockets (Phase C2) ----
  sock: (a, ctx, prop) => ctx.engine.sockets.info(a[0], a[1], prop),
  sockname: (a, ctx) => (ctx.event && ctx.event.sockname) || '',
  sockbr: (a, ctx) => String(ctx.engine.sockets.lastBr || 0),
  sockerr: (a, ctx) => String(ctx.engine._lastSockErr || 0),
  // $input(...) — modal prompt not yet wired (needs renderer round-trip); resolve to empty
  input: () => '',

  time: (a) => {
    const d = new Date();
    if (!a[0]) return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    return formatTime(a[0], d);
  },
  date: () => { const d = new Date(); return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`; },
  fulldate: () => {
    const d = new Date();
    return `${DAYS[d.getDay()].slice(0, 3)} ${MONTHS[d.getMonth()].slice(0, 3)} ${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} ${d.getFullYear()}`;
  },
  day: () => DAYS[new Date().getDay()],
  ctime: () => String(Math.floor(Date.now() / 1000)),
  ticks: () => String(Date.now()),
  asctime: (a) => {
    const t = a[0] ? new Date(num(a[0]) * 1000) : new Date();
    return a[1] ? formatTime(a[1], t) : t.toString();
  },
  duration: (a) => {
    let s = Math.floor(num(a[0]));
    const parts = [];
    const w = Math.floor(s / 604800); s %= 604800;
    const d = Math.floor(s / 86400); s %= 86400;
    const h = Math.floor(s / 3600); s %= 3600;
    const m = Math.floor(s / 60); s %= 60;
    if (w) parts.push(`${w}wk${w > 1 ? 's' : ''}`);
    if (d) parts.push(`${d}day${d > 1 ? 's' : ''}`);
    if (h) parts.push(`${h}hr${h > 1 ? 's' : ''}`);
    if (m) parts.push(`${m}min${m > 1 ? 's' : ''}`);
    if (s || !parts.length) parts.push(`${s}sec${s !== 1 ? 's' : ''}`);
    return parts.join(' ');
  },

  rand: (a) => {
    const lo = a[0], hi = a[1];
    if (/^-?\d+$/.test(lo) && /^-?\d+$/.test(hi)) {
      const l = parseInt(lo, 10), h = parseInt(hi, 10);
      return String(l + Math.floor(Math.random() * (h - l + 1)));
    }
    // letter range e.g. $rand(a,z)
    const l = (lo || 'a').charCodeAt(0), h = (hi || 'z').charCodeAt(0);
    return String.fromCharCode(l + Math.floor(Math.random() * (h - l + 1)));
  },
  calc: (a, ctx, prop, engine) => String(engine.calc(a.join(','))),
  abs: (a) => String(Math.abs(num(a[0]))),
  int: (a) => String(Math.trunc(num(a[0]))),
  round: (a) => {
    const p = a[1] !== undefined ? parseInt(a[1], 10) : 0;
    return String(num(a[0]).toFixed(p));
  },
  floor: (a) => String(Math.floor(num(a[0]))),
  ceil: (a) => String(Math.ceil(num(a[0]))),
  sqrt: (a) => String(Math.sqrt(num(a[0]))),
  base: (a) => {
    const [n, from, to, pad] = a;
    let v = parseInt(String(n), parseInt(from, 10) || 10);
    if (isNaN(v)) v = 0;
    let out = v.toString(parseInt(to, 10) || 10).toUpperCase();
    if (pad) out = out.padStart(parseInt(pad, 10), '0');
    return out;
  },

  len: (a) => String(String(a[0] ?? '').length),
  upper: (a) => String(a[0] ?? '').toUpperCase(),
  lower: (a) => String(a[0] ?? '').toLowerCase(),
  left: (a) => {
    const s = String(a[0] ?? ''); const n = parseInt(a[1], 10) || 0;
    return n < 0 ? s.slice(0, s.length + n) : s.slice(0, n);
  },
  right: (a) => {
    const s = String(a[0] ?? ''); const n = parseInt(a[1], 10) || 0;
    // $right(text,N) = last N chars; $right(text,-N) = text minus first N chars
    return n < 0 ? s.slice(-n) : s.slice(Math.max(0, s.length - n));
  },
  mid: (a) => {
    const s = String(a[0] ?? '');
    let start = parseInt(a[1], 10) || 1;
    if (start < 0) start = s.length + start + 1;
    const n = a[2] !== undefined ? parseInt(a[2], 10) : undefined;
    const from = Math.max(0, start - 1);
    return n === undefined ? s.slice(from) : s.slice(from, from + n);
  },
  pos: (a) => {
    const s = String(a[0] ?? '').toLowerCase(); const sub = String(a[1] ?? '').toLowerCase();
    const which = a[2] !== undefined ? parseInt(a[2], 10) : 1;
    if (!sub) return '';
    let idx = -1, found = 0;
    while ((idx = s.indexOf(sub, idx + 1)) !== -1) {
      found++;
      if (which !== 0 && found === which) return String(idx + 1);
    }
    return which === 0 ? String(found) : '';
  },
  count: (a) => {
    const s = String(a[0] ?? '').toLowerCase();
    let total = 0;
    for (let i = 1; i < a.length; i++) {
      const sub = String(a[i] ?? '').toLowerCase();
      if (!sub) continue;
      let idx = -1;
      while ((idx = s.indexOf(sub, idx + 1)) !== -1) total++;
    }
    return String(total);
  },
  replace: (a) => {
    let s = String(a[0] ?? '');
    for (let i = 1; i + 1 < a.length; i += 2) {
      const find = String(a[i]);
      if (!find) continue;
      s = s.split(new RegExp(escapeRe(find), 'gi')).join(String(a[i + 1]));
    }
    return s;
  },
  remove: (a) => {
    let s = String(a[0] ?? '');
    for (let i = 1; i < a.length; i++) {
      const find = String(a[i]);
      if (!find) continue;
      s = s.split(new RegExp(escapeRe(find), 'gi')).join('');
    }
    return s;
  },
  strip: (a) => String(a[0] ?? '').replace(/[\x02\x1D\x1F\x16\x0F]|\x03(\d{1,2}(,\d{1,2})?)?/g, ''),
  str: (a) => String(a[0] ?? '').repeat(Math.max(0, parseInt(a[1], 10) || 0)),
  iif: (a, ctx, prop, engine) => (engine.evalCond(a[0], ctx) ? (a[1] ?? '') : (a[2] ?? '')),
  ifmatch: (a, ctx) => ctx.event.match || '',

  gettok: (a) => {
    const list = toks(a[0] ?? '', a[2] ?? 32);
    const spec = String(a[1] ?? '1');
    if (spec.includes('-')) {
      const [s, e] = spec.split('-');
      const start = (parseInt(s, 10) || 1) - 1;
      const end = e === '' ? list.length : parseInt(e, 10);
      const sep = String.fromCharCode(parseInt(a[2], 10) || 32);
      return list.slice(start, end).join(sep);
    }
    let n = parseInt(spec, 10) || 1;
    if (n < 0) n = list.length + n + 1;
    return list[n - 1] ?? '';
  },
  numtok: (a) => String(toks(a[0] ?? '', a[1] ?? 32).length),
  deltok: (a) => {
    const sep = String.fromCharCode(parseInt(a[2], 10) || 32);
    const list = toks(a[0] ?? '', a[2] ?? 32);
    const spec = String(a[1] ?? '1');
    if (spec.includes('-')) {
      const [s, e] = spec.split('-');
      const start = (parseInt(s, 10) || 1) - 1;
      const end = e === '' ? list.length : parseInt(e, 10);
      if (start >= 0) list.splice(start, Math.max(0, end - start));
    } else {
      let n = parseInt(spec, 10) || 1;
      if (n < 0) n = list.length + n + 1;
      if (n >= 1 && n <= list.length) list.splice(n - 1, 1);
    }
    return list.join(sep);
  },
  addtok: (a) => {
    const sep = String.fromCharCode(parseInt(a[2], 10) || 32);
    const list = toks(a[0] ?? '', a[2] ?? 32);
    const t = String(a[1] ?? '');
    if (!list.some((x) => x.toLowerCase() === t.toLowerCase())) list.push(t);
    return list.join(sep);
  },
  remtok: (a) => {
    const sep = String.fromCharCode(parseInt(a[3] ?? a[2], 10) || 32);
    const list = toks(a[0] ?? '', a[3] ?? a[2] ?? 32);
    const t = String(a[1] ?? '').toLowerCase();
    const idx = list.findIndex((x) => x.toLowerCase() === t);
    if (idx !== -1) list.splice(idx, 1);
    return list.join(sep);
  },
  findtok: (a) => {
    const list = toks(a[0] ?? '', a[3] ?? a[2] ?? 32);
    const t = String(a[1] ?? '').toLowerCase();
    const idx = list.findIndex((x) => x.toLowerCase() === t);
    return idx === -1 ? '' : String(idx + 1);
  },
  istok: (a) => {
    const list = toks(a[0] ?? '', a[2] ?? 32);
    const t = String(a[1] ?? '').toLowerCase();
    return list.some((x) => x.toLowerCase() === t) ? '$true' : '$false';
  },

  // channel/user info
  comchan: () => '',
  usermode: (a, ctx) => '',
  chantopic: (a, ctx) => {
    const ch = ctx.client && ctx.client.chan(a[0] || ctx.event.chan);
    return ch ? ch.topic : '';
  },
  nickcount: (a, ctx) => {
    const ch = ctx.client && ctx.client.chan(a[0] || ctx.event.chan);
    return ch ? String(ch.users.size) : '0';
  },
  snick: () => '',
  timestamp: () => { const d = new Date(); return `[${pad2(d.getHours())}:${pad2(d.getMinutes())}]`; },

  // dialogs — the engine owns the state, see engine.js
  dname: (a, ctx) => ctx.event.dname || '',
  devent: (a, ctx) => ctx.event.devent || '',
  did: (a, ctx, prop, engine) => engine.didValue(a, ctx, prop),
  dialog: (a, ctx, prop, engine) => engine.dialogValue(a, prop),
};

// $nick(#chan,N) style — needs prop support; handled specially in engine.

function formatTime(fmt, d) {
  return fmt
    .replace(/HH/g, pad2(d.getHours()))
    .replace(/nn/g, pad2(d.getMinutes()))
    .replace(/ss/g, pad2(d.getSeconds()))
    .replace(/dddd/g, DAYS[d.getDay()])
    .replace(/ddd/g, DAYS[d.getDay()].slice(0, 3))
    .replace(/dd/g, pad2(d.getDate()))
    .replace(/mmmm/g, MONTHS[d.getMonth()])
    .replace(/mmm/g, MONTHS[d.getMonth()].slice(0, 3))
    .replace(/mm/g, pad2(d.getMonth() + 1))
    .replace(/yyyy/g, String(d.getFullYear()))
    .replace(/yy/g, String(d.getFullYear()).slice(-2))
    .replace(/h/g, String(((d.getHours() + 11) % 12) + 1))
    .replace(/tt/g, d.getHours() >= 12 ? 'pm' : 'am');
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

module.exports = { identifiers };
