'use strict';
const fs = require('fs');
const path = require('path');
const { parseScript, parseBlock } = require('./script-parser');
const { identifiers } = require('./identifiers');
const { SocketManager } = require('./sockets');

const SIG_NONE = null;

// mIRC commands jIRC recognises but doesn't implement. Swallowed silently so
// scripts that use custom windows / lists / sockets / DCC internals don't blast
// them at the IRC server as raw text (which causes 421 spam and throttling).
const UNIMPLEMENTED_CMDS = new Set([
  // window extras jIRC doesn't model (custom @windows themselves ARE supported)
  'bline', 'renwin', 'closemsg', 'linesep', 'drawtext', 'cleartext',
  // user/level/notify lists
  'auser', 'ruser', 'guser', 'disable', 'enable', 'notify', 'unnotify',
  'ame', 'amsg', 'ignore', 'unignore',
  // buffers / files beyond what we support
  'filter', 'loadbuf', 'savebuf', 'flushini', 'remini', 'saveini',
  // DCC internals / sound / external
  'dcc', 'fsend', 'pdcc', 'sound', 'splay', 'play', 'beep', 'run', 'dll', 'com',
  // sockets
  'sockopen', 'socklisten', 'sockwrite', 'sockclose', 'sockudp', 'sockrename',
  // IAL / hashing extras
  'ial', 'ialclear', 'ialfill',
]);

/**
 * MslEngine — executes mIRC Scripting Language.
 *
 * host interface:
 *   echo({client, target, text, kind})   -> display a line in a buffer
 *   scriptError(text)                    -> display a script error
 *   getActiveTarget(client)              -> the buffer the user is looking at
 */
class MslEngine {
  constructor(host, dataDir) {
    this.host = host;
    this.dataDir = dataDir;
    this.scripts = new Map();   // file -> {aliases, events}
    this.globals = new Map();   // %vars
    this.timers = new Map();    // name -> {handle, reps, fired, interval, cmds, client}
    this.openDialogs = new Map(); // lowername -> {name, title, table, client, controls: Map(id -> state)}
    this.regexMatches = new Map(); // name -> matches[]
    this.hashTables = new Map();   // lowername -> { name, data: Map(item -> value) }
    this.customWindows = new Map(); // lowername -> { name, title, lines:[], selected:Set, x,y,w,h, listbox, hidden }
    this.sockets = new SocketManager(this); // Phase C2 custom sockets
    this._saveTimer = null;
    this._loadVars();
  }

  // ---------- Phase 5b: custom @windows ----------

  _win(name) { return this.customWindows.get(String(name || '').toLowerCase()) || null; }
  _hostWin(method, payload) { if (typeof this.host[method] === 'function') this.host[method](payload); }

  _serializeWin(w) {
    return {
      name: w.name, title: w.title, lines: w.lines.slice(),
      selected: [...w.selected], x: w.x, y: w.y, w: w.w, h: w.h,
      listbox: w.listbox, hidden: w.hidden,
    };
  }

  // /window [-switches] @name [x y w h] — create/close/activate a custom window
  _windowCommand(toks) {
    let sw = '';
    while (toks[0] && toks[0].startsWith('-')) sw += toks.shift().slice(1).toLowerCase();
    const name = toks.shift();
    if (!name || name[0] !== '@') return SIG_NONE; // jIRC only models custom @windows
    const key = name.toLowerCase();

    if (sw.includes('c')) {
      if (this.customWindows.delete(key)) this._hostWin('windowClose', { name });
      return SIG_NONE;
    }
    const nums = toks.filter((t) => /^-?\d+$/.test(t)).map((n) => parseInt(n, 10));
    let w = this.customWindows.get(key);
    if (!w) {
      w = { name, title: name, lines: [], selected: new Set(), x: -1, y: -1, w: -1, h: -1,
        listbox: sw.includes('l'), hidden: sw.includes('h') };
      if (nums.length >= 4) [w.x, w.y, w.w, w.h] = nums;
      this.customWindows.set(key, w);
      this._hostWin('windowOpen', this._serializeWin(w));
    } else if (nums.length >= 4) {
      [w.x, w.y, w.w, w.h] = nums;
      this._hostWin('windowUpdate', this._serializeWin(w));
    }
    if (sw.includes('a')) this._hostWin('windowActivate', { name });
    return SIG_NONE;
  }

  // shared line-editing for /aline /dline /iline /rline /cline /sline / clear @
  _lineCommand(cmd, toks) {
    // strip switches and a leading colour number (aline/cline accept `[N]`)
    while (toks[0] && toks[0].startsWith('-')) toks.shift();
    if ((cmd === 'aline' || cmd === 'cline') && /^\d{1,2}$/.test(toks[0] || '') && (toks[1] || '')[0] === '@') toks.shift();
    const name = toks.shift();
    const w = this._win(name);
    if (!w) return SIG_NONE;
    const push = () => this._hostWin('windowUpdate', this._serializeWin(w));

    switch (cmd) {
      case 'aline': w.lines.push(toks.join(' ')); push(); break;
      case 'iline': {
        const n = parseInt(toks.shift(), 10);
        if (n >= 1) { w.lines.splice(n - 1, 0, toks.join(' ')); push(); }
        break;
      }
      case 'rline': {
        const n = parseInt(toks.shift(), 10);
        if (n >= 1) { w.lines[n - 1] = toks.join(' '); push(); }
        break;
      }
      case 'dline': {
        // @win N  or  @win N1-N2
        for (const spec of (toks[0] || '').split(',')) {
          const m = spec.match(/^(\d+)(?:-(\d+))?$/);
          if (!m) continue;
          const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
          for (let i = Math.min(b, w.lines.length); i >= a; i--) w.lines.splice(i - 1, 1);
        }
        w.selected.clear();
        push();
        break;
      }
      case 'cline': break; // per-line colour: accepted, not tracked
      case 'sline': {
        const n = parseInt(toks[0], 10);
        if (n >= 1 && n <= w.lines.length) { w.selected.add(n); push(); }
        break;
      }
      case 'clear': w.lines.length = 0; w.selected.clear(); push(); break;
    }
    return SIG_NONE;
  }

  // renderer reports a click/selection on a custom-window line
  windowLineEvent({ name, event, line }) {
    const w = this._win(name);
    if (!w) return;
    line = parseInt(line, 10) || 0;
    if (event === 'sclick' || event === 'lbclick') { w.selected = new Set(line ? [line] : []); }
    // fire `menu @name` handling happens renderer-side via the popup; here we
    // just keep the mirror's selection in sync.
  }

  // $window(@name)|$window(N)|$window(@name).title
  windowValue(args, prop) {
    const a0 = args[0];
    if (/^-?\d+$/.test(String(a0).trim())) {
      const names = [...this.customWindows.values()].map((w) => w.name);
      const n = parseInt(a0, 10);
      return n === 0 ? String(names.length) : (names[n - 1] ?? '');
    }
    const w = this._win(a0);
    if (!w) return '';
    if (prop === 'title') return w.title;
    return w.name; // exists
  }

  // $line(@name,N) → Nth line (1-based); N=0 → count; .ln → line number
  lineValue(args, prop) {
    const w = this._win(args[0]);
    if (!w) return '';
    const n = parseInt(args[1], 10);
    if (n === 0) return String(w.lines.length);
    if (prop === 'ln') return n >= 1 && n <= w.lines.length ? String(n) : '0';
    return w.lines[n - 1] ?? '';
  }

  // $fline(@name,wildtext,N) → line number of the Nth matching line (0 = none)
  flineValue(args) {
    const w = this._win(args[0]);
    if (!w) return '0';
    const pattern = String(args[1] ?? '');
    const nth = parseInt(args[2], 10) || 1;
    let count = 0;
    for (let i = 0; i < w.lines.length; i++) {
      if (wildMatch(pattern, w.lines[i])) { if (++count === nth) return String(i + 1); }
    }
    return '0';
  }

  // $sline(@name,N) → text of Nth selected line; N=0 → count; .ln → line number
  slineValue(args, prop) {
    const w = this._win(args[0]);
    if (!w) return '';
    const sel = [...w.selected].sort((a, b) => a - b);
    const n = parseInt(args[1], 10);
    if (n === 0) return String(sel.length);
    const ln = sel[n - 1];
    if (ln === undefined) return '';
    return prop === 'ln' ? String(ln) : (w.lines[ln - 1] ?? '');
  }

  // ---------- Phase 4: hash tables & file I/O ----------

