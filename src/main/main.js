'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { IrcClient } = require('./irc/client');
const { bouncerProbe } = require('./irc/bouncer-probe');
const { MslEngine } = require('./msl/engine');
const dccMod = require('./irc/dcc');

app.setName('jIRC'); // sets the Linux WM_CLASS so the .desktop icon matches

let win = null;
const clients = new Map();       // netId -> IrcClient
const activeByNet = new Map();   // netId -> active buffer target
let engine = null;
let nextNetId = 1;

// Custom popup menus ADD to jIRC's built-in right-click menus, so the defaults
// only need extras that aren't already built in (query/whois/op/kick/ban/… are).
const POPUPS_SCRIPT = `; popups.mrc — your custom right-click menu items.
; These are ADDED to jIRC's built-in menus (query, whois, op, kick, ban, …),
; so only add extras here. Format: Caption:command  ·  '.' nests a submenu
; ·  $$1 = the nick/channel you clicked. Alt+R to edit, Ctrl+S to save.

menu nicklist {
  CTCP Version:ctcp $$1 VERSION
  CTCP Ping:ctcp $$1 PING
  CTCP Time:ctcp $$1 TIME
}

menu channel {
  Op me:mode $chan +o $me
  Set moderated (+m):mode $chan +m
  Unset moderated (-m):mode $chan -m
}
`;

// The original shipped default (which duplicated the built-in menus). Existing
// installs that still have this exact file are auto-upgraded to POPUPS_SCRIPT.
const OLD_POPUPS_SCRIPT = `; popups.mrc — Default jIRC popup menus
menu nicklist {
  Whois:whois $$1
  Query:query $$1
  -
  Control
  .Op:mode $chan +o $$1
  .Deop:mode $chan -o $$1
  .Voice:mode $chan +v $$1
  .Devoice:mode $chan -v $$1
  .-
  .Kick:kick $chan $$1
  .Kickban:mode $chan +b $$1 | kick $chan $$1
}

menu channel {
  Channel Central:channel
  -
  Join:join $$1
  Part:part $$1
  -
  Clear Buffer:clear
}

menu status {
  Clear Buffer:clear
}

menu query {
  Whois:whois $$1
  -
  Clear Buffer:clear
}
`;

const DEFAULT_SCRIPT = `; welcome.mrc — jIRC starter script
; Alt+R opens this editor, just like the mIRC Remotes.

alias slap {
  if ($1 == $null) { echo -a Usage: /slap <nick> | halt }
  describe $active slaps $1 around a bit with a large trout
}

on *:JOIN:#: {
  if ($nick != $me) {
    echo $chan 3* $nick has landed in $chan
  }
}

on *:TEXT:!ping*:#: {
  msg $chan $nick $+ : pong! ( $+ $time $+ )
}

; custom @window demo — type /windemo to open a little list window.
alias windemo {
  window -al @Demo 20 20 260 200
  titlebar @Demo Demo window — right-click a line
  aline @Demo Double-click or right-click these lines:
  aline @Demo  apple
  aline @Demo  banana
  aline @Demo  cherry
}
menu @Demo {
  dclick:echo -a You double-clicked: $sline(@Demo,1)
  Say this line:msg $active $sline(@Demo,1)
  -
  Remove line:dline @Demo $sline(@Demo,1).ln
}
`;

const DEMO_DIALOG_SCRIPT = `; demo-dialog.mrc — mSL dialog demo. Type /demo to open it.
; Shows: dialog tables, tabs, /dialog -m, /did switches, $did, on DIALOG events.

alias demo { dialog -m demo demo }

dialog demo {
  title "jIRC — dialog demo"
  size -1 -1 240 170
  option dbu
  tab "Greeter", 1, 5 5 230 140
  text "Name:", 10, 15 28 30 10, tab 1
  edit "", 11, 48 26 120 12, tab 1
  button "Greet", 12, 175 26 50 12, tab 1
  list 13, 15 44 210 95, tab 1
  tab "Options", 2
  box "Style", 20, 12 25 216 52, tab 2
  check "Shout (UPPERCASE)", 21, 20 38 120 10, tab 2
  radio "Greet with Hello", 22, 20 50 100 10, tab 2, group
  radio "Greet with Ahoy", 23, 122 50 100 10, tab 2
  text "Greeting count:", 24, 20 95 60 10, tab 2
  edit "0", 25, 85 93 30 12, tab 2, read
  combo 26, 130 93 95 40, tab 2, drop
  button "OK", 30, 130 152 50 13, ok
  button "Cancel", 31, 185 152 50 13, cancel
}

on *:DIALOG:demo:init:0: {
  did -a demo 11 $me
  did -a demo 13 Welcome to the jIRC dialog demo.
  did -a demo 13 This window is defined entirely in demo-dialog.mrc — Alt+R to see how.
  did -c demo 22
  did -a demo 26 casual
  did -a demo 26 formal
  did -a demo 26 pirate
  did -c demo 26 1
}

on *:DIALOG:demo:sclick:12: {
  var %who = $did(demo, 11)
  if (%who == $null) { var %who = stranger }
  var %greet = Hello
  if ($did(demo, 23).state == 1) { var %greet = Ahoy }
  var %style = $did(demo, 26)
  var %line = %greet %who $+ ! [ $+ %style $+ / $+ $time $+ ]
  if ($did(demo, 21).state == 1) { var %line = $upper(%line) }
  did -a demo 13 %line
  did -o demo 25 1 $calc($did(demo, 25) + 1)
}

on *:DIALOG:demo:sclick:30: { echo -a demo dialog: OK — greeted $did(demo, 25) time(s) }
on *:DIALOG:demo:close:0: { echo -a demo dialog closed }
`;

function dataDir() { return path.join(app.getPath('userData'), 'jirc-data'); }
function scriptsDir() { return path.join(dataDir(), 'scripts'); }
function networksFile() { return path.join(dataDir(), 'networks.json'); }
function downloadsDir() { return path.join(dataDir(), 'downloads'); }
function listCacheDir() { return path.join(dataDir(), 'listcache'); }

// ---------- channel-list cache (persisted per network) ----------

function listCacheFile(netName) {
  const safe = String(netName || 'unknown').replace(/[^\w.-]/g, '_').toLowerCase();
  return path.join(listCacheDir(), `${safe}.json`);
}

ipcMain.handle('list-cache-get', (ev, netName) => {
  try { return JSON.parse(fs.readFileSync(listCacheFile(netName), 'utf8')); }
  catch (_) { return null; }
});

ipcMain.handle('list-cache-set', (ev, { netName, channels, ts }) => {
  try {
    fs.mkdirSync(listCacheDir(), { recursive: true });
    // cap very large lists so the cache file stays sane
    const capped = channels.length > 20000 ? channels.slice(0, 20000) : channels;
    fs.writeFileSync(listCacheFile(netName), JSON.stringify({ channels: capped, ts, truncated: capped.length < channels.length }));
  } catch (_) {}
});

// ---------- DCC file transfers (Phase 5) ----------

const transfers = new Map(); // id -> DccTransfer

function transferView(t) {
  return { id: t.id, dir: t.dir, nick: t.nick, filename: t.filename,
    size: t.size, transferred: t.transferred, status: t.status, netId: t.netId };
}
function pushTransfer(t) { send('dcc-update', transferView(t)); }

function wireTransfer(t) {
  transfers.set(t.id, t);
  t.on('progress', () => pushTransfer(t));
  t.on('done', () => { pushTransfer(t); bufferLine(t.netId, '*status*', 'info', `* DCC ${t.dir === 'recv' ? 'received' : 'sent'} ${t.filename} (${t.transferred} bytes)`); });
  t.on('error', (msg) => { pushTransfer(t); bufferLine(t.netId, '*status*', 'error', `* DCC ${t.filename}: ${msg}`); });
  pushTransfer(t);
}

// Incoming CTCP DCC — offer to receive (SEND) or note CHAT.
function handleDccOffer(netId, c, e) {
  const parsed = dccMod.parseDccCtcp(e.arg);
  if (!parsed) { bufferLine(netId, '*status*', 'info', `* Unrecognised DCC from ${e.nick}: ${e.arg}`); return; }
  if (parsed.type === 'send') {
    fs.mkdirSync(downloadsDir(), { recursive: true });
    const t = new dccMod.DccTransfer({
      dir: 'recv', nick: e.nick, filename: parsed.filename, ip: parsed.ip,
      port: parsed.port, size: parsed.size, path: path.join(downloadsDir(), parsed.filename),
    });
    t.netId = netId;
    wireTransfer(t);
    bufferLine(netId, '*status*', 'info', `* DCC SEND from ${e.nick}: ${parsed.filename} (${parsed.size} bytes) — accept in Transfers`);
  } else if (parsed.type === 'chat') {
    bufferLine(netId, '*status*', 'info', `* DCC CHAT request from ${e.nick} (not yet supported)`);
  }
}

// Outgoing: serve a local file and send the CTCP SEND offer.
function dccSendFile(netId, nick, filePath) {
  const c = clients.get(netId);
  if (!c || !c.sock) return;
  const localIp = String(c.sock.localAddress || '127.0.0.1').replace(/^::ffff:/, '');
  const t = new dccMod.DccTransfer({ dir: 'send', nick, filename: path.basename(filePath), path: filePath });
  t.netId = netId;
  wireTransfer(t);
  t.startServe('0.0.0.0', (port) => {
    const ipInt = dccMod.ipToInt(localIp);
    const fn = t.filename.includes(' ') ? `"${t.filename}"` : t.filename;
    c.sendRaw(`PRIVMSG ${nick} :\x01DCC SEND ${fn} ${ipInt} ${port} ${t.size}\x01`);
    bufferLine(netId, '*status*', 'info', `* Offered ${t.filename} to ${nick} (waiting for them to accept)`);
  });
}

ipcMain.handle('dcc-list', () => [...transfers.values()].map(transferView));

ipcMain.handle('dcc-accept', (ev, id) => {
  const t = transfers.get(id);
  if (t && t.dir === 'recv' && t.status === 'pending') t.startDownload();
});

ipcMain.handle('dcc-cancel', (ev, id) => {
  const t = transfers.get(id);
  if (t) t.cancel();
});

ipcMain.handle('dcc-clear', () => {
  for (const [id, t] of transfers) if (['done', 'error', 'cancelled'].includes(t.status)) transfers.delete(id);
  return [...transfers.values()].map(transferView);
});

ipcMain.handle('dcc-send', async (ev, { netId, nick }) => {
  const res = await dialog.showOpenDialog(win, { title: `Send a file to ${nick}`, properties: ['openFile'] });
  if (res.canceled || !res.filePaths[0]) return;
  dccSendFile(netId, nick, res.filePaths[0]);
});

const DEFAULT_NETWORKS = [
  { name: 'Libera.Chat', host: 'irc.libera.chat', port: 6697, tls: true },
  { name: 'OFTC', host: 'irc.oftc.net', port: 6697, tls: true },
  { name: 'EFnet', host: 'irc.efnet.org', port: 6697, tls: true },
  { name: 'Rizon', host: 'irc.rizon.net', port: 6697, tls: true },
  { name: 'DALnet', host: 'irc.dal.net', port: 6697, tls: true },
  { name: 'Undernet', host: 'irc.undernet.org', port: 6667, tls: false },
  { name: 'QuakeNet', host: 'irc.quakenet.org', port: 6667, tls: false },
].map((n) => ({ nick: '', altNick: '', username: '', realname: '', password: '', bouncer: false, bouncerUser: '', bouncerNet: '', bouncerPass: '', saslUser: '', saslPass: '', autojoin: [], ...n }));

function loadNetworks() {
  try {
    const list = JSON.parse(fs.readFileSync(networksFile(), 'utf8'));
    if (Array.isArray(list)) return list;
  } catch (_) {}
  return null;
}

function saveNetworks(list) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(networksFile(), JSON.stringify(list, null, 2));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function bufferLine(netId, target, kind, text, extra = {}) {
  send('buffer-line', { netId, target, kind, text, ts: Date.now(), ...extra });
  logLine(netId, target, kind, text, extra);
}

function fmtDur(s) {
  s = Math.max(0, Math.floor(s));
  const p = [];
  if (s >= 86400) { p.push(`${Math.floor(s / 86400)}d`); s %= 86400; }
  if (s >= 3600) { p.push(`${Math.floor(s / 3600)}h`); s %= 3600; }
  if (s >= 60) { p.push(`${Math.floor(s / 60)}m`); s %= 60; }
  p.push(`${s}s`);
  return p.join(' ');
}