  _hashTable(name, create = false) {
    const key = String(name || '').toLowerCase();
    if (!key) return null;
    if (!this.hashTables.has(key) && create) this.hashTables.set(key, { name: String(name), data: new Map() });
    return this.hashTables.get(key) || null;
  }

  // resolve a script file path relative to the data dir (absolute paths pass through)
  _resolveFile(p) {
    p = String(p || '');
    if (!p) return null;
    return path.isAbsolute(p) ? p : path.join(this.dataDir, p);
  }

  /** $hget(table, item) → data · $hget(table, N).item/.data → Nth · N=0 → count */
  hashGet(args, prop) {
    const t = this._hashTable(args[0]);
    if (!t) return '';
    const sel = args[1];
    if (sel !== undefined && /^\d+$/.test(String(sel).trim())) {
      const n = parseInt(sel, 10);
      const items = [...t.data.keys()];
      if (n === 0) return String(items.length);
      const item = items[n - 1];
      if (item === undefined) return '';
      return prop === 'data' ? t.data.get(item) : item;
    }
    return t.data.has(sel) ? t.data.get(sel) : '';
  }

  /** $hfind(table, pattern, N, method).data — method: w/W wildcard, r/R regex (upper = match data) */
  hashFind(args, prop) {
    const t = this._hashTable(args[0]);
    if (!t) return '';
    const pattern = String(args[1] ?? '');
    const n = parseInt(args[2], 10) || 0;
    const method = String(args[3] || 'w');
    const matchData = method === method.toUpperCase() && method !== method.toLowerCase();
    const useRegex = method.toLowerCase() === 'r';
    let re = null;
    if (useRegex) { try { re = new RegExp(pattern); } catch (_) { return ''; } }
    const test = (s) => (useRegex ? re.test(s) : wildMatch(pattern, s));
    const hits = [];
    for (const [item, data] of t.data) {
      if (test(matchData ? data : item)) hits.push(item);
    }
    if (n === 0) return String(hits.length);
    const item = hits[n - 1];
    if (item === undefined) return '';
    return prop === 'data' ? t.data.get(item) : item;
  }

  _hashSave(name, file) {
    const t = this._hashTable(name);
    const p = this._resolveFile(file);
    if (!t || !p) return;
    try {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const out = [...t.data].map(([k, v]) => `${k}\t${v}`).join('\n');
      fs.writeFileSync(p, out);
    } catch (e) { this.host.scriptError(`/hsave: ${e.message}`); }
  }