// Print a whois as text lines (mIRC-style) to the configured destination.
function printWhoisText(netId, w) {
  const mode = getSettings().whoisTarget || 'active';   // active | status | window
  let target = '*status*';
  if (mode === 'active') target = activeByNet.get(netId) || '*status*';
  else if (mode === 'window') target = '*whois*';
  const line = (t) => bufferLine(netId, target, 'whois', t, { nick: w.nick });
  line(`${w.nick} is ${w.user}@${w.host}${w.realname ? ` * ${w.realname}` : ''}`);
  if (w.account) line(`${w.nick} is logged in as ${w.account}`);
  if (w.channels && w.channels.length) line(`${w.nick} is on ${w.channels.join(' ')}`);
  if (w.server) line(`${w.nick} is using ${w.server}${w.serverInfo ? ` (${w.serverInfo})` : ''}`);
  if (w.oper) line(`${w.nick} is an IRC operator`);
  if (w.secure) line(`${w.nick} is using a secure connection (TLS)`);
  if (w.away) line(`${w.nick} is away: ${w.away}`);
  if (w.idle) line(`${w.nick} has been idle ${fmtDur(w.idle)}${w.signon ? `, signed on ${new Date(w.signon * 1000).toLocaleString()}` : ''}`);
  line(`End of /WHOIS list.`);
}

// server-time (@time tag) → epoch ms, else now. Used for bouncer history playback.
function tagTime(tags) {
  if (tags && typeof tags.time === 'string') {
    const t = Date.parse(tags.time);
    if (!isNaN(t)) return t;
  }
  return Date.now();
}

// ---------- logging ----------

const LOGGED_KINDS = new Set(['msg', 'action', 'notice', 'join', 'part', 'quit', 'nick', 'kick', 'topic', 'mode']);

function logLine(netId, target, kind, text, extra) {
  if (target === '*status*' || !LOGGED_KINDS.has(kind)) return;
  const c = clients.get(netId);
  const net = ((c && (c.network || c.host)) || 'unknown').replace(/[^\w.-]/g, '_');
  const file = target.replace(/[^\w#&.\[\]{}^`|-]/g, '_').toLowerCase() + '.log';
  const dir = path.join(dataDir(), 'logs', net);
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `[${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}]`;
  const body = kind === 'msg' && extra.nick ? `<${extra.nick}> ${text}`
    : kind === 'action' && extra.nick ? `* ${extra.nick} ${text}`
    : kind === 'notice' && extra.nick ? `-${extra.nick}- ${text}`
    : `* ${text}`;
  fs.mkdir(dir, { recursive: true }, (err) => {
    if (!err) fs.appendFile(path.join(dir, file), `${stamp} ${body}\n`, () => {});
  });
}

// ---------- ignore list ----------

let ignoreList = null;
function ignoreFile() { return path.join(dataDir(), 'ignore.json'); }
function getIgnores() {
  if (!ignoreList) {
    try { ignoreList = JSON.parse(fs.readFileSync(ignoreFile(), 'utf8')); } catch (_) { ignoreList = []; }
    if (!Array.isArray(ignoreList)) ignoreList = [];
  }
  return ignoreList;
}
function saveIgnores() {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(ignoreFile(), JSON.stringify(getIgnores(), null, 2));
}
function maskToRe(mask) {
  if (!mask.includes('!') && !mask.includes('@')) mask = `${mask}!*@*`;
  return new RegExp('^' + mask.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
}
// A rule is either a plain mask string (all types) or { mask, types:[...], channels:[...] }.
function ruleMask(r) { return typeof r === 'string' ? r : (r.mask || '*'); }
function ruleTypes(r) { return (typeof r === 'string' || !r.types || !r.types.length) ? null : r.types; }
function ruleChans(r) { return (typeof r === 'string' || !r.channels || !r.channels.length) ? null : r.channels; }

// type: 'text'|'notice'|'action'|'ctcp'|'join'|'part'|'quit'|'nick'|'kick'|'mode'|'topic'
function isIgnored(nick, user, host, type, chan) {
  if (!nick) return false;
  const full = `${nick}!${user || '*'}@${host || '*'}`;
  return getIgnores().some((r) => {
    try {
      if (!maskToRe(ruleMask(r)).test(full)) return false;
      const types = ruleTypes(r);
      if (types && type && !types.includes(type)) return false;
      const chans = ruleChans(r);
      if (chans && chan && !chans.some((c) => c.toLowerCase() === chan.toLowerCase())) return false;
      return true;
    } catch (_) { return false; }
  });
}

// ---------- settings ----------

let settingsCache = null;
function settingsFile() { return path.join(dataDir(), 'settings.json'); }
function getSettings() {
  if (!settingsCache) {
    try { settingsCache = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (_) { settingsCache = {}; }
  }
  return settingsCache;
}
function saveSettings(s) {
  settingsCache = { ...getSettings(), ...s };
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settingsCache, null, 2));
}

function setupEngine() {
  fs.mkdirSync(scriptsDir(), { recursive: true });
  engine = new MslEngine({
    echo: ({ client, target, text, kind }) => {
      const netId = client ? client.__netId : firstNetId();
      bufferLine(netId, target || '*status*', kind || 'echo', text);
    },
    scriptError: (text) => {
      bufferLine(firstNetId(), '*status*', 'error', `* Script error: ${text}`);
    },
    getActiveTarget: (client) => (client ? activeByNet.get(client.__netId) || null : null),
    dialogOpen: (def) => send('dialog-open', def),
    dialogClose: (p) => send('dialog-close', p),
    dialogUpdate: (p) => send('dialog-update', p),
    windowOpen: (w) => send('cwin-open', w),
    windowUpdate: (w) => send('cwin-update', w),
    windowClose: (p) => send('cwin-close', p),
    windowActivate: (p) => send('cwin-activate', p),
    // Phase C2 sockets: SSRF guard + a default client so socket handlers can /msg.
    socketAllowed: (host, port, opts) => socketConnectAllowed(host, port, opts),
    getSocketClient: () => clients.get(firstNetId()) || null,
  }, dataDir());

  const files = fs.readdirSync(scriptsDir()).filter((f) => f.endsWith('.mrc'));
  const popupsPath = path.join(scriptsDir(), 'popups.mrc');
  if (!files.includes('popups.mrc')) {
    fs.writeFileSync(popupsPath, POPUPS_SCRIPT);
    files.push('popups.mrc');
  } else {
    // upgrade the old shipped default (which duplicated the built-in menus)
    try { if (fs.readFileSync(popupsPath, 'utf8') === OLD_POPUPS_SCRIPT) fs.writeFileSync(popupsPath, POPUPS_SCRIPT); } catch (_) {}
  }
  if (!files.includes('welcome.mrc') && files.length === 1) { // only popups existed, meaning fresh install
    fs.writeFileSync(path.join(scriptsDir(), 'welcome.mrc'), DEFAULT_SCRIPT);
    files.push('welcome.mrc');
  }
  if (!files.includes('demo-dialog.mrc')) {
    fs.writeFileSync(path.join(scriptsDir(), 'demo-dialog.mrc'), DEMO_DIALOG_SCRIPT);
    files.push('demo-dialog.mrc');
  }

  // Load popups first so other scripts can append to them
  if (files.includes('popups.mrc')) {
    engine.loadScript('popups.mrc', fs.readFileSync(path.join(scriptsDir(), 'popups.mrc'), 'utf8'));
  }
  for (const f of files) {
    if (f !== 'popups.mrc') {
      engine.loadScript(f, fs.readFileSync(path.join(scriptsDir(), f), 'utf8'));
    }
  }
}

function firstNetId() { return clients.keys().next().value ?? 0; }

// top-level labels of any `menu menubar` blocks (for the toolbar Menus dropdown)
function menubarTopLabels() {
  if (!engine) return [];
  const ctx = engine.makeCtx(clients.values().next().value || null, {}, '');
  const items = engine.buildMenu('menubar', ctx);
  return (items || []).filter(Boolean).map((i) => (i.label || '').replace(/&/g, '').trim());
}
ipcMain.handle('menubar-list', () => menubarTopLabels());

function wireClient(netId, c) {
  c.__netId = netId;
  const status = (text, kind = 'info') => bufferLine(netId, '*status*', kind, text);

  c.on('connected', () => status(`* Connected to ${c.host}:${c.port}${c.useTls ? ' (TLS)' : ''}`));
  c.on('registered', () => {
    c.__retries = 0;
    status(`* Registered as ${c.nick} on ${c.network}`);
    send('net-update', { netId, nick: c.nick, network: c.network, connected: true });
    const rejoin = new Set([...(c.__autojoin || []), ...(c.__joined || [])]);
    if (rejoin.size) c.sendRaw(`JOIN ${[...rejoin].join(',')}`);
    engine.dispatch('CONNECT', c, {}, activeByNet.get(netId));
  });
  c.on('join', (e) => { // track own channels for rejoin-on-reconnect
    if (e.nick === c.nick) (c.__joined = c.__joined || new Set()).add(e.channel);
  });
  c.on('part', (e) => { if (e.nick === c.nick && c.__joined) c.__joined.delete(e.channel); });
  c.on('kick', (e) => { if (e.knick === c.nick && c.__joined) c.__joined.delete(e.channel); });
  c.on('disconnected', () => {
    status('* Disconnected');
    send('net-update', { netId, connected: false });
    engine.dispatch('DISCONNECT', c, {}, activeByNet.get(netId));
    if (!c.userQuit && clients.has(netId)) {
      c.__retries = (c.__retries || 0) + 1;
      if (c.__retries > 5) { status('* Giving up after 5 reconnect attempts'); return; }
      const delay = Math.min(60, 5 * c.__retries);
      status(`* Reconnecting in ${delay}s (attempt ${c.__retries}/5)`);
      c.__reconnectTimer = setTimeout(() => {
        if (clients.has(netId) && !c.userQuit) { status(`* Reconnecting to ${c.host}:${c.port}…`); c.connect(); }
      }, delay * 1000);
    }
  });
  c.on('raw-out', (l) => { if (/^(WHOIS|MODE|LIST)/i.test(l)) status(`>> ${l}`, 'raw'); });

  c.on('line', (m) => {
    // fire `raw <numeric>:*:` script events on server numerics
    if (/^\d+$/.test(m.command)) {
      engine.dispatch('RAW', c, { numeric: m.command, text: m.params.join(' '), target: '' }, activeByNet.get(netId));
    }
    if (/^\d+$/.test(m.command) && !['353', '332', '005'].includes(m.command) && !m.__consumed) {
      status(m.params.slice(1).join(' '), 'server');
    }
  });

  c.on('whois', (w) => {
    // UI-requested whois (nicklist / whois button) pops the dialog; a typed
    // /whois prints formatted text to the configured destination, like mIRC.
    if (c.__whoisUI && c.__whoisUI.has(w.nick.toLowerCase())) {
      c.__whoisUI.delete(w.nick.toLowerCase());
      send('whois', { netId, ...w });
    } else {
      printWhoisText(netId, w);
    }
  });
  c.on('list-start', () => send('chan-list-start', { netId }));
  c.on('list-chunk', (channels) => send('chan-list-chunk', { netId, channels }));
  c.on('list-end', () => send('chan-list-end', { netId }));
  c.on('chanmodes', (e) => send('chan-info', { netId, type: 'modes', ...e }));
  c.on('banlist', (e) => send('chan-info', { netId, type: 'bans', ...e }));
  c.on('quietlist', (e) => send('chan-info', { netId, type: 'quiets', ...e }));

  c.on('bouncer-networks', (networks) => {
    status(`* Discovered ${networks.length} bouncer networks`);
    for (const net of networks) {
      status(`* Auto-connecting to ${net.name} (state=${net.state || 'unknown'})...`);
      connectNet({
        ...c.__opts,
        bouncerNet: undefined,
        bouncerNetworksEnabled: false,
        bouncerBindNetId: net.netid,
        label: `${c.__opts.name || c.__opts.host} / ${net.name}`
      });
    }
    // Disconnect the master connection to prevent multiplexed duplicate messages
    status(`* Closing master bouncer connection...`);
    c.userQuit = true;
    c.sendRaw('QUIT');
    setTimeout(() => {
      if (clients.has(netId)) {
        clients.delete(netId);
        c.sock && c.sock.destroy();
      }
    }, 1000);
  });

  c.on('text', (e) => {
    const isChan = c.isChannel(e.target);
    if (isIgnored(e.nick, e.user, e.host, 'text', isChan ? e.target : '')) return;
    const target = isChan ? e.target : e.nick;
    bufferLine(netId, target, 'msg', e.text, { nick: e.nick, ts: tagTime(e.tags) });
    engine.dispatch('TEXT', c, { ...e, chan: isChan ? e.target : '' }, activeByNet.get(netId));
  });
  c.on('action', (e) => {
    const isChan = c.isChannel(e.target);
    if (isIgnored(e.nick, e.user, e.host, 'action', isChan ? e.target : '')) return;
    const target = isChan ? e.target : e.nick;
    bufferLine(netId, target, 'action', e.text, { nick: e.nick, ts: tagTime(e.tags) });
    engine.dispatch('ACTION', c, { ...e, chan: isChan ? e.target : '' }, activeByNet.get(netId));
  });
  c.on('tagmsg', (e) => {
    if (e.tags['+typing'] !== undefined) {
      send('typing', { netId, target: e.target, nick: e.nick, status: e.tags['+typing'] || 'done' });
    }
  });
  c.on('away-notify', (e) => { for (const ch of e.channels) sendUsers(netId, c, ch); });
  c.on('dcc', (e) => handleDccOffer(netId, c, e));

  c.on('notice', (e) => {
    const isChan = c.isChannel(e.target);
    if (isIgnored(e.nick, e.user, e.host, 'notice', isChan ? e.target : '')) return;
    bufferLine(netId, isChan ? e.target : '*status*', 'notice', e.text, { nick: e.nick || c.host, ts: tagTime(e.tags) });
    engine.dispatch('NOTICE', c, { ...e, chan: isChan ? e.target : '' }, activeByNet.get(netId));
  });
  c.on('self-message', (e) => {
    bufferLine(netId, e.target, e.action ? 'action' : e.notice ? 'notice' : 'msg', e.text, { nick: c.nick, self: true });
  });
  c.on('join', (e) => {
    if (!isIgnored(e.nick, e.user, e.host, 'join', e.channel))
      bufferLine(netId, e.channel, 'join', `${e.nick} (${e.user}@${e.host}) joined ${e.channel}`, { nick: e.nick });
    sendUsers(netId, c, e.channel);
    engine.dispatch('JOIN', c, { ...e, chan: e.channel }, activeByNet.get(netId));
  });
  c.on('part', (e) => {
    if (!isIgnored(e.nick, e.user, e.host, 'part', e.channel))
      bufferLine(netId, e.channel, 'part', `${e.nick} left ${e.channel}${e.reason ? ` (${e.reason})` : ''}`, { nick: e.nick });
    sendUsers(netId, c, e.channel);
    engine.dispatch('PART', c, { ...e, chan: e.channel }, activeByNet.get(netId));
  });
  c.on('kick', (e) => {
    if (!isIgnored(e.nick, e.user, e.host, 'kick', e.channel))
      bufferLine(netId, e.channel, 'kick', `${e.knick} was kicked by ${e.nick}${e.reason ? ` (${e.reason})` : ''}`);
    sendUsers(netId, c, e.channel);
    engine.dispatch('KICK', c, { ...e, chan: e.channel }, activeByNet.get(netId));
    if (e.knick === c.nick && getSettings().autoRejoin) {
      setTimeout(() => c.sendRaw(`JOIN ${e.channel}`), 2000);
    }
  });
  c.on('quit', (e) => {
    const hide = isIgnored(e.nick, e.user, e.host, 'quit');
    for (const ch of e.channels) {
      if (!hide) bufferLine(netId, ch, 'quit', `${e.nick} quit${e.reason ? ` (${e.reason})` : ''}`, { nick: e.nick });
      sendUsers(netId, c, ch);
    }
    engine.dispatch('QUIT', c, e, activeByNet.get(netId));
  });
  c.on('nick', (e) => {
    const hide = isIgnored(e.nick, e.user, e.host, 'nick');
    for (const ch of e.channels) {
      if (!hide) bufferLine(netId, ch, 'nick', `${e.nick} is now known as ${e.newnick}`);
      sendUsers(netId, c, ch);
    }
    if (e.nick === c.nick || e.newnick === c.nick) send('net-update', { netId, nick: c.nick });
    engine.dispatch('NICK', c, e, activeByNet.get(netId));
  });
  c.on('topic', (e) => {
    if (!isIgnored(e.nick, e.user, e.host, 'topic', e.channel))
      bufferLine(netId, e.channel, 'topic', `${e.nick} set topic: ${e.topic}`);
    send('topic', { netId, target: e.channel, topic: e.topic });
  });
  c.on('mode', (e) => {
    const isChan = (e.target || '').startsWith('#');
    if (isIgnored(e.nick, null, null, 'mode', isChan ? e.target : '')) return;
    bufferLine(netId, isChan ? e.target : '*status*', 'mode', `${e.nick || 'server'} sets mode ${e.target} ${e.modes}`);
  });
  c.on('names', (e) => {
    sendUsers(netId, c, e.channel);
    const ch = c.chan(e.channel);
    if (ch) send('topic', { netId, target: ch.name, topic: ch.topic });
  });
  c.on('ctcp', (e) => { if (!isIgnored(e.nick, e.user, e.host, 'ctcp')) bufferLine(netId, '*status*', 'info', `* CTCP ${e.cmd} from ${e.nick}`); });
  c.on('message', (e) => bufferLine(netId, '*status*', e.type === 'error' ? 'error' : 'info', e.text));
}

function sendUsers(netId, c, chName) {
  const ch = c.chan(chName);
  if (!ch) { send('users', { netId, target: chName, users: [] }); return; }
  const users = [...ch.users.entries()]
    .map(([nick, pfx]) => ({ nick, pfx: (pfx || '').slice(0, 1), away: c.isAway && c.isAway(nick) }))
    .sort((a, b) => c.prefixRank(a.pfx) - c.prefixRank(b.pfx) || a.nick.localeCompare(b.nick, undefined, { sensitivity: 'base' }));
  send('users', { netId, target: ch.name, users });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 760,
    minHeight: 480,
    backgroundColor: '#10141b',
    title: 'jIRC',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  setupEngine();
  createWindow();
});

app.on('window-all-closed', () => {
  const qm = getSettings().quitMsg || 'jIRC - The modern IRC client';
  for (const c of clients.values()) { clearTimeout(c.__reconnectTimer); c.disconnect(qm); }
  try { if (engine) engine.sockets.closeAll(); } catch (_) {}
  app.quit();
});

// ---------- IPC ----------

function connectNet(opts) {
  const netId = nextNetId++;
  if (opts.bouncer && !opts.bouncerNet && !opts.bouncerBindNetId) opts.bouncerNetworksEnabled = true;
  const c = new IrcClient({ id: netId, ...opts });
  c.__opts = opts; // save for spawning
  c.__autojoin = Array.isArray(opts.autojoin) ? opts.autojoin : [];
  clients.set(netId, c);
  wireClient(netId, c);
  const label = opts.label || opts.bouncerNet || opts.host;
  send('net-add', { netId, name: label, nick: opts.nick });
  c.connect();
  return netId;
}

ipcMain.handle('connect', (ev, opts) => connectNet(opts));

// ---------- Bouncer network discovery ----------

ipcMain.handle('bouncer-probe', (ev, opts) => bouncerProbe(opts));

// ---------- Network list ----------

ipcMain.handle('networks-list', () => {
  let list = loadNetworks();
  if (!list) { list = DEFAULT_NETWORKS; saveNetworks(list); }
  return list;
});

ipcMain.handle('network-save', (ev, net) => {
  const list = loadNetworks() || DEFAULT_NETWORKS.slice();
  const i = list.findIndex((n) => n.name === net.name);
  if (i === -1) list.push(net); else list[i] = net;
  saveNetworks(list);
  return list;
});

ipcMain.handle('network-delete', (ev, name) => {
  const list = (loadNetworks() || DEFAULT_NETWORKS.slice()).filter((n) => n.name !== name);
  saveNetworks(list);
  return list;
});

ipcMain.handle('disconnect', (ev, { netId, reason }) => {
  const c = clients.get(netId);
  const qm = reason || getSettings().quitMsg || 'jIRC - The modern IRC client';
  if (c) { clearTimeout(c.__reconnectTimer); c.disconnect(qm); }
});

ipcMain.on('active-changed', (ev, { netId, target }) => {
  activeByNet.set(netId, target === '*status*' ? null : target);
});

ipcMain.handle('net-cmd', (ev, { netId, cmd }) => {
  const c = clients.get(netId);
  if (c) c.sendRaw(cmd);
});

ipcMain.handle('set-away', (ev, msg) => {
  for (const c of clients.values()) {
    if (c.registered) c.sendRaw(`AWAY${msg ? ` :${msg}` : ''}`);
  }
});

ipcMain.handle('input', (ev, { netId, target, text }) => {
  const c = clients.get(netId);
  if (!c) return;
  const active = target === '*status*' ? null : target;
  activeByNet.set(netId, active);

  if (text.startsWith('/') && !text.startsWith('//')) {
    // /dcc send <nick> [file] — opens a file picker if no path given
    const dm = text.match(/^\/dcc\s+send\s+(\S+)(?:\s+(.+))?\s*$/i);
    if (dm) {
      if (dm[2] && fs.existsSync(dm[2])) dccSendFile(netId, dm[1], dm[2]);
      else dialog.showOpenDialog(win, { title: `Send a file to ${dm[1]}`, properties: ['openFile'] })
        .then((r) => { if (!r.canceled && r.filePaths[0]) dccSendFile(netId, dm[1], r.filePaths[0]); });
      return;
    }
    // /ignore [-r] <mask> | /ignore -l — client-level ignore list
    const im = text.match(/^\/ignore(?:\s+(-\S+))?(?:\s+(\S+))?\s*$/i);
    if (im) {
      const status = (t) => bufferLine(netId, '*status*', 'info', t);
      const list = getIgnores();
      if (im[1] === '-l' || (!im[1] && !im[2])) {
        status(list.length ? `* Ignoring: ${list.map(ruleMask).join(', ')}` : '* Ignore list is empty');
      } else if (im[1] === '-r' && im[2]) {
        const before = list.length;
        ignoreList = list.filter((r) => ruleMask(r).toLowerCase() !== im[2].toLowerCase());
        saveIgnores();
        status(before === ignoreList.length ? `* Not ignoring ${im[2]}` : `* Removed ignore: ${im[2]}`);
      } else if (im[2]) {
        if (!list.some((r) => ruleMask(r).toLowerCase() === im[2].toLowerCase())) { list.push(im[2]); saveIgnores(); }
        status(`* Ignoring ${im[2]}`);
      }
      return;
    }
    // /server [host] [port] [password] — client-level, opens a new network
    const sm = text.match(/^\/server\s+(-\S+\s+)?(\S+)(?:\s+(\+?\d+))?(?:\s+(\S+))?/i);
    if (sm) {
      const port = sm[3] ? parseInt(sm[3].replace('+', ''), 10) : 6697;
      const tls = sm[3] ? sm[3].startsWith('+') || port === 6697 : true;
      connectNet({ host: sm[2], port, tls, nick: c.nick, password: sm[4] || undefined });
      return;
    }
    engine.runCommand(c, active, text);
    return;
  }
  const plain = text.startsWith('//') ? text.slice(1) : text;
  const { halted } = engine.dispatch('INPUT', c, {
    chan: active && active.startsWith('#') ? active : '',
    target: active, text: plain,
  }, active);
  if (!halted && active) c.say(active, plain);
  if (!active) bufferLine(netId, '*status*', 'error', '* Not a chat window — use /join #channel or /msg');
});

// UI whois — flags this nick so the reply pops the dialog instead of printing text
ipcMain.handle('whois-dialog', (ev, { netId, nick }) => {
  const c = clients.get(netId);
  if (!c || !c.registered) return;
  c.__whoisUI = c.__whoisUI || new Set();
  c.__whoisUI.add(String(nick).toLowerCase());
  c.sendRaw(`WHOIS ${nick} ${nick}`); // double arg → server includes idle time
});

ipcMain.handle('chan-central-open', (ev, { netId, channel }) => {
  const c = clients.get(netId);
  if (!c || !c.registered) return;
  c.sendRaw(`MODE ${channel}`);
  c.sendRaw(`MODE ${channel} +b`);
  c.sendRaw(`MODE ${channel} q`); // quiet list on solanum/charybdis nets; harmless elsewhere
});

ipcMain.handle('close-buffer', (ev, { netId, target }) => {
  const c = clients.get(netId);
  if (c && (target.startsWith('#') || target.startsWith('&')) && c.chan(target)) {
    c.sendRaw(`PART ${target}`);
  }
});

// mSL dialog interaction from the renderer (clicks, edits, closes)
ipcMain.handle('dialog-event', (ev, payload) => {
  engine.handleDialogEvent(payload || {});
});

// ---------- Variables (Remotes → Variables tab) ----------

ipcMain.handle('vars-list', () => {
  return [...engine.globals.entries()].map(([k, v]) => `${k} ${v}`).join('\n');
});

ipcMain.handle('vars-save', (ev, text) => {
  engine.globals.clear();
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (!t || !t.startsWith('%')) continue;
    const sp = t.search(/\s/);
    if (sp === -1) engine.globals.set(t, '');
    else engine.globals.set(t.slice(0, sp), t.slice(sp + 1).trim());
  }
  engine._saveVars();
  return engine.globals.size;
});