  _hashLoad(name, file) {
    const p = this._resolveFile(file);
    if (!p) return;
    const t = this._hashTable(name, true);
    try {
      for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
        if (!line) continue;
        const tab = line.indexOf('\t');
        if (tab === -1) t.data.set(line, '');
        else t.data.set(line.slice(0, tab), line.slice(tab + 1));
      }
    } catch (e) { this.host.scriptError(`/hload: ${e.message}`); }
  }

  fileExists(file) {
    const p = this._resolveFile(file);
    try { return !!p && fs.existsSync(p); } catch (_) { return false; }
  }

  _readLines(file) {
    const p = this._resolveFile(file);
    if (!p) return null;
    let lines;
    try { lines = fs.readFileSync(p, 'utf8').split(/\r?\n/); } catch (_) { return null; }
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  fileLines(file) {
    const lines = this._readLines(file);
    return String(lines ? lines.length : 0);
  }

  fileSize(file) {
    const p = this._resolveFile(file);
    try { return p ? fs.statSync(p).size : 0; } catch (_) { return 0; }
  }

  /** $read(file) random · $read(file,N) line N · $read(file,w,wild[,N]) · $read(file,s,text[,N]) */
  readFile(args) {
    const lines = this._readLines(args[0]);
    if (!lines || !lines.length) return '';
    const a1 = args[1];
    if (a1 !== undefined && /^\d+$/.test(String(a1).trim())) {
      const n = parseInt(a1, 10);
      return n === 0 ? String(lines.length) : (lines[n - 1] ?? '');
    }
    const mode = String(a1 || '').toLowerCase();
    if (mode === 'w' || mode === 's') {
      const needle = String(args[2] ?? '');
      const nth = parseInt(args[3], 10) || 1;
      const matched = lines.filter((l) => mode === 'w' ? wildMatch(needle, l) : l.toLowerCase().includes(needle.toLowerCase()));
      return matched[nth - 1] ?? '';
    }
    // random line (mIRC skips a leading numeric line-count marker; we keep it simple)
    return lines[Math.floor(this._rand() * lines.length)] ?? '';
  }

  // deterministic-friendly rng hook (overridable in tests)
  _rand() { return Math.random(); }

  _writeCmd(toks) {
    let i = 0;
    let clear = false, deleteLine = 0, overwriteLine = 0;
    while (toks[i] && toks[i].startsWith('-')) {
      const sw = toks[i];
      if (sw.includes('c')) clear = true;
      const dl = sw.match(/dl?(\d+)/); if (dl) deleteLine = parseInt(dl[1], 10);
      const ol = sw.match(/l(\d+)/); if (ol) overwriteLine = parseInt(ol[1], 10);
      i++;
    }
    const file = toks[i]; const text = toks.slice(i + 1).join(' ');
    const p = this._resolveFile(file);
    if (!p) return SIG_NONE;
    try {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      let lines = clear ? [] : (this._readLines(file) || []);
      if (deleteLine > 0) { lines.splice(deleteLine - 1, 1); }
      else if (overwriteLine > 0) { lines[overwriteLine - 1] = text; }
      else if (text.length || !clear) { lines.push(text); }
      fs.writeFileSync(p, lines.join('\n'));
    } catch (e) { this.host.scriptError(`/write: ${e.message}`); }
    return SIG_NONE;
  }

  _parseIni(p) {
    const sections = {};
    let cur = null;
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch (_) { return sections; }
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith(';')) continue;
      const sec = line.match(/^\[(.*)\]$/);
      if (sec) { cur = sec[1]; sections[cur] = sections[cur] || {}; continue; }
      const eq = line.indexOf('=');
      if (eq !== -1 && cur !== null) sections[cur][line.slice(0, eq)] = line.slice(eq + 1);
    }
    return sections;
  }

  readIni(file, section, item) {
    const p = this._resolveFile(file);
    if (!p) return '';
    const secs = this._parseIni(p);
    const s = secs[section];
    if (!s) return '';
    if (item === undefined || item === '') return Object.keys(s).join(' ');
    return s[item] ?? '';
  }

  /**
   * $ini enumeration.
   *   $ini(file, N)            → name of the Nth [section]   (N=0 → section count)
   *   $ini(file, section, N)   → name of the Nth item        (N=0 → item count)
   *   $ini(file, section, item)→ N of that item, else 0
   */
  iniEnum(file, section, item) {
    const p = this._resolveFile(file);
    if (!p) return '';
    const secs = this._parseIni(p);
    // two-arg form: enumerate sections
    if (item === undefined || item === '') {
      const names = Object.keys(secs);
      if (/^\d+$/.test(String(section).trim())) {
        const n = parseInt(section, 10);
        return n === 0 ? String(names.length) : (names[n - 1] ?? '');
      }
      return '';
    }
    // three-arg form: enumerate items within a section
    const s = secs[section];
    if (!s) return '';
    const keys = Object.keys(s);
    if (/^\d+$/.test(String(item).trim())) {
      const n = parseInt(item, 10);
      return n === 0 ? String(keys.length) : (keys[n - 1] ?? '');
    }
    const idx = keys.indexOf(String(item));
    return String(idx === -1 ? 0 : idx + 1);
  }

  isDir(p) {
    const rp = this._resolveFile(p);
    try { return !!rp && fs.statSync(rp).isDirectory(); } catch (_) { return false; }
  }

  /** $file(name).prop — size (default) / ctime / mtime / attr / shortfn */
  fileInfo(name, prop) {
    const p = this._resolveFile(name);
    if (!p) return '';
    let st;
    try { st = fs.statSync(p); } catch (_) { return ''; }
    switch ((prop || '').toLowerCase()) {
      case '': case 'size': return String(st.size);
      case 'ctime': return String(Math.floor(st.ctimeMs / 1000));
      case 'mtime': return String(Math.floor(st.mtimeMs / 1000));
      case 'shortfn': case 'longfn': return p;   // no 8.3 names off Windows
      case 'attr': {                              // best-effort mIRC-style attr letters
        let s = '';
        if (st.isDirectory()) s += 'd';
        try { fs.accessSync(p, fs.constants.W_OK); } catch (_) { s += 'r'; }
        return s;
      }
      default: return '';
    }
  }

  /**
   * $findfile/$finddir(dir, mask, N) → Nth match's full path (N=0 → count).
   * Recurses into subdirectories, matching the wildcard mask on the base name.
   */
  findFile(dir, mask, n, wantDir) {
    const base = this._resolveFile(dir);
    if (!base) return '';
    const rx = wildToRegex(mask || '*');
    const hits = [];
    const MAX = 20000; // guard against pathological trees
    const walk = (d) => {
      if (hits.length >= MAX) return;
      let entries;
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
      for (const e of entries) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) {
          if (wantDir && rx.test(e.name)) hits.push(full);
          walk(full);
        } else if (!wantDir && rx.test(e.name)) {
          hits.push(full);
        }
        if (hits.length >= MAX) return;
      }
    };
    walk(base);
    const idx = parseInt(n, 10);
    if (idx === 0) return String(hits.length);
    return hits[idx - 1] ?? '';
  }

  /** $script(N) → Nth loaded script's filename · $script(0) → count · no arg → count */
  scriptName(n) {
    const names = [...this.scripts.keys()];
    const idx = parseInt(n, 10);
    if (isNaN(idx) || idx === 0) return String(names.length);
    return names[idx - 1] ?? '';
  }

  _writeIni(file, section, item, value) {
    const p = this._resolveFile(file);
    if (!p) return;
    const secs = this._parseIni(p);
    (secs[section] = secs[section] || {})[item] = value;
    const out = Object.entries(secs)
      .map(([name, kv]) => `[${name}]\n` + Object.entries(kv).map(([k, v]) => `${k}=${v}`).join('\n'))
      .join('\n\n');
    try {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, out + '\n');
    } catch (e) { this.host.scriptError(`/writeini: ${e.message}`); }
  }

  // ---------- script management ----------

  loadScript(name, src) {
    // $& line continuation
    src = src.replace(/\s\$&\s*\r?\n\s*/g, ' ');
    const parsed = parseScript(src, name);
    this.scripts.set(name, parsed);
    for (const err of parsed.errors) this.host.scriptError(err);
    return { aliases: parsed.aliases.size, events: parsed.events.length, errors: parsed.errors };
  }

  unloadScript(name) { this.scripts.delete(name); }

  findAlias(name) {
    name = name.toLowerCase();
    for (const s of this.scripts.values()) {
      if (s.aliases.has(name)) return s.aliases.get(name);
    }
    return null;
  }

  // ---------- variables ----------

  _varsPath() { return path.join(this.dataDir, 'vars.json'); }

  _loadVars() {
    try {
      const raw = JSON.parse(fs.readFileSync(this._varsPath(), 'utf8'));
      for (const [k, v] of Object.entries(raw)) this.globals.set(k, String(v));
    } catch (_) { /* first run */ }
  }

  _saveVars() {
    if (!this.dataDir) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      try {
        const fs = require('fs');
        fs.mkdirSync(this.dataDir, { recursive: true });
        fs.writeFileSync(this._varsPath(), JSON.stringify(Object.fromEntries(this.globals), null, 2));
      } catch (e) { this.host.scriptError(`vars save failed: ${e.message}`); }
    }, 800);
  }

  getVar(name, ctx) {
    if (ctx && ctx.locals.has(name)) return ctx.locals.get(name);
    return this.globals.has(name) ? this.globals.get(name) : '';
  }

  setVar(name, value, ctx, { local = false, unsetAfter = 0 } = {}) {
    value = String(value);
    if (local || (ctx && ctx.locals.has(name))) {
      ctx.locals.set(name, value);
    } else {
      this.globals.set(name, value);
      this._saveVars();
      if (unsetAfter > 0) setTimeout(() => { this.globals.delete(name); this._saveVars(); }, unsetAfter * 1000);
    }
  }

  // ---------- context ----------

  makeCtx(client, event = {}, paramsText = '') {
    return {
      client,
      event,                       // {name, nick, user, host, chan, target, text, ...}
      params: paramsText.length ? paramsText.split(/ +/) : [],
      paramsText,
      locals: new Map(),
      returnValue: '',
      halted: false,
      depth: 0,
      activeTarget: this.host.getActiveTarget(client),
      engine: this,
    };
  }

  // ---------- token evaluation ----------

  // Split text into tokens: spaces separate, but parentheses bind.
  tokenize(text) {
    const toks = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      if (c === ' ' && depth === 0) {
        if (cur.length) toks.push(cur);
        cur = '';
      } else cur += c;
    }
    if (cur.length) toks.push(cur);
    return toks;
  }

  evalText(text, ctx) {
    if (!text) return '';
    const toks = this.tokenize(text);
    const out = [];
    for (const t of toks) out.push({ raw: t, val: this.evalToken(t, ctx) });

    // $+ joining
    const joined = [];
    for (let i = 0; i < out.length; i++) {
      if (out[i].raw === '$+') {
        if (joined.length && out[i + 1]) {
          joined[joined.length - 1] += out[i + 1].val;
          i++;
        }
      } else joined.push(out[i].val);
    }
    return joined.join(' ');
  }

  evalToken(tok, ctx) {
    if (tok === '$+') return tok;

    // bare `#` = the current channel (mIRC identifier)
    if (tok === '#') {
      if (ctx.event && ctx.event.chan) return ctx.event.chan;
      if (ctx.activeTarget && (ctx.activeTarget[0] === '#' || ctx.activeTarget[0] === '&')) return ctx.activeTarget;
      return '';
    }

    if (tok.startsWith('%')) {
      // dynamic names: %var [$+ suffix] handled at $+ stage; here plain lookup
      return this.getVar(tok, ctx);
    }

    if (tok.startsWith('$')) {
      return this.evalIdentifier(tok, ctx);
    }
    return tok;
  }

  evalIdentifier(tok, ctx) {
    // $$N → required, treat as $N
    let body = tok.slice(1);
    if (body.startsWith('$')) body = body.slice(1);
    if (body.startsWith('!')) body = body.slice(1); // $!ident — no deferred eval in v0

    // $+(a,b,c) concatenation
    if (body.startsWith('+(') && body.endsWith(')')) {
      return this.splitArgs(body.slice(2, -1))
        .map((a) => this.evalText(a.trim(), ctx)).join('');
    }

    // Parameters: $0, $1, $2-, $3-5, $1-
    let m = body.match(/^(\d+)(-(\d*)?)?$/);
    if (m) {
      const p = ctx.params;
      if (body === '0') return String(p.length);
      const start = parseInt(m[1], 10);
      if (!m[2]) return p[start - 1] ?? '';
      const end = m[3] ? parseInt(m[3], 10) : p.length;
      return p.slice(start - 1, end).join(' ');
    }

    // $v1 / $v2 — operands of the last if-comparison
    if (body === 'v1') return ctx.v1 ?? '';
    if (body === 'v2') return ctx.v2 ?? '';

    // name(args).prop
    m = body.match(/^([A-Za-z_][\w]*)(\((.*)\))?(\.([\w]+))?$/s);
    if (!m) return '';
    const name = m[1].toLowerCase();
    const argStr = m[3];
    const prop = m[5] || null;

    let args = [];
    if (argStr !== undefined) {
      args = this.splitArgs(argStr).map((a) => this.evalText(a.trim(), ctx));
    }

    // $+(a,b,c)
    if (name === 'iif') {
      // args need raw condition — re-split without evaluating cond twice is fine;
      // identifiers.iif evaluates the (already evaluated) condition text again,
      // so pass raw first arg instead:
      const rawArgs = this.splitArgs(argStr || '').map((a) => a.trim());
      const condTrue = this.evalCond(rawArgs[0] || '', ctx);
      const pick = condTrue ? rawArgs[1] : rawArgs[2];
      return pick !== undefined ? this.evalText(pick, ctx) : '';
    }

    if (name === 'eval') return args[0] ?? '';

    // $nick(#chan,N) — positional channel nick access
    if (name === 'nick' && args.length >= 2) {
      const ch = ctx.client && ctx.client.chan(args[0]);
      if (!ch) return '';
      const nicks = [...ch.users.keys()];
      const n = parseInt(args[1], 10);
      if (n === 0) return String(nicks.length);
      return nicks[n - 1] ?? '';
    }

    // user-defined alias as identifier
    const alias = this.findAlias(name);
    if (alias && !(name in identifiers)) {
      return this.runAliasBlock(alias, args.join(' '), ctx);
    }

    const fn = identifiers[name];
    if (fn) {
      try { return String(fn(args, ctx, prop, this) ?? ''); }
      catch (e) { this.host.scriptError(`$${name}: ${e.message}`); return ''; }
    }

    if (alias) return this.runAliasBlock(alias, args.join(' '), ctx);

    this.host.scriptError(`Unknown identifier: $${name}`);
    return '';
  }

  splitArgs(s) {
    const args = [];
    let cur = '';
    let depth = 0;
    for (const c of s) {
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      if (c === ',' && depth === 0) { args.push(cur); cur = ''; }
      else cur += c;
    }
    if (s.length || cur.length) args.push(cur);
    return args;
  }

  // ---------- menus ----------

  buildMenu(menuName, ctx) {
    const nodes = [];
    menuName = menuName.toLowerCase();
    for (const s of this.scripts.values()) {
      for (const m of s.menus) {
        // a menu can target several types, e.g. `menu nicklist,channel { }`
        if (m.name.split(',').some((n) => n.trim() === menuName)) nodes.push(...m.nodes);
      }
    }

    const evaluateMenu = (list) => {
      const result = [];
      for (const n of list) {
        if (n.separator) { result.push(null); continue; }
        const caption = this.evalText(n.label, ctx).trim();
        if (!caption) continue;
        if (n.submenu) {
          const sub = evaluateMenu(n.submenu);
          if (sub.length) result.push({ label: caption, submenu: sub });
        } else {
          result.push({ label: caption, command: n.command });
        }
      }
      // trim leading/trailing/duplicate separators
      while (result.length && result[0] === null) result.shift();
      while (result.length && result[result.length - 1] === null) result.pop();
      return result;
    };

    return evaluateMenu(nodes);
  }

  /** Run a menu item's command line (may contain `|` statement separators). */
  runMenuCommand(command, ctx) {
    try { this.runBlock(parseBlock(command), ctx); }
    catch (e) { this.host.scriptError(`menu command: ${e.message}`); }
  }

  // ---------- conditions ----------

  evalCond(text, ctx) {
    text = String(text).trim();
    if (!text) return false;
    return this._condOr(text, ctx);
  }

  _splitTopLevel(text, op) {
    const parts = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && text.startsWith(op, i) &&
          (text[i - 1] === ' ' || text[i - 1] === ')') &&
          (text[i + op.length] === ' ' || text[i + op.length] === '(')) {
        parts.push(cur); cur = ''; i += op.length - 1;
      } else cur += c;
    }
    parts.push(cur);
    return parts;
  }

  _condOr(text, ctx) {
    const parts = this._splitTopLevel(text, '||');
    if (parts.length > 1) return parts.some((p) => this._condAnd(p.trim(), ctx));
    return this._condAnd(text.trim(), ctx);
  }

  _condAnd(text, ctx) {
    const parts = this._splitTopLevel(text, '&&');
    if (parts.length > 1) return parts.every((p) => this._condAtom(p.trim(), ctx));
    return this._condAtom(text.trim(), ctx);
  }

  _condAtom(text, ctx) {
    text = text.trim();
    let negate = false;
    while (text.startsWith('!') && (text[1] === '(' || text[1] === '%' || text[1] === '$')) {
      negate = !negate;
      text = text.slice(1).trim();
    }
    // strip a fully-wrapping paren pair
    while (text.startsWith('(') && this._matchingParen(text) === text.length - 1) {
      text = text.slice(1, -1).trim();
      // re-check for || && inside
      if (this._splitTopLevel(text, '||').length > 1 || this._splitTopLevel(text, '&&').length > 1) {
        const r = this._condOr(text, ctx);
        return negate ? !r : r;
      }
    }

    const OPS = ['===', '==*', '==', '!==', '!=', '<=', '>=', '<', '>',
      'isin', '!isin', 'iswm', '!iswm', 'isnum', '!isnum', 'ison', '!ison',
      'isop', 'isvoice', 'ischan', 'isalpha', 'isalnum', 'isletter', 'isupper', 'islower'];

    // find a top-level operator token
    const toks = this.tokenize(text);
    let opIdx = -1, op = null;
    for (let i = 1; i < toks.length; i++) {
      if (OPS.includes(toks[i])) { opIdx = i; op = toks[i]; break; }
    }

    let result;
    if (opIdx === -1) {
      const v = this.evalText(text, ctx);
      result = !(v === '' || v === '0' || v.toLowerCase() === '$false');
    } else {
      const left = this.evalText(toks.slice(0, opIdx).join(' '), ctx);
      const right = this.evalText(toks.slice(opIdx + 1).join(' '), ctx);
      ctx.v1 = left; ctx.v2 = right; // $v1/$v2 = operands of the last if-comparison
      result = this._compare(left, op, right, ctx);
    }
    return negate ? !result : result;
  }

  _matchingParen(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') { depth--; if (depth === 0) return i; }
    }
    return -1;
  }

  _compare(a, op, b, ctx) {
    const an = parseFloat(a), bn = parseFloat(b);
    const bothNum = a !== '' && b !== '' && !isNaN(an) && !isNaN(bn) &&
      /^-?[\d.]+$/.test(a.trim()) && /^-?[\d.]+$/.test(b.trim());
    const al = a.toLowerCase(), bl = b.toLowerCase();
    switch (op) {
      case '==': return bothNum ? an === bn : al === bl;
      case '===': return a === b;
      case '==*': return al === bl;
      case '!=': return bothNum ? an !== bn : al !== bl;
      case '!==': return a !== b;
      case '<': return bothNum ? an < bn : al < bl;
      case '>': return bothNum ? an > bn : al > bl;
      case '<=': return bothNum ? an <= bn : al <= bl;
      case '>=': return bothNum ? an >= bn : al >= bl;
      case 'isin': return bl.includes(al) && a !== '';
      case '!isin': return !(bl.includes(al) && a !== '');
      case 'iswm': return wildMatch(a, b);
      case '!iswm': return !wildMatch(a, b);
      case 'isnum': {
        if (b && b.includes('-')) { const [lo, hi] = b.split('-').map(Number); return bothOk(a) && an >= lo && an <= hi; }
        return bothOk(a);
      }
      case '!isnum': return !bothOk(a);
      case 'ison': {
        const ch = ctx.client && ctx.client.chan(b);
        return !!(ch && [...ch.users.keys()].some((n) => n.toLowerCase() === al));
      }
      case '!ison': {
        const ch = ctx.client && ctx.client.chan(b);
        return !(ch && [...ch.users.keys()].some((n) => n.toLowerCase() === al));
      }
      case 'isop': {
        const ch = ctx.client && ctx.client.chan(b);
        const pfx = ch && ch.users.get(a);
        return !!(pfx && /[@&~]/.test(pfx));
      }
      case 'isvoice': {
        const ch = ctx.client && ctx.client.chan(b);
        const pfx = ch && ch.users.get(a);
        return !!(pfx && pfx.includes('+'));
      }
      case 'ischan': return !!(ctx.client && ctx.client.chan(a));
      case 'isalpha': return /^[a-z]+$/i.test(a);
      case 'isalnum': return /^[a-z0-9]+$/i.test(a);
      case 'isletter': return /^[a-z]$/i.test(a);
      case 'isupper': return a !== '' && a === a.toUpperCase() && /[A-Z]/.test(a);
      case 'islower': return a !== '' && a === a.toLowerCase() && /[a-z]/.test(a);
      default: return false;
    }
    function bothOk(x) { return x !== '' && !isNaN(parseFloat(x)) && /^-?[\d.]+$/.test(x.trim()); }
  }

  // ---------- $calc ----------

  calc(expr) {
    expr = String(expr).replace(/\^/g, '**');
    if (!/^[\d\s+\-*/%().eE*]*$/.test(expr)) return 0;
    try {
      // eslint-disable-next-line no-new-func
      const v = Function(`"use strict"; return (${expr || 0});`)();
      if (typeof v !== 'number' || !isFinite(v)) return 0;
      return Number.isInteger(v) ? v : parseFloat(v.toFixed(6));
    } catch (_) { return 0; }
  }

  // ---------- execution ----------

  runBlock(nodes, ctx) {
    if (ctx.depth > 200) { this.host.scriptError('recursion limit reached'); return { type: 'halt' }; }
    let i = 0;
    while (i < nodes.length) {
      const node = nodes[i];
      const head = node.head;
      const lower = head.toLowerCase();

      if (lower.startsWith(':')) {
        i++;
        continue;
      }

      // if / elseif / else chain
      if (lower === 'if' || lower.startsWith('if ') || lower.startsWith('if(')) {
        let taken = false;
        let sig = SIG_NONE;
        let j = i;
        while (j < nodes.length) {
          const n2 = nodes[j];
          const h2 = n2.head.toLowerCase();
          let kind = null;
          if (j === i) kind = 'if';
          else if (h2 === 'else' || h2.startsWith('elseif') || h2.startsWith('else if') || h2.startsWith('elseif(')) {
            kind = h2.startsWith('else') && !h2.startsWith('elseif') && !h2.startsWith('else if') ? 'else' : 'elseif';
          } else break;

          if (!taken) {
            if (kind === 'else') {
              taken = true;
              sig = this._execBody(n2, ctx);
            } else {
              const cond = extractCond(n2.head);
              if (this.evalCond(cond, ctx)) {
                taken = true;
                sig = this._execBody(n2, ctx);
              }
            }
          }
          j++;
        }
        if (sig && sig.type === 'goto') {
          const tgt = ':' + sig.label.toLowerCase();
          const idx = nodes.findIndex(n => n.head.toLowerCase() === tgt || n.head.toLowerCase().startsWith(tgt + ' '));
          if (idx !== -1) { i = idx; continue; }
          else return sig;
        }
        if (sig) return sig;
        i = j;
        continue;
      }

      if (lower.startsWith('while ') || lower.startsWith('while(')) {
        const cond = extractCond(head);
        let guard = 0;
        while (this.evalCond(cond, ctx)) {
          if (++guard > 100000) { this.host.scriptError('while loop limit (100000) reached'); break; }
          const sig = node.block ? this.runBlock(node.block, ctx) : SIG_NONE;
          if (sig) {
            if (sig.type === 'break') break;
            if (sig.type === 'continue') continue;
            return sig;
          }
        }
        i++;
        continue;
      }

      const sig = this.execCommand(head, ctx);
      if (sig && sig.type === 'goto') {
        const tgt = ':' + sig.label.toLowerCase();
        const idx = nodes.findIndex(n => n.head.toLowerCase() === tgt || n.head.toLowerCase().startsWith(tgt + ' '));
        if (idx !== -1) { i = idx; continue; }
        else return sig;
      }
      if (sig) return sig;
      
      if (node.block) {
        const s2 = this.runBlock(node.block, ctx);
        if (s2 && s2.type === 'goto') {
          const tgt = ':' + s2.label.toLowerCase();
          const idx = nodes.findIndex(n => n.head.toLowerCase() === tgt || n.head.toLowerCase().startsWith(tgt + ' '));
          if (idx !== -1) { i = idx; continue; }
          else return s2;
        }
        if (s2) return s2;
      }
      i++;
    }
    return SIG_NONE;
  }

  _execBody(node, ctx) {
    if (node.block) return this.runBlock(node.block, ctx);
    // single-statement if without braces is stored inline after cond in head — rare; ignore
    return SIG_NONE;
  }

  execCommand(rawLine, ctx) {
    if (!rawLine.trim()) return SIG_NONE;
    let line = rawLine.trim().replace(/^\//, '');
    if (line[0] === '.') line = line.slice(1); // mIRC silent prefix: .msg .timer .disable …
    const firstWord = (line.split(' ')[0] || '').toLowerCase();

    // commands that must NOT pre-evaluate their %var argument
    if (['set', 'var', 'inc', 'dec', 'unset'].includes(firstWord)) {
      return this._varCommand(firstWord, line, ctx);
    }
    if (firstWord === 'sockread') return this._sockReadCommand(line, ctx);
    if (firstWord.startsWith('timer')) return this._timerCommand(line, ctx);
    if (firstWord === 'goto') { 
      const lbl = line.split(' ')[1] || '';
      if (!lbl) return SIG_NONE;
      return { type: 'goto', label: lbl }; 
    }

    const evaluated = this.evalText(line, ctx);
    const toks = evaluated.split(' ').filter(Boolean);
    const cmd = (toks.shift() || '').toLowerCase();
    if (!cmd) return SIG_NONE;
    const rest = toks.join(' ');
    const c = ctx.client;

    switch (cmd) {
      case 'halt': ctx.halted = true; return { type: 'halt' };
      case 'haltdef': ctx.halted = true; return SIG_NONE;
      case 'return': ctx.returnValue = rest; return { type: 'return', value: rest };
      case 'break': return { type: 'break' };
      case 'continue': return { type: 'continue' };

      case 'tokenize': {
        // /tokenize <asciicode[,code...]> <text> — split text into $1-$N on those char(s)
        const codes = (toks[0] || '').split(',').map((n) => parseInt(n, 10)).filter((n) => !isNaN(n));
        const textPart = toks.slice(1).join(' ');
        let parts;
        if (!codes.length || !textPart.length) {
          parts = textPart.length ? [textPart] : [];
        } else {
          const cls = codes.map((n) => String.fromCharCode(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
          parts = textPart.split(new RegExp(cls.join('|')));
        }
        ctx.params = parts;
        ctx.paramsText = parts.join(' ');
        return SIG_NONE;
      }

      // ---- Phase C2: custom sockets ----
      case 'sockopen': {
        // /sockopen [-e] name host port
        let ssl = false; let i = 0;
        if ((toks[0] || '').toLowerCase() === '-e') { ssl = true; i = 1; }
        this.sockets.open(toks[i], toks[i + 1], toks[i + 2], ssl);
        return SIG_NONE;
      }
      case 'sockwrite': {
        // /sockwrite [-n] name text   (-n appends CRLF)
        let crlf = false; let i = 0;
        if ((toks[0] || '').toLowerCase() === '-n') { crlf = true; i = 1; }
        this.sockets.write(toks[i], toks.slice(i + 1).join(' '), crlf);
        return SIG_NONE;
      }
      case 'sockclose': {
        for (const e of this.sockets._match(toks[0] || '')) this.sockets.close(e.name);
        return SIG_NONE;
      }
      case 'socklisten': this.sockets.listen(toks[0], toks[1]); return SIG_NONE;
      case 'sockaccept': this.sockets.accept(toks[0]); return SIG_NONE;
      case 'sockmark': this.sockets.mark(toks[0], toks.slice(1).join(' ')); return SIG_NONE;
      case 'sockrename': this.sockets.rename(toks[0], toks[1]); return SIG_NONE;
      case 'sockpause': this.sockets.pause(toks[0]); return SIG_NONE;
      case 'sockresume': this.sockets.resume(toks[0]); return SIG_NONE;

      case 'echo': {
        const { target, text } = parseEcho(toks, ctx);
        this.host.echo({ client: c, target, text, kind: 'echo' });
        return SIG_NONE;
      }
      case 'msg': if (c) c.say(toks[0], toks.slice(1).join(' ')); return SIG_NONE;
      case 'say': if (c && ctx.activeTarget) c.say(ctx.activeTarget, rest); return SIG_NONE;
      case 'me':
      case 'describe': {
        if (!c) return SIG_NONE;
        if (cmd === 'me') { if (ctx.activeTarget) c.action(ctx.activeTarget, rest); }
        else c.action(toks[0], toks.slice(1).join(' '));
        return SIG_NONE;
      }
      case 'notice': if (c) c.notice(toks[0], toks.slice(1).join(' ')); return SIG_NONE;
      case 'ctcp': if (c) c.sendRaw(`PRIVMSG ${toks[0]} :\x01${toks.slice(1).join(' ').toUpperCase()}\x01`); return SIG_NONE;
      case 'join': if (c) c.sendRaw(`JOIN ${rest}`); return SIG_NONE;
      case 'part': if (c) c.sendRaw(`PART ${toks[0] || ctx.activeTarget}${toks[1] ? ' :' + toks.slice(1).join(' ') : ''}`); return SIG_NONE;
      case 'nick': if (c) c.sendRaw(`NICK ${toks[0]}`); return SIG_NONE;
      case 'quit': if (c) c.disconnect(rest); return SIG_NONE;
      case 'mode': if (c) c.sendRaw(`MODE ${rest}`); return SIG_NONE;
      case 'topic': if (c) c.sendRaw(`TOPIC ${toks[0]}${toks[1] ? ' :' + toks.slice(1).join(' ') : ''}`); return SIG_NONE;
      case 'kick': if (c) c.sendRaw(`KICK ${toks[0]} ${toks[1]}${toks[2] ? ' :' + toks.slice(2).join(' ') : ''}`); return SIG_NONE;
      case 'invite': if (c) c.sendRaw(`INVITE ${toks[0]} ${toks[1]}`); return SIG_NONE;
      case 'whois': if (c) c.sendRaw(`WHOIS ${rest}`); return SIG_NONE;
      case 'away': if (c) c.sendRaw(rest ? `AWAY :${rest}` : 'AWAY'); return SIG_NONE;
      case 'raw': case 'quote': if (c) c.sendRaw(rest); return SIG_NONE;
      case 'noop': return SIG_NONE;

      case 'dialog': this._dialogCommand(toks, ctx); return SIG_NONE;
      case 'did': this._didCommand(toks, ctx); return SIG_NONE;

      // ---- hash tables ----
      case 'hmake': if (toks[0]) this._hashTable(toks[0], true); return SIG_NONE;
      case 'hfree': this.hashTables.delete((toks[0] || '').toLowerCase()); return SIG_NONE;
      case 'hadd': {
        let i = 0;
        if ((toks[0] || '').startsWith('-')) i++; // -m[N] slots switch (ignored)
        const t = this._hashTable(toks[i], true);
        if (t && toks[i + 1]) t.data.set(toks[i + 1], toks.slice(i + 2).join(' '));
        return SIG_NONE;
      }
      case 'hdel': { const t = this._hashTable(toks[0]); if (t) t.data.delete(toks[1]); return SIG_NONE; }
      case 'hsave': this._hashSave(toks[0], toks[toks.length - 1]); return SIG_NONE;
      case 'hload': this._hashLoad(toks[0], toks[toks.length - 1]); return SIG_NONE;

      // ---- file I/O ----
      case 'write': return this._writeCmd(toks);
      case 'writeini': this._writeIni(toks[0], toks[1], toks[2], toks.slice(3).join(' ')); return SIG_NONE;
      case 'remove': { const p = this._resolveFile(toks[0]); try { if (p) fs.unlinkSync(p); } catch (_) {} return SIG_NONE; }
      case 'mkdir': { const p = this._resolveFile(toks[0]); try { if (p) fs.mkdirSync(p, { recursive: true }); } catch (_) {} return SIG_NONE; }
      case 'rename': case 'copy': {
        const a = this._resolveFile(toks[0]), b = this._resolveFile(toks[1]);
        try { if (a && b) cmd === 'copy' ? fs.copyFileSync(a, b) : fs.renameSync(a, b); } catch (_) {}
        return SIG_NONE;
      }

      // ---- custom @windows ----
      case 'window': return this._windowCommand(toks);
      case 'aline': case 'iline': case 'rline': case 'dline': case 'cline': case 'sline':
        return this._lineCommand(cmd, toks);
      case 'clear':
        if ((toks[0] || '')[0] === '@') return this._lineCommand('clear', toks);
        return SIG_NONE; // /clear on a channel/status buffer is handled by the UI
      case 'titlebar':
        if ((toks[0] || '')[0] === '@') {
          const w = this._win(toks.shift());
          if (w) { w.title = toks.join(' '); this._hostWin('windowUpdate', this._serializeWin(w)); }
        }
        return SIG_NONE;

      default: {
        // user alias?
        const alias = this.findAlias(cmd);
        if (alias) {
          this.runAliasBlock(alias, rest, ctx);
          return ctx.halted ? { type: 'halt' } : SIG_NONE;
        }
        // Known mIRC commands jIRC doesn't implement (windows, custom lines,
        // sockets, DCC internals, etc.) — swallow silently. Sending these to the
        // server would flood it with garbage and get us throttled/killed.
        if (UNIMPLEMENTED_CMDS.has(cmd)) return SIG_NONE;
        // unknown → send to server as raw (mIRC behavior) ONLY for user-typed
        // commands; script/event/timer context is swallowed to avoid flooding.
        const fromUser = ctx.event && ctx.event.name === 'COMMAND';
        if (fromUser && c && c.registered) c.sendRaw(evaluated);
        else if (fromUser) this.host.scriptError(`Unknown command: /${cmd}`);
        return SIG_NONE;
      }
    }
  }

  _varCommand(cmd, line, ctx) {
    const parts = line.split(' ');
    parts.shift(); // cmd
    // switches
    let unsetAfter = 0;
    while (parts[0] && parts[0].startsWith('-')) {
      const sw = parts.shift();
      const u = sw.match(/-.*u(\d+)/);
      if (u) unsetAfter = parseInt(u[1], 10);
    }

    if (cmd === 'var') {
      // var %x = value, %y = other   OR   var %x value
      const joined = parts.join(' ');
      for (const decl of splitTopComma(joined)) {
        const m = decl.trim().match(/^(%\S+)\s*(?:=\s*)?(.*)$/s);
        if (!m) continue;
        this.setVar(m[1], this.evalText(m[2] || '', ctx), ctx, { local: true });
        if (!ctx.locals.has(m[1])) ctx.locals.set(m[1], this.evalText(m[2] || '', ctx));
      }
      return SIG_NONE;
    }

    const varName = parts.shift();
    if (!varName || !varName.startsWith('%')) {
      this.host.scriptError(`/${cmd}: expected %variable`);
      return SIG_NONE;
    }
    const valueText = parts.join(' ');

    switch (cmd) {
      case 'set': this.setVar(varName, this.evalText(valueText, ctx), ctx, { unsetAfter }); break;
      case 'unset':
        if (varName.includes('*')) {
          const re = new RegExp('^' + varName.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
          for (const k of [...this.globals.keys()]) if (re.test(k)) this.globals.delete(k);
        } else {
          ctx.locals.delete(varName);
          this.globals.delete(varName);
        }
        this._saveVars();
        break;
      case 'inc': {
        const n = parseFloat(this.getVar(varName, ctx)) || 0;
        const by = valueText ? parseFloat(this.evalText(valueText, ctx)) || 0 : 1;
        this.setVar(varName, n + by, ctx, { unsetAfter });
        break;
      }
      case 'dec': {
        const n = parseFloat(this.getVar(varName, ctx)) || 0;
        const by = valueText ? parseFloat(this.evalText(valueText, ctx)) || 0 : 1;
        this.setVar(varName, n - by, ctx, { unsetAfter });
        break;
      }
    }
    return SIG_NONE;
  }

  _timerCommand(line, ctx) {
    const parts = line.split(' ');
    const nameTok = parts.shift(); // timerFoo or timer1 or timers
    let name = nameTok.slice(5) || `t${this.timers.size + 1}`;

    if (nameTok.toLowerCase() === 'timers' && (parts[0] || '').toLowerCase() === 'off') {
      for (const t of this.timers.values()) clearInterval(t.handle);
      this.timers.clear();
      this.host.echo({ client: ctx.client, target: null, text: '* All timers halted', kind: 'info' });
      return SIG_NONE;
    }
    if ((parts[0] || '').toLowerCase() === 'off') {
      const t = this.timers.get(name.toLowerCase());
      if (t) { clearInterval(t.handle); this.timers.delete(name.toLowerCase()); }
      return SIG_NONE;
    }

    // switches (ignored except -m milliseconds flag not supported; -o offline etc.)
    while (parts[0] && parts[0].startsWith('-')) parts.shift();

    const reps = parseInt(this.evalText(parts.shift() || '0', ctx), 10) || 0;   // 0 = forever
    const interval = parseFloat(this.evalText(parts.shift() || '1', ctx)) || 1;
    const cmds = parts.join(' ');
    if (!cmds) return SIG_NONE;

    const key = name.toLowerCase();
    const existing = this.timers.get(key);
    if (existing) clearInterval(existing.handle);

    const engine = this;
    const client = ctx.client;
    const state = { name, reps, fired: 0, interval, cmds, client };
    state.handle = setInterval(() => {
      state.fired++;
      const tctx = engine.makeCtx(client, { name: 'TIMER' }, '');
      try { engine.runBlock(parseBlock(state.cmds), tctx); }
      catch (e) { engine.host.scriptError(`timer ${name}: ${e.message}`); }
      if (state.reps > 0 && state.fired >= state.reps) {
        clearInterval(state.handle);
        engine.timers.delete(key);
      }
    }, Math.max(50, interval * 1000));
    this.timers.set(key, state);
    return SIG_NONE;
  }

  // ---------- dialogs ----------
  // The engine holds the authoritative control state (the "mirror") so $did()
  // is synchronous; the renderer draws it and reports user interaction back
  // via handleDialogEvent.

  findDialogTable(name) {
    name = String(name).toLowerCase();
    for (const s of this.scripts.values()) {
      if (s.dialogs && s.dialogs.has(name)) return s.dialogs.get(name);
    }
    return null;
  }

  _hostDialog(method, payload) {
    if (typeof this.host[method] === 'function') this.host[method](payload);
  }

  openDialog(name, tableName, ctx) {
    const table = this.findDialogTable(tableName);
    if (!table) { this.host.scriptError(`/dialog: no such table: ${tableName}`); return; }
    const key = String(name).toLowerCase();
    if (this.openDialogs.has(key)) { this.host.scriptError(`/dialog: '${name}' is already open`); return; }

    const controls = new Map();
    for (const el of table.elements) {
      const listy = el.type === 'list' || el.type === 'combo';
      controls.set(el.id, {
        ...el,
        text: listy ? '' : el.text,
        lines: listy ? [] : null,
        sel: 0,
        checked: false,
        enabled: !el.styles.includes('disable'),
        visible: !el.styles.includes('hide'),
      });
    }
    const inst = { name: String(name), key, title: table.title, table, client: ctx.client, controls };
    this.openDialogs.set(key, inst);
    this._hostDialog('dialogOpen', this._serializeDialog(inst));
    this.dispatchDialog(inst.name, 'init', 0);
  }

  _serializeDialog(inst) {
    const t = inst.table;
    return {
      name: inst.name,
      title: inst.title,
      x: t.x, y: t.y, w: t.w, h: t.h,
      scale: /pixel/.test(t.option) ? 1 : 2,   // dbu ≈ 2px
      controls: [...inst.controls.values()].map((c) => ({ ...c })),
    };
  }

  closeDialog(name, fireEvent) {
    const key = String(name).toLowerCase();
    const inst = this.openDialogs.get(key);
    if (!inst) return false;
    if (fireEvent) this.dispatchDialog(inst.name, 'close', 0);
    this.openDialogs.delete(key);
    this._hostDialog('dialogClose', { name: inst.name });
    return true;
  }

  _dialogCommand(toks, ctx) {
    let sw = '';
    if (toks[0] && toks[0].startsWith('-')) sw = toks.shift().slice(1);
    const name = toks.shift();
    if (!name) { this.host.scriptError('/dialog: missing dialog name'); return; }

    if (sw.includes('m')) { this.openDialog(name, toks[0] || name, ctx); return; }

    const inst = this.openDialogs.get(name.toLowerCase());
    if (!inst) { this.host.scriptError(`/dialog: no such dialog: ${name}`); return; }
    if (sw.includes('t')) {
      inst.title = toks.join(' ');
      this._hostDialog('dialogUpdate', { name: inst.name, title: inst.title });
    }
    if (sw.includes('x')) this.closeDialog(name, false);
    else if (sw.includes('c')) this.closeDialog(name, true);
  }

  _didCommand(toks, ctx) {
    let sw = '';
    if (toks[0] && toks[0].startsWith('-')) sw = toks.shift().slice(1);
    const name = toks.shift();
    const inst = name && this.openDialogs.get(name.toLowerCase());
    if (!inst) { this.host.scriptError(`/did: no such dialog: ${name || ''}`); return; }
    const idSpec = toks.shift() || '';
    if (!sw) sw = 'ra'; // plain /did name id text sets the control text

    const updated = [];
    for (const idStr of idSpec.split(',')) {
      const c = inst.controls.get(parseInt(idStr, 10));
      if (!c) { this.host.scriptError(`/did: no id ${idStr} in dialog ${inst.name}`); continue; }
      this._applyDid(inst, c, sw, toks);
      updated.push({ ...c });
    }
    this._hostDialog('dialogUpdate', {
      name: inst.name,
      controls: updated,
      focus: sw.includes('f') ? parseInt(idSpec, 10) : undefined,
    });
  }

  _applyDid(inst, c, sw, rest) {
    const text = rest.join(' ');
    const lineNo = parseInt(rest[0], 10);
    const lineText = rest.slice(1).join(' ');
    // fixed order so combined switches behave (-ra = reset, then add)
    for (const s of ['r', 'd', 'i', 'o', 'a', 'c', 'u', 'e', 'b', 'v', 'h']) {
      if (!sw.includes(s)) continue;
      switch (s) {
        case 'r':
          if (c.lines) { c.lines.length = 0; c.sel = 0; }
          c.text = '';
          break;
        case 'a':
          if (c.lines) {
            c.lines.push(text);
            if (c.styles.includes('sort')) c.lines.sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' }));
          } else c.text = text; // single-line controls (button/text/edit/radio/check): set caption
          break;
        case 'd':
          if (c.lines && lineNo >= 1) {
            c.lines.splice(lineNo - 1, 1);
            if (c.sel > c.lines.length) c.sel = 0;
          }
          break;
        case 'i':
          if (c.lines && lineNo >= 1) c.lines.splice(lineNo - 1, 0, lineText);
          break;
        case 'o':
          if (c.lines && lineNo >= 1) c.lines[lineNo - 1] = lineText;
          else c.text = isNaN(lineNo) ? text : lineText;
          break;
        case 'c':
          if (c.type === 'check' || c.type === 'radio') {
            c.checked = true;
            if (c.type === 'radio') this._uncheckRadioSiblings(inst, c);
          } else if (c.lines) c.sel = Math.max(0, lineNo || 0);
          break;
        case 'u':
          if (c.type === 'check' || c.type === 'radio') c.checked = false;
          else if (c.lines) c.sel = 0;
          break;
        case 'e': c.enabled = true; break;
        case 'b': c.enabled = false; break;
        case 'v': c.visible = true; break;
        case 'h': c.visible = false; break;
      }
    }
  }

  _uncheckRadioSiblings(inst, c) {
    for (const o of inst.controls.values()) {
      if (o !== c && o.type === 'radio' && o.group === c.group) o.checked = false;
    }
  }

  /** User interaction reported by the renderer: update the mirror, fire the event. */
  handleDialogEvent({ name, event, id, state }) {
    const inst = this.openDialogs.get(String(name).toLowerCase());
    if (!inst) return;
    id = parseInt(id, 10) || 0;
    const c = inst.controls.get(id);

    if (c && state) {
      if (state.text !== undefined && c.lines === null) c.text = String(state.text);
      if (state.sel !== undefined && c.lines !== null) {
        c.sel = parseInt(state.sel, 10) || 0;
        if (c.type === 'combo') c.text = c.lines[c.sel - 1] ?? '';
      }
      if (state.checked !== undefined) {
        c.checked = !!state.checked;
        if (c.type === 'radio' && c.checked) this._uncheckRadioSiblings(inst, c);
      }
    }

    if (event === 'close') { this.closeDialog(inst.name, true); return; }
    this.dispatchDialog(inst.name, event, id);
    // ok/cancel buttons close the dialog after their sclick
    if (event === 'sclick' && c && (c.styles.includes('ok') || c.styles.includes('cancel'))) {
      this.closeDialog(inst.name, true);
    }
  }

  dispatchDialog(name, devent, did) {
    const inst = this.openDialogs.get(String(name).toLowerCase());
    const client = inst ? inst.client : null;
    for (const script of this.scripts.values()) {
      for (const h of script.events) {
        if (h.event !== 'DIALOG') continue;
        if (!wildMatch(h.matchtext ?? '*', name)) continue;
        if (!dlgListMatches(h.dlgEvent, devent)) continue;
        if (!dlgIdMatches(h.dlgId, did)) continue;
        const ctx = this.makeCtx(client, { name: 'DIALOG', dname: String(name), devent, did: String(did) }, '');
        try { this.runBlock(h.block, ctx); }
        catch (e) { this.host.scriptError(`on DIALOG (${h.file}): ${e.message}`); }
      }
    }
  }

  // $did(...) — see identifiers.js
  didValue(args, ctx, prop) {
    if (!args.length || (args.length === 1 && args[0] === '')) return ctx.event.did ?? '';
    let name, rest;
    if (isNaN(parseInt(args[0], 10))) { name = args[0]; rest = args.slice(1); }
    else { name = ctx.event.dname || ''; rest = args; }
    const inst = this.openDialogs.get(String(name).toLowerCase());
    if (!inst) return '';
    const c = inst.controls.get(parseInt(rest[0], 10));
    if (!c) return '';

    const lines = c.lines !== null ? c.lines : String(c.text).split('\n');
    if (rest[1] !== undefined && rest[1] !== '') {
      const n = parseInt(rest[1], 10);
      return n === 0 ? String(lines.length) : (lines[n - 1] ?? '');
    }
    const selText = c.lines !== null ? (c.sel ? c.lines[c.sel - 1] ?? '' : c.text) : c.text;
    switch (prop) {
      case null: case 'text': case 'seltext': return selText;
      case 'sel': return String(c.sel);
      case 'lines': return String(lines.length);
      case 'state': return c.checked ? '1' : '0';
      case 'enabled': return c.enabled ? '$true' : '$false';
      case 'visible': return c.visible ? '$true' : '$false';
      case 'len': return String(selText.length);
      case 'isid': return '$true';
      default: return '';
    }
  }

  // $dialog(name|N|0)
  dialogValue(args, prop) {
    const a0 = String(args[0] ?? '');
    let inst = null;
    if (/^\d+$/.test(a0)) {
      const list = [...this.openDialogs.values()];
      const n = parseInt(a0, 10);
      if (n === 0) return String(list.length);
      inst = list[n - 1] || null;
    } else {
      inst = this.openDialogs.get(a0.toLowerCase()) || null;
    }
    if (!inst) return '';
    switch (prop) {
      case null: case 'name': return inst.name;
      case 'title': return inst.title;
      case 'x': return String(inst.table.x);
      case 'y': return String(inst.table.y);
      case 'w': return String(inst.table.w);
      case 'h': return String(inst.table.h);
      default: return '';
    }
  }

  // ---------- aliases & events ----------

  runAliasBlock(alias, paramsText, parentCtx) {
    const ctx = this.makeCtx(parentCtx.client, parentCtx.event, paramsText);
    ctx.activeTarget = parentCtx.activeTarget;
    ctx.depth = parentCtx.depth + 1;
    this.runBlock(alias.block, ctx);
    if (ctx.halted) parentCtx.halted = true;
    return ctx.returnValue;
  }

  /**
   * /sockread [-f] [numbytes] %var — line mode: read the next buffered line into %var.
   * The socket name comes from the current event ($sockname); sets $sockbr.
   */
  _sockReadCommand(line, ctx) {
    const toks = line.split(/\s+/).slice(1); // drop "sockread"
    let force = false, i = 0;
    while (toks[i] && toks[i][0] === '-') { if (/f/i.test(toks[i])) force = true; i++; }
    if (toks[i] && /^\d+$/.test(toks[i])) i++; // ignore explicit byte count in line mode
    const varName = toks[i];
    const sockName = (ctx.event && ctx.event.sockname) || '';
    const value = this.sockets.readLine(sockName, force);
    if (varName && varName[0] === '%') this.setVar(varName, value, ctx);
    return SIG_NONE;
  }

  /** Fire a SOCK* event to matching `on *:SOCKREAD:name:` handlers. */
  dispatchSocket(event, sockname, extra) {
    const client = (this.host.getSocketClient && this.host.getSocketClient()) || null;
    this._lastSockErr = (extra && extra.sockerr) || 0;
    return this.dispatch(event, client, { sockname, ...(extra || {}) }, null);
  }

  /** Run a typed /command or alias from user input. Returns true if handled. */
  runCommand(client, activeTarget, line) {
    line = line.replace(/^\//, '');
    const ctx = this.makeCtx(client, { name: 'COMMAND' }, line.split(' ').slice(1).join(' '));
    ctx.activeTarget = activeTarget;
    this.execCommand(line, ctx);
    return true;
  }

  /**
   * Dispatch an event to all matching handlers.
   * data: {nick,user,host,chan,target,text,knick,newnick,reason,...}
   * Returns {halted} — e.g. on INPUT halting suppresses the send.
   */
  dispatch(eventName, client, data, activeTarget) {
    eventName = eventName.toUpperCase();
    let halted = false;
    for (const script of this.scripts.values()) {
      for (const h of script.events) {
        if (h.event !== eventName) continue;
        // raw events also gate on the numeric (`raw 352,353:*:` etc.)
        if (eventName === 'RAW' && h.rawNumeric && h.rawNumeric !== '*') {
          if (!h.rawNumeric.split(',').some((n) => n.trim() === String(data.numeric))) continue;
        }
        if (!this._targetMatches(h.target, data, eventName)) continue;
        if (h.matchtext !== null && h.matchtext !== undefined) {
          // SOCK* events match their name field against the socket name, not text
          const subject = eventName.startsWith('SOCK') ? (data.sockname ?? '') : (data.text ?? '');
          const matchResult = matchtextMatches(h.matchtext, subject, h.isRegex);
          if (!matchResult.matched) continue;
          if (h.isRegex && matchResult.matches) {
            this.regexMatches.set('default', matchResult.matches);
          }
        }
        const ctx = this.makeCtx(client, { ...data, name: eventName, match: h.matchtext || '' },
          data.text ?? '');
        ctx.activeTarget = activeTarget || data.chan || data.target || null;
        try {
          this.runBlock(h.block, ctx);
        } catch (e) {
          this.host.scriptError(`on ${eventName} (${h.file}): ${e.message}`);
        }
        if (ctx.halted) halted = true;
      }
    }
    return { halted };
  }

  _targetMatches(target, data, eventName) {
    if (!target || target === '*') return true;
    const where = data.chan || data.target || '';
    if (target === '#') return where.startsWith('#') || where.startsWith('&');
    if (target === '?') return !!where && !where.startsWith('#') && !where.startsWith('&');
    return target.split(',').some((t) => wildMatch(t.trim(), where));
  }
}

// ---------- helpers ----------

function extractCond(head) {
  const open = head.indexOf('(');
  if (open === -1) return head.replace(/^(else\s*)?(if|while|elseif)\s*/i, '');
  let depth = 0;
  for (let i = open; i < head.length; i++) {
    if (head[i] === '(') depth++;
    else if (head[i] === ')') { depth--; if (depth === 0) return head.slice(open + 1, i); }
  }
  return head.slice(open + 1);
}

function wildToRegex(pattern) {
  return new RegExp('^' + String(pattern)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.') + '$', 'i');
}

function wildMatch(pattern, str) {
  return wildToRegex(pattern).test(String(str));
}

function matchtextMatches(matchtext, subject, isRegex) {
  if (matchtext === '*') return { matched: true };
  if (isRegex) {
    let m = matchtext.match(/^\/?(.*?)\/?([a-z]*)$/i);
    if (!m) return { matched: false };
    try {
      const rx = new RegExp(m[1], m[2]);
      const res = subject.match(rx);
      if (res) return { matched: true, matches: [[...res]] }; // nested array for regml
      return { matched: false };
    } catch (e) {
      return { matched: false };
    }
  }
  if (matchtext.includes('*') || matchtext.includes('?') || matchtext.includes('&')) {
    const pat = matchtext.replace(/&/g, '[^ ]+');
    return { matched: wildMatch(pat, subject) };
  }
  return { matched: matchtext.toLowerCase() === subject.toLowerCase() };
}

// dialog event spec: '*' or comma list ('init', 'sclick,dclick')
function dlgListMatches(spec, value) {
  spec = String(spec ?? '*');
  if (spec === '*') return true;
  return spec.split(',').some((s) => s.trim().toLowerCase() === String(value).toLowerCase());
}

// dialog id spec: '*', '3', '1,4', '2-8' (mixable: '0,3-5')
function dlgIdMatches(spec, id) {
  spec = String(spec ?? '*').trim();
  if (spec === '*' || spec === '') return true;
  const n = parseInt(id, 10);
  return spec.split(',').some((part) => {
    part = part.trim();
    const r = part.match(/^(\d+)-(\d+)$/);
    if (r) return n >= parseInt(r[1], 10) && n <= parseInt(r[2], 10);
    return parseInt(part, 10) === n;
  });
}

function splitTopComma(s) {
  const out = [];
  let cur = ''; let depth = 0;
  for (const c of s) {
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function parseEcho(toks, ctx) {
  let target = ctx.activeTarget || null;
  let i = 0;
  let sawSwitch = false;
  // /echo [color] [-switches] [window] text
  while (i < toks.length) {
    const t = toks[i];
    if (/^\d{1,2}$/.test(t) && i === 0 && toks.length > 1) { i++; continue; }   // color code (ignored v0)
    if (t.startsWith('-') && !sawSwitch) {
      sawSwitch = true;
      if (t.includes('s')) target = null;             // status window
      // -a = active (default)
      i++;
      continue;
    }
    if ((t.startsWith('#') || t.startsWith('@')) && sawSwitch === false && i < toks.length - 1) {
      target = t; i++; continue;
    }
    break;
  }
  return { target, text: toks.slice(i).join(' ') };
}

module.exports = { MslEngine };