// ---------- Scripts (Alt+R editor) ----------

ipcMain.handle('scripts-list', () => {
  return fs.readdirSync(scriptsDir()).filter((f) => f.endsWith('.mrc')).sort();
});

ipcMain.handle('script-read', (ev, name) => {
  return fs.readFileSync(path.join(scriptsDir(), path.basename(name)), 'utf8');
});

ipcMain.handle('script-write', (ev, { name, content }) => {
  const file = path.basename(name);
  fs.writeFileSync(path.join(scriptsDir(), file), content);
  const res = engine.loadScript(file, content);
  return { ok: true, aliases: res.aliases, events: res.events, errors: res.errors };
});

ipcMain.handle('script-new', (ev, name) => {
  let file = path.basename(name).replace(/[^\w.-]/g, '_');
  if (!file.endsWith('.mrc')) file += '.mrc';
  const p = path.join(scriptsDir(), file);
  if (!fs.existsSync(p)) fs.writeFileSync(p, `; ${file}\n`);
  engine.loadScript(file, fs.readFileSync(p, 'utf8'));
  return file;
});

ipcMain.handle('script-delete', (ev, name) => {
  const file = path.basename(name);
  try { fs.unlinkSync(path.join(scriptsDir(), file)); } catch (_) {}
  engine.unloadScript(file);
  return true;
});

// Import pre-existing .mrc scripts via a native file picker; copies them into
// the scripts dir and loads them. Returns the list of imported filenames.
ipcMain.handle('script-import', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Import mIRC scripts',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'mIRC scripts', extensions: ['mrc', 'ini', 'txt'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (res.canceled) return [];
  fs.mkdirSync(scriptsDir(), { recursive: true });
  const imported = [];
  for (const src of res.filePaths) {
    let file = path.basename(src).replace(/[^\w.-]/g, '_');
    if (!/\.mrc$/i.test(file)) file += '.mrc';
    // avoid clobbering an existing script of the same name
    let dest = path.join(scriptsDir(), file);
    if (fs.existsSync(dest) && path.resolve(src) !== path.resolve(dest)) {
      const base = file.replace(/\.mrc$/i, '');
      let k = 2;
      while (fs.existsSync(path.join(scriptsDir(), `${base}-${k}.mrc`))) k++;
      file = `${base}-${k}.mrc`;
      dest = path.join(scriptsDir(), file);
    }
    try {
      fs.copyFileSync(src, dest);
      const r = engine.loadScript(file, fs.readFileSync(dest, 'utf8'));
      imported.push({ file, errors: r.errors.length });
    } catch (e) {
      bufferLine(firstNetId(), '*status*', 'error', `* Import failed for ${path.basename(src)}: ${e.message}`);
    }
  }
  return imported;
});

// ---------- Context Menus ----------

// Return the script-defined popup menu tree (serializable) so the renderer can
// draw it as a themed HTML menu. `&` accelerators are stripped for display.
ipcMain.handle('jirc-context-menu', (ev, { netId, type, target, chan }) => {
  const client = clients.get(netId);
  const ctx = engine.makeCtx(client, { chan: chan || '', target: chan || target, nick: target }, target);
  ctx.activeTarget = chan || target;
  const strip = (list) => list.map((it) => {
    if (!it) return null;
    if (it.submenu) return { label: (it.label || '').replace(/&/g, ''), submenu: strip(it.submenu) };
    return { label: (it.label || '').replace(/&/g, ''), command: it.command };
  });
  return strip(engine.buildMenu(type, ctx) || []);
});

// Run a popup item's command (invoked when the user clicks an HTML menu entry).
ipcMain.handle('run-menu-command', (ev, { netId, command, target, chan }) => {
  const client = clients.get(netId);
  const ctx = engine.makeCtx(client, { chan: chan || '', target: chan || target, nick: target }, target);
  ctx.activeTarget = chan || target;
  engine.runMenuCommand(command, ctx);
});

// ---------- custom @window interaction ----------

// click handlers defined via `menu @name { lbclick:… dclick:… }`
const CWIN_SPECIAL = new Set(['lbclick', 'dclick', 'sclick', 'uclick', 'rclick', 'mouse']);

function cwinCtx(netId, name, line) {
  const client = clients.get(netId);
  const ctx = engine.makeCtx(client, { chan: name, target: name, window: name }, String(line || ''));
  ctx.activeTarget = name;
  return ctx;
}
function cwinSpecial(items, event) {
  return (items || []).find((it) => it && it.command && (it.label || '').toLowerCase() === event);
}
function cwinPopupItems(items) {
  const strip = (list) => list
    .filter((it) => !it || it.submenu || !CWIN_SPECIAL.has((it.label || '').toLowerCase()))
    .map((it) => !it ? null
      : it.submenu ? { label: (it.label || '').replace(/&/g, ''), submenu: strip(it.submenu) }
      : { label: (it.label || '').replace(/&/g, ''), command: it.command });
  return strip(items || []);
}

// line click / double-click / window close from the renderer
ipcMain.handle('cwin-event', (ev, { netId, name, event, line }) => {
  if (event === 'close') {
    engine.dispatch('CLOSE', clients.get(netId), { chan: name, target: name, window: name }, name);
    engine.customWindows.delete(String(name).toLowerCase());
    return;
  }
  engine.windowLineEvent({ name, event, line });
  const ctx = cwinCtx(netId, name, line);
  const special = cwinSpecial(engine.buildMenu(name, ctx), event); // lbclick/dclick/…
  if (special) engine.runMenuCommand(special.command, ctx);
});

// right-click a window line → select it, fire lbclick, return the popup items
ipcMain.handle('cwin-menu', (ev, { netId, name, line }) => {
  engine.windowLineEvent({ name, event: 'lbclick', line });
  const ctx = cwinCtx(netId, name, line);
  const items = engine.buildMenu(name, ctx);
  const lb = cwinSpecial(items, 'lbclick');       // keep %vars like %linenumber in sync
  if (lb) engine.runMenuCommand(lb.command, ctx);
  return cwinPopupItems(items);
});

ipcMain.handle('cwin-run-menu', (ev, { netId, command, name, line }) => {
  engine.windowLineEvent({ name, event: 'lbclick', line });
  engine.runMenuCommand(command, cwinCtx(netId, name, line));
});

// ---------- Settings & File Uploading ----------

ipcMain.handle('settings-get', () => getSettings());

ipcMain.handle('settings-set', (ev, s) => {
  saveSettings(s);
  return true;
});

ipcMain.handle('ignores-get', () => getIgnores());
ipcMain.handle('ignores-set', (ev, list) => {
  ignoreList = list;
  saveIgnores();
  return true;
});

// ---------- link previews (Discord-style embeds) ----------

const linkPreviewCache = new Map(); // url -> { data, ts }
const LINK_CACHE_TTL = 6 * 60 * 60 * 1000;

// SSRF guard: never fetch loopback/private/link-local hosts (a hostile link in a
// channel must not be able to probe your LAN or grab your IP via a redirect).
function previewAllowed(u) {
  let url;
  try { url = new URL(u); } catch (_) { return false; }
  if (!/^https?:$/.test(url.protocol)) return false;
  const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = +m[1], b = +m[2];
    if (a === 127 || a === 10 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254)) return false;
  }
  if (h === '::1' || h.startsWith('fe80') || h.startsWith('fc') || h.startsWith('fd')) return false;
  return true;
}

// Phase C2 socket guard. By default a script may not open/listen on loopback,
// private, or link-local addresses (a hostile imported script must not be able
// to probe your LAN). Set `allowLocalSockets: true` in settings.json to lift it.
function socketConnectAllowed(host, port, opts) {
  if (getSettings().allowLocalSockets) return true;
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (opts && opts.listen) return true; // binding a local listener is fine; inbound is separate
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = +m[1], b = +m[2];
    if (a === 127 || a === 10 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254)) return false;
  }
  if (h === '::1' || h.startsWith('fe80') || h.startsWith('fc') || h.startsWith('fd')) return false;
  return true;
}

function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, e) =>
      ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }[e] || ''));
}
function clip(s, n) { s = String(s).trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function parseLinkMeta(html, finalUrl) {
  const head = html.slice(0, 250000);
  const meta = (prop) => {
    const re = new RegExp('<meta[^>]+(?:property|name)=["\\\']' + prop + '["\\\'][^>]*>', 'i');
    const tag = head.match(re);
    if (!tag) return '';
    const c = tag[0].match(/content=["\']([^"\']*)["\']/i);
    return c ? decodeEntities(c[1]).trim() : '';
  };
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = meta('og:title') || (titleTag ? decodeEntities(titleTag[1]).trim() : '');
  const description = meta('og:description') || meta('twitter:description') || meta('description');
  let site = meta('og:site_name');
  if (!site) { try { site = new URL(finalUrl).hostname.replace(/^www\./, ''); } catch (_) {} }
  if (!title && !description) return null;
  return { url: finalUrl, title: clip(title, 200), description: clip(description, 400), siteName: clip(site, 60) };
}

async function readCapped(res, max) {
  if (!res.body || !res.body.getReader) return await res.text();
  const reader = res.body.getReader();
  const chunks = []; let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value)); total += value.length;
  }
  try { reader.cancel(); } catch (_) {}
  return Buffer.concat(chunks).toString('utf8');
}

ipcMain.handle('link-preview', async (ev, url) => {
  if (!getSettings().linkPreviews) return null;
  if (typeof url !== 'string' || !previewAllowed(url)) return null;
  const hit = linkPreviewCache.get(url);
  if (hit && Date.now() - hit.ts < LINK_CACHE_TTL) return hit.data;
  let data = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; jIRC link preview)', accept: 'text/html,application/xhtml+xml' } });
    clearTimeout(timer);
    if (res.ok && previewAllowed(res.url || url) && /text\/html|xhtml/i.test(res.headers.get('content-type') || '')) {
      data = parseLinkMeta(await readCapped(res, 512 * 1024), res.url || url);
    }
  } catch (_) { data = null; }
  linkPreviewCache.set(url, { data, ts: Date.now() });
  return data;
});

ipcMain.handle('upload-file', async (ev, fileObj) => {
  try {
    const s = getSettings();
    const uploader = s.uploader || 'chibisafe';
    if (!fileObj || !fileObj.data) throw new Error('File data is missing');
    const blob = new Blob([fileObj.data]);
    const formData = new FormData();
    formData.append('file', blob, fileObj.name || 'upload');

    let res;
    if (uploader === 'chibisafe') {
      if (!s.chibiUrl || !s.chibiKey) throw new Error('Chibisafe not configured');
      res = await fetch(`${s.chibiUrl.replace(/\/$/, '')}/api/upload`, {
        method: 'POST',
        headers: { 'x-api-key': s.chibiKey },
        body: formData
      });
    } else if (uploader === 'zipline') {
      if (!s.zipUrl || !s.zipToken) throw new Error('Zipline not configured');
      const headers = { authorization: s.zipToken };
      if (fileObj.preserveName) {
        headers['x-zipline-format'] = 'name';
        headers['x-zipline-original-name'] = 'true';
      }
      res = await fetch(`${s.zipUrl.replace(/\/$/, '')}/api/upload`, {
        method: 'POST',
        headers,
        body: formData
      });
    } else {
      throw new Error('Unknown uploader engine');
    }

    if (!res.ok) throw new Error(`Upload failed: ${res.status} ${res.statusText}`);
    const json = await res.json();
    if (uploader === 'chibisafe' && json.url) return json.url;
    if (uploader === 'zipline' && json.files && json.files.length) {
      const f = json.files[0];
      return typeof f === 'string' ? f : (f.url || f);
    }
    throw new Error('Invalid response from uploader');
  } catch (err) {
    return { error: err.message };
  }
});
