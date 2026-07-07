'use strict';
/* global jirc */

const nets = new Map(); // netId -> {name, nick, buffers: Map(key->buf), order: []}
let active = null;      // {netId, key}
const inputHistory = [];
let histPos = -1;

const $ = (id) => document.getElementById(id);
const treeEl = $('tree'), workspaceEl = $('workspace');
const inputEl = $('input'), topicEl = $('topic'), mynickEl = $('mynick');

// click the topic bar to expand a long/multi-line topic; collapse on re-click
topicEl.addEventListener('click', () => {
  const overflowing = topicEl.scrollWidth > topicEl.clientWidth;
  if (topicEl.classList.contains('expanded') || overflowing) {
    topicEl.classList.toggle('expanded');
  }
});
// strip mIRC control codes for plain-text contexts (tooltips, tree labels)
function stripIrcCodes(text) {
  return String(text)
    .replace(/\x03\d{0,2}(,\d{1,2})?/g, '')                 // colour
    .replace(/\x04[0-9A-Fa-f]{6}(,[0-9A-Fa-f]{6})?/g, '')   // hex colour
    .replace(/[\x02\x1D\x1F\x0F\x16\x11\x1E]/g, '');        // bold/italic/underline/reset/reverse/mono/strike
}

function setTopic(text) {
  topicEl.classList.remove('expanded');
  topicEl.textContent = '';
  topicEl.appendChild(renderIrcText(text));   // render colour/format codes
  topicEl.title = stripIrcCodes(text);        // plain text for the tooltip
}

// ---------- buffers ----------

function bufKey(t) { return String(t).toLowerCase(); }

function getBuf(netId, target, create = true) {
  const net = nets.get(netId);
  if (!net) return null;
  const key = bufKey(target);
  if (!net.buffers.has(key)) {
    if (!create) return null;
    const type = target === '*status*' ? 'status'
      : (target.startsWith('#') || target.startsWith('&')) ? 'channel' : 'query';
    
    const body = document.createElement('div');
    body.className = 'mdi-body';
    
    let content = document.createElement('div');
    content.className = 'mdi-content messages';
    
    let nicklist = null, split = null;
    if (type === 'channel') {
      content = document.createElement('div'); content.className = 'mdi-content';
      split = document.createElement('div');
      split.className = 'mdi-split';
      nicklist = document.createElement('div');
      nicklist.className = 'mdi-nicklist';
      
      let dragging = false;
      split.onmousedown = (e) => { e.preventDefault(); dragging = true; split.classList.add('active'); };
      document.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const rect = body.getBoundingClientRect();
        const w = Math.max(100, Math.min(300, rect.right - e.clientX));
        nicklist.style.width = w + 'px';
      });
      document.addEventListener('mouseup', () => { if (dragging) { dragging = false; split.classList.remove('active'); } });
      body.append(content, split, nicklist);
    } else {
      body.append(content);
    }

    const title = document.createElement('div');
    title.className = 'mdi-title';
    title.textContent = target === '*status*' ? 'Status' : target === '*whois*' ? 'Whois' : target;
    const ctrl = document.createElement('div');
    ctrl.className = 'mdi-controls';
    const btnMax = document.createElement('button'); btnMax.className = 'mdi-btn'; btnMax.textContent = '□';
    const btnClose = document.createElement('button'); btnClose.className = 'mdi-btn'; btnClose.textContent = '✕';
    ctrl.append(btnMax, btnClose);
    const tb = document.createElement('div');
    tb.className = 'mdi-titlebar';
    tb.append(title, ctrl);
    
    const win = document.createElement('div');
    win.className = 'mdi-window maximized focused';
    win.style.left = '0'; win.style.top = '0'; win.style.width = '100%'; win.style.height = '100%';
    win.append(tb, body);
    workspaceEl.append(win);

    const b = {
      key, name: target === '*status*' ? 'Status' : target === '*whois*' ? 'Whois' : target, type,
      lines: [], users: [], topic: '', unread: false, highlight: false, lastRead: 0,
      windowEl: win, contentEl: content, nicklistEl: nicklist, isMaximized: true
    };
    
    win.oncontextmenu = async (e) => {
      // the nicklist has its own menu
      if (e.target.closest('.nl-user')) return;
      e.preventDefault();
      closeMenu();
      const items = type === 'channel' ? [
        { label: 'Channel Central…', onClick: () => openChanCentral(netId, target) },
        null,
        { label: 'Part Channel', onClick: () => cmd('/part ' + target) },
        { label: 'Clear Buffer', onClick: () => { b.lines = []; b.contentEl.textContent = ''; } },
      ] : [
        { label: 'Clear Buffer', onClick: () => { b.lines = []; b.contentEl.textContent = ''; } },
      ];
      // append script-defined popups (menu channel / query / status)
      const menuType = type === 'channel' ? 'channel' : type === 'query' ? 'query' : 'status';
      try {
        const scripted = await jirc.contextMenu(netId, menuType, target, type === 'channel' ? target : '');
        if (scripted && scripted.length) items.push(null, ...scriptMenuItems(scripted, netId, target, type === 'channel' ? target : ''));
      } catch (_) { /* ignore */ }
      showMenu(items, e.clientX, e.clientY);
    };
    
    // MDI events
    win.onmousedown = () => switchTo(netId, key);
    btnMax.onclick = (e) => {
      e.stopPropagation();
      b.isMaximized = !b.isMaximized;
      if (b.isMaximized) {
        win.style.left = '0'; win.style.top = '0'; win.style.width = '100%'; win.style.height = '100%';
        win.classList.add('maximized');
      } else {
        win.style.left = '20px'; win.style.top = '20px'; win.style.width = '500px'; win.style.height = '400px';
        win.classList.remove('maximized');
      }
    };
    btnClose.onclick = (e) => {
      e.stopPropagation();
      jirc.closeBuffer(netId, target);
    };
    
    // dragging logic
    let dragging = false, dx, dy;
    tb.onmousedown = (e) => {
      if (b.isMaximized) return;
      switchTo(netId, key);
      dragging = true;
      dx = e.clientX - win.offsetLeft;
      dy = e.clientY - win.offsetTop;
    };
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      win.style.left = (e.clientX - dx) + 'px';
      win.style.top = (e.clientY - dy) + 'px';
    });
    document.addEventListener('mouseup', () => dragging = false);

    net.buffers.set(key, b);

    net.order.push(key);
    renderTree();
  }
  return net.buffers.get(key);
}


function switchTo(netId, key) {
  active = { netId, key };
  const net = nets.get(netId);
  const buf = net.buffers.get(key);
  buf.unread = false; buf.highlight = false;
  jirc.setActive(netId, buf.type === 'status' ? '*status*' : buf.name);
  mynickEl.textContent = net.nick || '';
  setTopic(buf.topic || (buf.type === 'status' ? net.name : buf.name));
  
  // MDI z-index and focus
  let maxZ = 1;
  document.querySelectorAll('.mdi-window').forEach(w => {
    const z = parseInt(w.style.zIndex || 1, 10);
    if (z > maxZ) maxZ = z;
    w.classList.remove('focused');
  });
  
  // To handle maximized windows: if the active window is maximized, we should hide other maximized windows so they don't block.
  // Wait, if it's maximized, it just covers them. z-index handles it.
  
  buf.windowEl.style.zIndex = maxZ + 1;
  buf.windowEl.classList.add('focused');
  
  renderTree();
  renderMessages();
  renderNicklist();
  inputEl.focus();
}


function activeBuf() {
  if (!active) return null;
  const net = nets.get(active.netId);
  return net ? net.buffers.get(active.key) : null;
}

// ---------- rendering ----------

function renderTree() {
  treeEl.textContent = '';
  for (const [netId, net] of nets) {
    const h = document.createElement('div');
    h.className = 'tree-net';
    const tw = document.createElement('span');
    tw.className = 'twist';
    tw.textContent = net.collapsed ? '▶' : '▼';
    const dot = document.createElement('span');
    dot.className = 'dot' + (net.connected === true ? ' on' : net.connected === false ? ' off' : '');
    dot.title = net.connected === true ? 'Connected' : net.connected === false ? 'Disconnected' : 'Connecting…';
    const nm = document.createElement('span');
    nm.className = 'nname';
    nm.textContent = net.network || net.name;
    h.append(tw, dot, nm);
    tw.onclick = (e) => { e.stopPropagation(); net.collapsed = !net.collapsed; renderTree(); };
    h.onclick = () => switchTo(netId, bufKey('*status*'));
    treeEl.appendChild(h);
    if (net.collapsed) continue;

    const bufs = [...net.buffers.values()];
    const alpha = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    const groups = [
      [null, bufs.filter((b) => b.type === 'status')],
      ['channels', bufs.filter((b) => b.type === 'channel').sort(alpha)],
      ['queries', bufs.filter((b) => b.type === 'query').sort(alpha)],
    ];
    for (const [label, list] of groups) {
      if (!list.length) continue;
      if (label) {
        const g = document.createElement('div');
        g.className = 'tree-group';
        g.textContent = label;
        treeEl.appendChild(g);
      }
      for (const buf of list) {
        const key = buf.key;
        const row = document.createElement('div');
        row.className = 'tree-buf'
          + (active && active.netId === netId && active.key === key ? ' active' : '')
          + (buf.unread ? ' unread' : '') + (buf.highlight ? ' highlight' : '');
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = buf.name;
        row.appendChild(name);
        if (buf.type !== 'status') {
          const x = document.createElement('button');
          x.className = 'close'; x.textContent = '×'; x.title = 'Close';
          x.onclick = (e) => { e.stopPropagation(); closeBuffer(netId, key); };
          row.appendChild(x);
        }
        row.onclick = () => switchTo(netId, key);
        treeEl.appendChild(row);
      }
    }
  }
}

function closeBuffer(netId, key) {
  const net = nets.get(netId);
  const buf = net.buffers.get(key);
  if (buf.type === 'channel') jirc.closeBuffer(netId, buf.name);
  
  if (net.buffers.has(key)) net.buffers.get(key).windowEl.remove();
  net.buffers.delete(key);

  net.order = net.order.filter((k) => k !== key);
  if (active && active.netId === netId && active.key === key) {
    switchTo(netId, net.order[0]);
  } else renderTree();
}


function renderMessages() {
  const buf = activeBuf();
  if (!buf) return;
  buf.contentEl.scrollTop = buf.contentEl.scrollHeight;
  buf.lastRead = buf.lines.length;
}


function lineEl(line) {
  const div = document.createElement('div');
  const sysKinds = ['join', 'part', 'quit', 'nick', 'kick', 'mode', 'topic', 'info'];
  div.className = 'line ' + (sysKinds.includes(line.kind) ? 'sys ' : '') + line.kind
    + (line.self ? ' self' : '') + (line.hl ? ' highlight' : '');

  const ts = document.createElement('span');
  ts.className = 'ts';
  const d = new Date(line.ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  let format = window.globalTsFormat || '[HH:mm]';
  ts.textContent = format.replace('HH', hh).replace('mm', mm).replace('ss', ss);
  div.appendChild(ts);

  const nick = document.createElement('span');
  nick.className = 'nick';
  if (line.kind === 'msg' && line.nick) {
    let pfx = '';
    if (window.globalShowPrefixes !== false && line.netId && line.target) {
      const b = getBuf(line.netId, line.target, false);
      if (b && b.users) {
        const u = b.users.find(x => x.nick.toLowerCase() === line.nick.toLowerCase());
        if (u && u.pfx) pfx = u.pfx;
      }
    }
    nick.textContent = `<${pfx}${line.nick}>`;
    if (!line.self) nick.classList.add('nc' + (hashNick(line.nick) % 12));
  } else if (line.kind === 'action' && line.nick) {
    nick.textContent = `* ${line.nick}`;
  } else if (line.kind === 'notice' && line.nick) {
    nick.textContent = `-${line.nick}-`;
  } else {
    nick.textContent = line.kind === 'echo' ? '·' : '—';
  }
  div.appendChild(nick);

  const body = document.createElement('span');
  body.className = 'body';
  body.appendChild(renderIrcText(line.text));
  div.appendChild(body);

  if (['msg', 'action', 'notice'].includes(line.kind)) attachLinkPreviews(div, line.text);
  return div;
}

// ---------- link previews (Discord-style embeds) ----------

const linkPreviewCache = new Map(); // url -> Promise<meta|null>
function getLinkPreview(url) {
  if (!linkPreviewCache.has(url)) linkPreviewCache.set(url, jirc.linkPreview(url).catch(() => null));
  return linkPreviewCache.get(url);
}

function attachLinkPreviews(lineDiv, text) {
  if (!window.globalLinkPreviews) return;
  const urls = [...new Set(String(text).match(/https?:\/\/[^\s<>"]+/g) || [])].slice(0, 3);
  for (const url of urls) {
    getLinkPreview(url).then((meta) => {
      if (!meta || (!meta.title && !meta.description) || !lineDiv.isConnected) return;
      if (lineDiv.querySelector(`.embed[data-url="${CSS.escape(url)}"]`)) return; // no dupes
      const card = renderEmbed(meta, url);
      lineDiv.appendChild(card);
      // keep the view pinned to the bottom if it already was
      const c = lineDiv.closest('.mdi-content');
      if (c && c.scrollTop + c.clientHeight >= c.scrollHeight - card.offsetHeight - 12) c.scrollTop = c.scrollHeight;
    });
  }
}

function renderEmbed(meta, url) {
  const card = document.createElement('div');
  card.className = 'embed';
  card.dataset.url = url;
  if (meta.siteName) {
    const site = document.createElement('div');
    site.className = 'embed-site';
    site.textContent = meta.siteName;
    card.appendChild(site);
  }
  if (meta.title) {
    const t = document.createElement('a');
    t.className = 'embed-title';
    t.href = meta.url || url; t.target = '_blank'; t.rel = 'noopener';
    t.textContent = meta.title;
    card.appendChild(t);
  }
  if (meta.description) {
    const d = document.createElement('div');
    d.className = 'embed-desc';
    d.textContent = meta.description;
    card.appendChild(d);
  }
  return card;
}

function hashNick(n) {
  let h = 0;
  for (const c of n.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

// mIRC control codes -> DOM (no innerHTML with raw text anywhere)
function renderIrcText(text) {
  const frag = document.createDocumentFragment();
  let bold = false, italic = false, underline = false, strike = false, mono = false;
  let fg = null, bg = null, fgHex = null, bgHex = null;
  let buf = '';

  const flush = () => {
    if (!buf) return;
    const cls = [];
    const style = {};
    if (window.globalShowColors !== false) {
      if (bold) cls.push('mb');
      if (italic) cls.push('mi');
      if (underline) cls.push('mu');
      if (strike) cls.push('ms');
      if (mono) cls.push('mm');
      if (fg !== null) cls.push('fg' + fg);
      if (bg !== null) cls.push('bg' + bg);
      if (fgHex) style.color = fgHex;
      if (bgHex) style.background = bgHex;
    }
    appendLinked(frag, buf, cls.join(' '), style);
    buf = '';
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    switch (c) {
      case '\x02': flush(); bold = !bold; break;
      case '\x1D': flush(); italic = !italic; break;
      case '\x1F': flush(); underline = !underline; break;
      case '\x1E': flush(); strike = !strike; break;
      case '\x11': flush(); mono = !mono; break;
      case '\x0F': flush(); bold = italic = underline = strike = mono = false; fg = bg = fgHex = bgHex = null; break;
      case '\x16': flush(); [fg, bg] = [bg, fg]; [fgHex, bgHex] = [bgHex, fgHex]; break;
      case '\x03': {
        flush();
        const m = text.slice(i + 1).match(/^(\d{1,2})(,(\d{1,2}))?/);
        if (m) {
          fg = parseInt(m[1], 10) % 16; fgHex = null;
          if (m[3] !== undefined) { bg = parseInt(m[3], 10) % 16; bgHex = null; }
          i += m[0].length;
        } else { fg = bg = fgHex = bgHex = null; }
        break;
      }
      case '\x04': { // \x04RRGGBB[,RRGGBB] hex colour
        flush();
        const m = text.slice(i + 1).match(/^([0-9A-Fa-f]{6})(,([0-9A-Fa-f]{6}))?/);
        if (m) {
          fgHex = '#' + m[1]; fg = null;
          if (m[3]) { bgHex = '#' + m[3]; bg = null; }
          i += m[0].length;
        } else { fg = bg = fgHex = bgHex = null; }
        break;
      }
      default: buf += c;
    }
  }
  flush();
  return frag;
}

function appendLinked(parent, str, cls, style) {
  const urlRe = /(https?:\/\/[^\s<>"]+)/g;
  let last = 0, m;
  while ((m = urlRe.exec(str)) !== null) {
    if (m.index > last) parent.appendChild(span(str.slice(last, m.index), cls, style));
    const a = document.createElement('a');
    a.href = m[1]; a.textContent = m[1]; a.target = '_blank'; a.rel = 'noopener';
    if (cls) a.className = cls;
    applyStyle(a, style);
    parent.appendChild(a);
    last = m.index + m[1].length;
  }
  if (last < str.length) parent.appendChild(span(str.slice(last), cls, style));
}

function applyStyle(el, style) {
  if (!style) return;
  if (style.color) el.style.color = style.color;
  if (style.background) el.style.background = style.background;
}

function span(t, cls, style) {
  const s = document.createElement('span');
  if (cls) s.className = cls;
  applyStyle(s, style);
  s.textContent = t;
  return s;
}

const typingUsers = new Map(); // netId|target|nick -> timeout

jirc.on('typing', (data) => {
  const { netId, target, nick, status } = data;
  const key = `${netId}|${target}|${nick}`;
  if (status === 'active') {
    if (typingUsers.has(key)) clearTimeout(typingUsers.get(key));
    typingUsers.set(key, setTimeout(() => {
      typingUsers.delete(key);
      if (active && active.netId === netId && active.key === target.toLowerCase()) renderNicklist();
    }, 6000));
  } else {
    if (typingUsers.has(key)) clearTimeout(typingUsers.get(key));
    typingUsers.delete(key);
  }
  if (active && active.netId === netId && active.key === target.toLowerCase()) renderNicklist();
});

function renderNicklist(optBuf) {
  const buf = optBuf || activeBuf();
  if (!buf || buf.type !== 'channel' || !buf.nicklistEl) return;
  const el = buf.nicklistEl;
  el.textContent = '';
  
  const head = document.createElement('div');
  head.className = 'nl-head';
  head.textContent = `${buf.users.length} users`;
  el.appendChild(head);
  
  // Find netId from active or search nets map
  let netId = active ? active.netId : null;
  if (!netId) {
    for (const [nid, n] of nets) {
      if (n.buffers.has(buf.key)) { netId = nid; break; }
    }
  }

  for (const u of buf.users) {
    const d = document.createElement('div');
    d.className = 'nl-user' + (u.away ? ' away' : '');
    const p = document.createElement('span');
    p.className = 'pfx'; p.textContent = u.pfx || '';
    d.appendChild(p);
    d.appendChild(document.createTextNode(u.nick));
    if (typingUsers.has(`${netId}|${buf.name}|${u.nick}`)) {
      const kbd = document.createElement('span');
      kbd.textContent = ' ⌨️';
      d.appendChild(kbd);
    }
    d.title = u.nick;
    d.ondblclick = () => openQuery(netId, u.nick);
    d.oncontextmenu = (e) => { e.preventDefault(); nickMenu(e, u.nick, netId, buf.name); };
    el.appendChild(d);
  }
}

// ---------- context menus (themed HTML, with submenus) ----------

// items: array of null (separator) | {label, onClick} | {label, submenu:[...]}
function showMenu(items, x, y) {
  closeMenu();
  const menu = buildMenuLevel(items);
  menu.id = 'ctx-menu';
  document.body.appendChild(menu);
  const { innerWidth: w, innerHeight: h } = window;
  const r = menu.getBoundingClientRect();
  const left = Math.min(x, w - r.width - 4);
  menu.style.left = left + 'px';
  menu.style.top = Math.min(y, h - r.height - 4) + 'px';
  // if we're on the right side, open submenus to the left so they don't run off-screen
  if (left > w / 2) menu.classList.add('open-left');
  return menu;
}

function buildMenuLevel(items) {
  const menu = document.createElement('div');
  menu.className = 'ctx-level';
  for (const it of items) {
    if (!it) { menu.appendChild(Object.assign(document.createElement('div'), { className: 'ctx-sep' })); continue; }
    const row = document.createElement('div');
    row.className = 'ctx-item';
    if (it.submenu && it.submenu.length) {
      row.classList.add('has-sub');
      row.appendChild(Object.assign(document.createElement('span'), { textContent: it.label }));
      row.appendChild(Object.assign(document.createElement('span'), { className: 'ctx-arrow', textContent: '›' }));
      const sub = buildMenuLevel(it.submenu);
      sub.classList.add('ctx-sub');
      row.appendChild(sub);
    } else {
      row.textContent = it.label;
      row.onclick = (ev) => { ev.stopPropagation(); closeMenu(); if (it.onClick) it.onClick(); };
    }
    menu.appendChild(row);
  }
  return menu;
}

// convert a script menu tree ({label, command}|{label, submenu}|null) to showMenu items
function scriptMenuItems(items, netId, target, chan) {
  return (items || []).map((it) => {
    if (!it) return null;
    if (it.submenu) return { label: it.label, submenu: scriptMenuItems(it.submenu, netId, target, chan) };
    return { label: it.label, onClick: () => jirc.runMenuCommand(netId, it.command, target, chan) };
  });
}

async function nickMenu(e, nick, netId, chan) {
  closeMenu();
  const items = [
    { label: 'Query', onClick: () => openQuery(netId, nick) },
    { label: 'Whois', onClick: () => jirc.whoisDialog(active ? active.netId : netId, nick) },
    null,
    { label: 'Op', onClick: () => cmd(`/mode ${chan} +o ${nick}`) },
    { label: 'Deop', onClick: () => cmd(`/mode ${chan} -o ${nick}`) },
    { label: 'Voice', onClick: () => cmd(`/mode ${chan} +v ${nick}`) },
    { label: 'Devoice', onClick: () => cmd(`/mode ${chan} -v ${nick}`) },
    null,
    { label: 'Kick', onClick: () => cmd(`/kick ${chan} ${nick}`) },
    { label: 'Ban', onClick: () => cmd(`/mode ${chan} +b ${nick}!*@*`) },
    { label: 'Kick + Ban', onClick: () => { cmd(`/mode ${chan} +b ${nick}!*@*`); cmd(`/kick ${chan} ${nick}`); } },
    null,
    { label: 'Send File…', onClick: () => jirc.dccSend(netId, nick) },
    { label: 'Slap', onClick: () => cmd(`/me slaps ${nick} around a bit with a large trout`) },
  ];
  // append any script-defined `menu nicklist` items
  try {
    const scripted = await jirc.contextMenu(netId, 'nicklist', nick, chan);
    if (scripted && scripted.length) items.push(null, ...scriptMenuItems(scripted, netId, nick, chan));
  } catch (_) { /* ignore */ }
  showMenu(items, e.clientX, e.clientY);
}

function closeMenu() {
  const m = document.getElementById('ctx-menu');
  if (m) m.remove();
}
document.addEventListener('click', closeMenu);
document.addEventListener('contextmenu', (e) => { if (!e.target.closest('.nl-user') && !e.target.closest('.mdi-window')) closeMenu(); });

function cmd(text) {
  const buf = activeBuf();
  if (!buf || !active) return;
  jirc.input(active.netId, buf.type === 'status' ? '*status*' : buf.name, text);
}

// ---------- toolbar ----------

$('btn-disconnect').onclick = () => { if (active) jirc.disconnect(active.netId); };

$('btn-whois').onclick = () => {
  const buf = activeBuf();
  if (buf && buf.type === 'query' && active) jirc.whoisDialog(active.netId, buf.name); // button = dialog
  else { inputEl.value = '/whois '; inputEl.focus(); }
};
$('btn-cc').onclick = openChanCentral;

// ---------- script menubar (menu menubar → toolbar dropdown) ----------

$('btn-menus').onclick = async () => {
  const btn = $('btn-menus');
  const r = btn.getBoundingClientRect();      // capture before await (currentTarget is null after)
  const nid = active ? active.netId : null;
  const chan = activeBuf() && activeBuf().type === 'channel' ? activeBuf().name : '';
  const scripted = await jirc.contextMenu(nid, 'menubar', '', chan);
  if (!scripted || !scripted.length) return;
  showMenu(scriptMenuItems(scripted, nid, '', chan), r.left, r.bottom + 2);
};

async function refreshMenubarButton() {
  const names = await jirc.menubarList();
  const btn = $('btn-menus');
  btn.classList.toggle('hidden', !names || names.length === 0);
  if (names && names.length) btn.title = 'Script menus: ' + names.join(', ');
}
refreshMenubarButton();

// ---------- DCC transfers ----------

const dccTransfers = new Map(); // id -> view

$('btn-dcc').onclick = async () => {
  const list = await jirc.dccList();
  dccTransfers.clear();
  for (const t of list) dccTransfers.set(t.id, t);
  renderDcc();
  $('dcc-modal').classList.remove('hidden');
};
$('dcc-clear-done').onclick = async () => {
  await jirc.dccClear();
  const list = await jirc.dccList();
  dccTransfers.clear();
  for (const t of list) dccTransfers.set(t.id, t);
  renderDcc();
};

jirc.on('dcc-update', (t) => {
  dccTransfers.set(t.id, t);
  updateDccBadge();
  if (!$('dcc-modal').classList.contains('hidden')) renderDcc();
});

function updateDccBadge() {
  const active = [...dccTransfers.values()].filter((t) => t.status === 'pending' || t.status === 'active').length;
  const badge = $('dcc-badge');
  badge.textContent = active;
  badge.classList.toggle('hidden', active === 0);
}

function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

function renderDcc() {
  const box = $('dcc-list');
  box.textContent = '';
  const list = [...dccTransfers.values()].sort((a, b) => b.id - a.id);
  if (!list.length) {
    box.appendChild(Object.assign(document.createElement('div'), { className: 'dcc-empty', textContent: 'No transfers yet.' }));
    return;
  }
  for (const t of list) {
    const item = document.createElement('div');
    item.className = 'dcc-item';
    const row1 = document.createElement('div');
    row1.className = 'dcc-row1';
    const dir = document.createElement('span'); dir.className = 'dcc-dir'; dir.textContent = t.dir === 'recv' ? '▼ from' : '▲ to';
    const who = document.createElement('span'); who.textContent = t.nick;
    const fname = document.createElement('span'); fname.className = 'dcc-fname'; fname.textContent = t.filename; fname.title = t.filename;
    const state = document.createElement('span'); state.className = 'dcc-state ' + t.status; state.textContent = t.status;
    row1.append(dir, who, fname, state);
    item.appendChild(row1);

    const pct = t.size ? Math.min(100, Math.floor(t.transferred / t.size * 100)) : 0;
    const bar = document.createElement('div'); bar.className = 'dcc-bar';
    const fill = document.createElement('div'); fill.style.width = pct + '%'; bar.appendChild(fill);
    item.appendChild(bar);

    const meta = document.createElement('div');
    meta.className = 'dcc-state';
    meta.style.marginTop = '4px';
    meta.textContent = `${fmtBytes(t.transferred)} / ${fmtBytes(t.size)} (${pct}%)`;
    item.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'dcc-actions';
    if (t.dir === 'recv' && t.status === 'pending') {
      const accept = document.createElement('button'); accept.className = 'primary'; accept.textContent = 'Accept';
      accept.onclick = () => jirc.dccAccept(t.id);
      actions.appendChild(accept);
    }
    if (t.status === 'pending' || t.status === 'active') {
      const cancel = document.createElement('button'); cancel.className = 'ghost'; cancel.textContent = 'Cancel';
      cancel.onclick = () => jirc.dccCancel(t.id);
      actions.appendChild(cancel);
    }
    if (actions.children.length) item.appendChild(actions);
    box.appendChild(item);
  }
}

$('btn-vars').onclick = async () => {
  const modal = $('scripts-modal');
  if (modal.classList.contains('hidden')) {
    resetScriptsBox();
    modal.classList.remove('hidden');
    await refreshScriptList();
  }
  await setScriptsTab('vars');
};

// ---------- settings dialog ----------

async function openSettings(defaultTab = 'set-tab-display') {
  const s = await jirc.settingsGet();
  const up = s.uploader || 'chibisafe';
  document.querySelector(`input[name="uploader"][value="${up}"]`).checked = true;
  $('set-chibi-url').value = s.chibiUrl || '';
  $('set-chibi-key').value = s.chibiKey || '';
  $('set-zip-url').value = s.zipUrl || '';
  $('set-zip-token').value = s.zipToken || '';
  $('set-theme').value = s.theme || 'dark';
  $('set-ts').checked = s.showTs !== false;
  $('set-ts-format').value = s.tsFormat || '[HH:mm]';
  $('set-quit-msg').value = s.quitMsg || 'jIRC - The modern IRC client';
  $('set-whois-target').value = s.whoisTarget || 'active';
  $('set-highlights').value = s.highlights || '';
  $('set-randomize-upload').checked = s.randomizeUploads !== false;
  
  // New options default values
  $('set-font').value = s.font || '';
  $('set-font-size').value = s.fontSize || '';
  $('set-colors').checked = s.showColors !== false;
  $('set-link-previews').checked = s.linkPreviews === true;
  $('set-smart-filter').checked = s.smartFilter === true;
  $('set-prefixes').checked = s.showPrefixes !== false;
  $('set-spellcheck').checked = s.spellcheck === true;
  $('set-format-btn').checked = s.showFormatBtn === true;
  $('set-autorejoin').checked = s.autoRejoin === true;
  $('set-autoaway').value = s.autoAway || '';
  $('set-desktop-notif').checked = s.desktopNotif !== false;
  $('set-beep').checked = s.beep === true;
  
  ignoreRules = await jirc.ignoresGet();
  renderIgnoreRules();

  toggleUploaderFields(up);
  
  document.querySelectorAll('#settings-tabs li').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.settings-pane').forEach(el => el.classList.add('hidden'));
  document.querySelector(`#settings-tabs li[data-tab="${defaultTab}"]`).classList.add('active');
  $(defaultTab).classList.remove('hidden');

  $('settings-modal').classList.remove('hidden');
}

$('btn-settings').onclick = () => openSettings('set-tab-display');

document.querySelectorAll('#settings-tabs li').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('#settings-tabs li').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.settings-pane').forEach(el => el.classList.add('hidden'));
    tab.classList.add('active');
    $(tab.dataset.tab).classList.remove('hidden');
  };
});

document.querySelectorAll('input[name="uploader"]').forEach((el) => {
  el.onchange = () => toggleUploaderFields(el.value);
});

function toggleUploaderFields(val) {
  $('set-chibisafe').classList.toggle('hidden', val !== 'chibisafe');
  $('set-zipline').classList.toggle('hidden', val !== 'zipline');
}

$('set-save').onclick = async () => {
  const theme = $('set-theme').value;
  const showTs = $('set-ts').checked;
  const tsFormat = $('set-ts-format').value.trim();
  const quitMsg = $('set-quit-msg').value.trim();
  const whoisTarget = $('set-whois-target').value;
  const highlights = $('set-highlights').value.trim();
  const randomizeUploads = $('set-randomize-upload').checked;

  const font = $('set-font').value.trim();
  const fontSize = $('set-font-size').value.trim();
  const showColors = $('set-colors').checked;
  const linkPreviews = $('set-link-previews').checked;
  const smartFilter = $('set-smart-filter').checked;
  const showPrefixes = $('set-prefixes').checked;
  const spellcheck = $('set-spellcheck').checked;
  const showFormatBtn = $('set-format-btn').checked;
  const autoRejoin = $('set-autorejoin').checked;
  const autoAway = parseInt($('set-autoaway').value.trim(), 10) || 0;
  const desktopNotif = $('set-desktop-notif').checked;
  const beep = $('set-beep').checked;

  await jirc.settingsSet({
    theme, showTs, tsFormat, quitMsg, whoisTarget, highlights, randomizeUploads,
    font, fontSize, showColors, linkPreviews, smartFilter, showPrefixes,
    spellcheck, showFormatBtn, autoRejoin, autoAway, desktopNotif, beep,
    uploader: document.querySelector('input[name="uploader"]:checked').value,
    chibiUrl: $('set-chibi-url').value.trim(),
    chibiKey: $('set-chibi-key').value.trim(),
    zipUrl: $('set-zip-url').value.trim(),
    zipToken: $('set-zip-token').value.trim(),
  });
  // ignore rules are saved immediately by their add/remove buttons

  applySettings({
    theme, showTs, tsFormat, quitMsg, highlights,
    font, fontSize, showColors, linkPreviews, smartFilter, showPrefixes, spellcheck,
    desktopNotif, beep
  });
  $('settings-modal').classList.add('hidden');
};

// live preview: applying the theme the instant it's picked, not only on Save
let lastSavedTheme = 'dark';
$('set-theme').addEventListener('change', () => {
  document.documentElement.setAttribute('data-theme', $('set-theme').value || 'dark');
});
// revert an unsaved theme preview when the settings dialog is dismissed
function revertThemePreview() {
  document.documentElement.setAttribute('data-theme', lastSavedTheme);
  if ($('set-theme')) $('set-theme').value = lastSavedTheme;
}

// ---------- ignore rules editor ----------

let ignoreRules = [];
const IG_TYPE_LABELS = { text: 'msgs', notice: 'notices', action: 'actions', ctcp: 'ctcps',
  join: 'joins', part: 'parts', quit: 'quits', nick: 'nicks', kick: 'kicks', mode: 'modes', topic: 'topics' };

function renderIgnoreRules() {
  const ul = $('ignore-rules');
  if (!ul) return;
  ul.textContent = '';
  if (!ignoreRules.length) {
    ul.appendChild(Object.assign(document.createElement('li'), { className: 'ig-empty', textContent: 'No ignore rules.' }));
    return;
  }
  ignoreRules.forEach((r, i) => {
    const rule = typeof r === 'string' ? { mask: r } : r;
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.className = 'ig-info';
    const types = (rule.types && rule.types.length) ? rule.types.map((t) => IG_TYPE_LABELS[t] || t).join(', ') : 'everything';
    const chans = (rule.channels && rule.channels.length) ? ` in ${rule.channels.join(' ')}` : '';
    info.innerHTML = '';
    const mask = document.createElement('b'); mask.textContent = rule.mask || '*';
    info.append(mask, document.createTextNode(` — ${types}${chans}`));
    const del = document.createElement('button');
    del.className = 'ig-del'; del.textContent = '🗑'; del.title = 'Remove';
    del.onclick = async () => { ignoreRules.splice(i, 1); await jirc.ignoresSet(ignoreRules); renderIgnoreRules(); };
    li.append(info, del);
    ul.appendChild(li);
  });
}

if ($('ig-add')) $('ig-add').onclick = async () => {
  const mask = $('ig-mask').value.trim() || '*';
  const channels = $('ig-chans').value.trim().split(/\s+/).filter(Boolean);
  const types = [...document.querySelectorAll('.ig-type:checked')].map((c) => c.value);
  const rule = { mask };
  if (types.length) rule.types = types;
  if (channels.length) rule.channels = channels;
  ignoreRules.push(rule);
  await jirc.ignoresSet(ignoreRules);
  $('ig-mask').value = ''; $('ig-chans').value = '';
  document.querySelectorAll('.ig-type:checked').forEach((c) => { c.checked = false; });
  renderIgnoreRules();
};

function applySettings(s) {
  lastSavedTheme = s.theme || 'dark';
  document.documentElement.setAttribute('data-theme', s.theme || 'dark');
  document.body.classList.toggle('hide-ts', s.showTs === false);
  window.globalTsFormat = s.tsFormat || '[HH:mm]';
  window.globalHighlights = (s.highlights || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  window.globalQuitMsg = s.quitMsg || 'jIRC - The modern IRC client';

  if (s.font) document.documentElement.style.setProperty('--chat-font', s.font);
  else document.documentElement.style.removeProperty('--chat-font');
  
  if (s.fontSize) document.documentElement.style.setProperty('--chat-font-size', s.fontSize + 'px');
  else document.documentElement.style.removeProperty('--chat-font-size');
  
  const inputEl = document.getElementById('input');
  if (inputEl) inputEl.spellcheck = s.spellcheck === true;
  
  const fmtBtn = document.getElementById('btn-format');
  if (fmtBtn) fmtBtn.style.display = s.showFormatBtn ? '' : 'none';
  
  window.globalShowColors = s.showColors !== false;
  window.globalLinkPreviews = s.linkPreviews === true;
  window.globalSmartFilter = s.smartFilter === true;
  window.globalShowPrefixes = s.showPrefixes !== false;
  window.globalDesktopNotif = s.desktopNotif !== false;
  window.globalBeep = s.beep === true;
  
  window.globalAutoAway = parseInt(s.autoAway, 10) || 0;
  resetActivity();
}

let awayTimer = null;
let isAway = false;
function resetActivity() {
  if (awayTimer) clearTimeout(awayTimer);
  if (isAway) {
    isAway = false;
    jirc.setAway('');
  }
  if (window.globalAutoAway > 0) {
    awayTimer = setTimeout(() => {
      isAway = true;
      jirc.setAway('Auto-away');
    }, window.globalAutoAway * 60 * 1000);
  }
}
window.addEventListener('mousemove', resetActivity);
window.addEventListener('keydown', resetActivity);
window.addEventListener('mousedown', resetActivity);

// apply on boot
jirc.settingsGet().then(applySettings);

// ---------- whois dialog ----------

let whoisWho = null;

function fmtDuration(s) {
  s = Math.max(0, Math.floor(s));
  const parts = [];
  if (s >= 86400) { parts.push(`${Math.floor(s / 86400)}d`); s %= 86400; }
  if (s >= 3600) { parts.push(`${Math.floor(s / 3600)}h`); s %= 3600; }
  if (s >= 60) { parts.push(`${Math.floor(s / 60)}m`); s %= 60; }
  parts.push(`${s}s`);
  return parts.join(' ');
}

jirc.on('whois', (w) => {
  $('w-title').textContent = `Whois — ${w.nick}`;
  const dl = $('whois-body');
  dl.textContent = '';
  const row = (k, v) => {
    if (v === undefined || v === null || v === '') return;
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  };
  row('Address', w.user && w.host ? `${w.user}@${w.host}` : '');
  row('Real name', w.realname);
  row('Account', w.account);
  row('Channels', (w.channels || []).join(' '));
  row('Server', w.server ? `${w.server}${w.serverInfo ? ` — ${w.serverInfo}` : ''}` : '');
  row('Away', w.away);
  if (w.oper) row('Status', 'IRC operator');
  if (w.secure) row('Connection', 'using TLS');
  if (w.idle !== undefined) {
    row('Idle', fmtDuration(w.idle)
      + (w.signon ? ` · signed on ${new Date(w.signon * 1000).toLocaleString()}` : ''));
  }
  whoisWho = { netId: w.netId, nick: w.nick };
  $('whois-modal').classList.remove('hidden');
});

$('w-query').onclick = () => {
  if (!whoisWho) return;
  $('whois-modal').classList.add('hidden');
  openQuery(whoisWho.netId, whoisWho.nick);
};

// ---------- channel central ----------

let cc = null; // {netId, chan, modes:Set, key, limit}
const CC_MODES = 'imntsp';

function openChanCentral(inNet, inChan) {
  let nid = inNet, chan = inChan;
  if (!nid || !chan) {
    const buf = activeBuf();
    if (!buf || buf.type !== 'channel') return;
    nid = active.netId; chan = buf.name;
  }
  cc = { netId: nid, chan: chan, modes: new Set(), key: '', limit: '' };
  $('cc-title').textContent = `Channel Central — ${chan}`;
  const b = getBuf(nid, chan, false);
  $('cc-topic').value = b ? (b.topic || '') : '';
  for (const m of CC_MODES) $(`cc-mode-${m}`).checked = false;
  $('cc-key').value = ''; $('cc-limit').value = '';
  $('cc-bans').textContent = ''; $('cc-quiets').textContent = '';
  $('cc-modal').classList.remove('hidden');
  jirc.chanCentral(cc.netId, cc.chan);
}

function ccRefresh(delay = 0) {
  if (!cc) return;
  setTimeout(() => cc && jirc.chanCentral(cc.netId, cc.chan), delay);
}

$('cc-refresh').onclick = () => ccRefresh();

jirc.on('chan-info', (e) => {
  if (!cc || e.netId !== cc.netId || bufKey(e.channel) !== bufKey(cc.chan)) return;
  if (e.type === 'modes') {
    cc.modes = new Set(); cc.key = ''; cc.limit = '';
    let ai = 0;
    for (const ch of (e.modes || '').replace(/^\+/, '')) {
      if (ch === 'k') cc.key = e.args[ai++] || '';
      else if (ch === 'l') cc.limit = e.args[ai++] || '';
      else cc.modes.add(ch);
    }
    for (const m of CC_MODES) $(`cc-mode-${m}`).checked = cc.modes.has(m);
    $('cc-key').value = cc.key;
    $('cc-limit').value = cc.limit;
  } else if (e.type === 'bans') {
    fillMaskList($('cc-bans'), e.bans, '-b');
  } else if (e.type === 'quiets') {
    fillMaskList($('cc-quiets'), e.quiets, '-q');
  }
});

function fillMaskList(ul, arr, removeMode) {
  ul.textContent = '';
  for (const b of arr) {
    const li = document.createElement('li');
    const mask = document.createElement('span');
    mask.className = 'mask'; mask.textContent = b.mask; mask.title = b.mask;
    const by = document.createElement('span');
    by.className = 'by';
    by.textContent = b.by ? `by ${b.by.split('!')[0]}` : '';
    const x = document.createElement('button');
    x.textContent = '×'; x.title = `Remove ${b.mask}`;
    x.onclick = () => { cmd(`/mode ${cc.chan} ${removeMode} ${b.mask}`); ccRefresh(700); };
    li.append(mask, by, x);
    ul.appendChild(li);
  }
}

$('cc-topic-set').onclick = () => { if (cc) cmd(`/topic ${cc.chan} ${$('cc-topic').value}`); };

$('cc-ban-add').onclick = () => {
  const mask = $('cc-ban-mask').value.trim();
  if (!cc || !mask) return;
  cmd(`/mode ${cc.chan} +b ${mask}`);
  $('cc-ban-mask').value = '';
  ccRefresh(700);
};

$('cc-quiet-add').onclick = () => {
  const mask = $('cc-quiet-mask').value.trim();
  if (!cc || !mask) return;
  cmd(`/mode ${cc.chan} +q ${mask}`);
  $('cc-quiet-mask').value = '';
  ccRefresh(700);
};

$('cc-apply').onclick = () => {
  if (!cc) return;
  let plus = '', minus = '';
  const plusArgs = [], minusArgs = [];
  for (const m of CC_MODES) {
    const want = $(`cc-mode-${m}`).checked;
    if (want && !cc.modes.has(m)) plus += m;
    if (!want && cc.modes.has(m)) minus += m;
  }
  const key = $('cc-key').value.trim();
  if (key && key !== cc.key) { plus += 'k'; plusArgs.push(key); }
  else if (!key && cc.key) { minus += 'k'; minusArgs.push(cc.key); }
  const lim = $('cc-limit').value.trim();
  if (lim && lim !== cc.limit) { plus += 'l'; plusArgs.push(lim); }
  else if (!lim && cc.limit) minus += 'l';
  let modeStr = '';
  if (plus) modeStr += '+' + plus;
  if (minus) modeStr += '-' + minus;
  const args = [...plusArgs, ...minusArgs];
  if (modeStr) cmd(`/mode ${cc.chan} ${modeStr}${args.length ? ' ' + args.join(' ') : ''}`);
  ccRefresh(700);
};

// ---------- variables tab (Remotes) ----------

let scriptsTab = 'scripts';

$('tab-scripts').onclick = () => setScriptsTab('scripts');
$('tab-vars').onclick = () => setScriptsTab('vars');

async function setScriptsTab(t) {
  scriptsTab = t;
  $('tab-scripts').classList.toggle('sel', t === 'scripts');
  $('tab-vars').classList.toggle('sel', t === 'vars');
  $('scripts-body').classList.toggle('hidden', t !== 'scripts');
  $('vars-body').classList.toggle('hidden', t !== 'vars');
  $('s-save').textContent = t === 'vars' ? 'Save Variables' : 'Save & Reload';
  if (t === 'vars') $('vars-editor').value = await jirc.varsList();
}

function openQuery(netId, nick) {
  getBuf(netId, nick);
  switchTo(netId, bufKey(nick));
}

// ---------- IPC events ----------

jirc.on('net-add', ({ netId, name, nick }) => {
  nets.set(netId, { name, network: name, nick, buffers: new Map(), order: [] });
  getBuf(netId, '*status*');
  switchTo(netId, bufKey('*status*'));
});

jirc.on('net-update', (u) => {
  const net = nets.get(u.netId);
  if (!net) return;
  if (u.nick) net.nick = u.nick;
  if (u.network) net.network = u.network;
  if ('connected' in u) net.connected = u.connected;
  if (active && active.netId === u.netId) mynickEl.textContent = net.nick;
  renderTree();
});

jirc.on('buffer-line', (line) => {
  const net = nets.get(line.netId);
  if (!net) return;
  const buf = getBuf(line.netId, line.target);
  const meNick = (net.nick || '').toLowerCase();
  const textLower = line.text.toLowerCase();
  if (!buf.recentSpeakers) buf.recentSpeakers = new Map();
  if (['msg', 'action'].includes(line.kind) && line.nick) {
    buf.recentSpeakers.set(line.nick.toLowerCase(), Date.now());
  }

  if (window.globalSmartFilter && ['join', 'part', 'quit'].includes(line.kind) && line.nick) {
    const lastSpoke = buf.recentSpeakers.get(line.nick.toLowerCase()) || 0;
    if (Date.now() - lastSpoke > 15 * 60 * 1000) return; // Drop line if they haven't spoken in 15 mins
  }

  const isCustomHl = window.globalHighlights && window.globalHighlights.some(h => textLower.includes(h));
  line.hl = !line.self && line.kind === 'msg' && (
    (meNick && textLower.includes(meNick)) || isCustomHl
  );
  buf.lines.push(line);
  if (buf.lines.length > 2000) {
    const cut = buf.lines.length - 2000;
    buf.lines.splice(0, cut);
    if (buf.lastRead !== undefined) buf.lastRead = Math.max(0, buf.lastRead - cut);
  }

  const isActive = active && active.netId === line.netId && active.key === buf.key;
  const stick = buf.contentEl.scrollTop + buf.contentEl.clientHeight >= buf.contentEl.scrollHeight - 8;
  buf.contentEl.appendChild(lineEl(line));
  if (stick) buf.contentEl.scrollTop = buf.contentEl.scrollHeight;

  if (isActive) {
    buf.lastRead = buf.lines.length;
  } else if (['msg', 'action', 'notice', 'echo'].includes(line.kind)) {
    buf.unread = true;
    if (line.hl) buf.highlight = true;
    renderTree();
  }

  // Alerts for highlights and PMs
  if (!line.self && line.nick && (line.hl || (buf.type === 'query' && ['msg', 'action'].includes(line.kind)))) {
    if (window.globalDesktopNotif !== false && !document.hasFocus()) {
      try {
        new Notification(buf.type === 'query' ? line.nick : `${line.nick} in ${buf.name}`, { body: line.text });
      } catch (_) { /* notifications unavailable */ }
    }
    if (window.globalBeep === true) {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.frequency.value = 600;
        gain.gain.value = 0.1;
        osc.start();
        osc.stop(audioCtx.currentTime + 0.15);
      } catch (_) {}
    }
  }
});

jirc.on('users', ({ netId, target, users }) => {
  const buf = getBuf(netId, target, false);
  if (!buf) return;
  buf.users = users;
  if (active && active.netId === netId && active.key === buf.key) renderNicklist();
});

jirc.on('topic', ({ netId, target, topic }) => {
  const buf = getBuf(netId, target, false);
  if (!buf) return;
  buf.topic = topic;
  if (active && active.netId === netId && active.key === buf.key) {
    setTopic(topic || buf.name);
  }
});

// ---------- input ----------

inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const text = inputEl.value;
    if (!text.trim() || !active) return;
    inputHistory.push(text);
    if (inputHistory.length > 100) inputHistory.shift();
    histPos = -1;
    inputEl.value = '';
    const buf = activeBuf();
    handleLocal(text) || jirc.input(active.netId, buf.type === 'status' ? '*status*' : buf.name, text);
  } else if (e.key === 'ArrowUp' && !e.altKey) {
    if (!inputHistory.length) return;
    if (histPos === -1) histPos = inputHistory.length;
    histPos = Math.max(0, histPos - 1);
    inputEl.value = inputHistory[histPos] || '';
    e.preventDefault();
  } else if (e.key === 'ArrowDown' && !e.altKey) {
    if (histPos === -1) return;
    histPos++;
    if (histPos >= inputHistory.length) { histPos = -1; inputEl.value = ''; }
    else inputEl.value = inputHistory[histPos];
    e.preventDefault();
  } else if (e.key === 'Tab') {
    e.preventDefault();
    tabComplete();
  }
});

// ---------- file upload (drag & drop) ----------

const chatEl = $('chat');
document.addEventListener('dragenter', (e) => {
  e.preventDefault();
  chatEl.classList.add('drag-hover');
});
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('dragleave', (e) => {
  e.preventDefault();
  if (!e.relatedTarget) chatEl.classList.remove('drag-hover');
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  chatEl.classList.remove('drag-hover');
  if (!active) { alert("Please connect and select a chat before uploading."); return; }
  const file = e.dataTransfer.files[0];
  if (!file) return;
  
  const orig = inputEl.value;
  inputEl.value = 'Uploading...';
  inputEl.disabled = true;
  
  try {
    const s = await jirc.settingsGet();
    const randomize = s.randomizeUploads !== false;
    const preserve = e.shiftKey ? randomize : !randomize;
    const buffer = await file.arrayBuffer();
    const url = await jirc.uploadFile({ name: file.name, data: buffer, preserveName: preserve });
    
    inputEl.disabled = false;
    if (url && !url.error) {
      inputEl.value = (orig ? orig + ' ' : '') + url;
    } else {
      inputEl.value = orig;
      alert(url.error || 'Upload failed');
    }
  } catch (err) {
    inputEl.disabled = false;
    inputEl.value = orig;
    alert(err.message);
  }
  inputEl.focus();
});

inputEl.addEventListener('paste', async (e) => {
  if (!e.clipboardData || !e.clipboardData.files.length) return;
  const file = e.clipboardData.files[0];
  
  e.preventDefault();
  if (!active) { alert("Please connect and select a chat before uploading."); return; }
  
  const orig = inputEl.value;
  inputEl.value = 'Uploading...';
  inputEl.disabled = true;
  
  try {
    const s = await jirc.settingsGet();
    const randomize = s.randomizeUploads !== false;
    const preserve = e.shiftKey ? randomize : !randomize;
    const buffer = await file.arrayBuffer();
    const url = await jirc.uploadFile({ name: file.name || 'pasted-image.png', data: buffer, preserveName: preserve });
    
    inputEl.disabled = false;
    if (url && !url.error) {
      inputEl.value = (orig ? orig + ' ' : '') + url;
    } else {
      inputEl.value = orig;
      alert(url.error || 'Upload failed');
    }
  } catch (err) {
    inputEl.disabled = false;
    inputEl.value = orig;
    alert(err.message);
  }
  inputEl.focus();
});

// a few commands the UI itself handles
function handleLocal(text) {
  const m = text.match(/^\/(query|q)\s+(\S+)/i);
  if (m) { if (active) openQuery(active.netId, m[2]); return true; }
  if (/^\/clear\b/i.test(text)) {
    const buf = activeBuf();
    if (buf) { buf.lines = []; renderMessages(); }
    return true;
  }
  if (/^\/list(?:\s|$)/i.test(text)) {
    openChannelList();
    return true;
  }
  return false;
}

function tabComplete() {
  const buf = activeBuf();
  if (!buf || buf.type !== 'channel') return;
  const val = inputEl.value;
  const at = val.lastIndexOf(' ') + 1;
  const partial = val.slice(at).toLowerCase();
  if (!partial) return;
  const match = buf.users.find((u) => u.nick.toLowerCase().startsWith(partial));
  if (match) {
    inputEl.value = val.slice(0, at) + match.nick + (at === 0 ? ': ' : ' ');
  }
}

// ---------- splitters ----------

let isResizing = null;

$('split-left').addEventListener('mousedown', () => { isResizing = 'left'; $('split-left').classList.add('active'); });


document.addEventListener('mousemove', (e) => {
  if (!isResizing) return;
  e.preventDefault();
  if (isResizing === 'left') {
    const minWidth = 100;
    const maxWidth = 500;
    const newWidth = Math.min(Math.max(e.clientX, minWidth), maxWidth);
    $('tree').style.width = newWidth + 'px';
  }
});

document.addEventListener('mouseup', () => {
  if (isResizing) {
    if (isResizing === 'left') {
      localStorage.setItem('tree-width', $('tree').style.width);
      $('split-left').classList.remove('active');
    }
    if (isResizing === 'right') {
      localStorage.setItem('nicklist-width', $('nicklist').style.width);
      $('split-right').classList.remove('active');
    }
    isResizing = null;
  }
});

const savedTree = localStorage.getItem('tree-width');
if (savedTree) $('tree').style.width = savedTree;
const savedNick = localStorage.getItem('nicklist-width');
if (savedNick) $('nicklist').style.width = savedNick;

// buffer switching: Alt+Up / Alt+Down
document.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    if (!active) return;
    const net = nets.get(netId);
    const idx = net.order.indexOf(active.key);
    const next = e.key === 'ArrowDown'
      ? net.order[(idx + 1) % net.order.length]
      : net.order[(idx - 1 + net.order.length) % net.order.length];
    switchTo(netId, next);
  }
  if (e.altKey && e.key.toLowerCase() === 'r') { e.preventDefault(); toggleScripts(); }
  if (e.key === 'Escape') {
    if (!$('settings-modal').classList.contains('hidden')) revertThemePreview();
    $('settings-modal').classList.add('hidden');
    $('scripts-modal').classList.add('hidden');
    $('whois-modal').classList.add('hidden');
    $('cc-modal').classList.add('hidden');
    $('list-modal').classList.add('hidden');
    $('dcc-modal').classList.add('hidden');
    if (!$('prompt-modal').classList.contains('hidden')) { $('prompt-cancel').onclick && $('prompt-cancel').onclick(); }
    inputEl.focus();
  }
});

// ---------- list dialog ----------

let listData = [];
let listSort = { col: 'users', desc: true };
let listNetId = null;                 // which network the panel is showing
let incomingList = null;              // channels being streamed for a fresh refresh
const listCache = new Map();          // netId -> { channels, ts } (in-memory)

function netNameFor(nid) { const n = nets.get(nid); return n ? (n.network || n.name) : String(nid); }

async function openChannelList() {
  if (!active) return;
  const nid = active.netId;
  listNetId = nid;
  $('list-modal').classList.remove('hidden');

  // 1) show a cached list instantly (memory, then disk) for a fast return
  let cached = listCache.get(nid);
  if (!cached) {
    const disk = await jirc.listCacheGet(netNameFor(nid));
    if (disk && disk.channels && disk.channels.length) { cached = disk; listCache.set(nid, disk); }
  }
  if (cached) {
    listData = cached.channels;
    renderList();
    const mins = Math.round((Date.now() - cached.ts) / 60000);
    $('list-count').textContent = `${listData.length} channels · cached ${mins > 0 ? mins + 'm ago' : 'just now'} · refreshing…`;
  } else {
    listData = [];
    $('list-tbody').innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 20px;">Requesting channel list…</td></tr>';
    $('list-count').textContent = 'Loading…';
  }

  // 2) always kick off a fresh /list in the background to update the cache
  incomingList = null;
  cmd('/list');
}
$('btn-list').onclick = openChannelList;

let renderListTimer = null;
function renderListThrottled() {
  if (renderListTimer) return;
  renderListTimer = setTimeout(() => {
    renderListTimer = null;
    if (incomingList) { listData = incomingList; renderList(); }
  }, 300);
}

jirc.on('chan-list-start', (data) => {
  if (data.netId !== listNetId) return;
  incomingList = [];   // accumulate fresh stream separately so cached view stays until data arrives
});

jirc.on('chan-list-chunk', (data) => {
  if (data.netId !== listNetId) return;
  if (!incomingList) incomingList = [];
  incomingList.push(...data.channels);
  $('list-count').textContent = `Loading… (${incomingList.length})`;
  renderListThrottled();
});

jirc.on('chan-list-end', (data) => {
  if (data.netId !== listNetId) return;
  if (renderListTimer) { clearTimeout(renderListTimer); renderListTimer = null; }
  if (incomingList) {
    listData = incomingList;
    incomingList = null;
    const entry = { channels: listData, ts: Date.now() };
    listCache.set(data.netId, entry);
    jirc.listCacheSet(netNameFor(data.netId), listData, entry.ts); // persist for next session
  }
  renderList();
});

function escapeHtml(unsafe) {
  return (unsafe || '').toString()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderIrcHtml(text) {
  const d = document.createElement('div');
  d.appendChild(renderIrcText(text));
  return d.innerHTML;
}

$('list-search').addEventListener('input', renderList);

function renderList() {
  const query = $('list-search').value.toLowerCase();
  
  const filtered = listData.map(ch => {
    let modes = '';
    let topic = ch.topic;
    const m = topic.match(/^\[\+([^\]]+)\]\s*(.*)/);
    if (m) {
      modes = '+' + m[1];
      topic = m[2];
    }
    return { name: ch.name, users: ch.users, modes, topic };
  }).filter(ch => ch.name.toLowerCase().includes(query) || ch.topic.toLowerCase().includes(query));
  
  filtered.sort((a, b) => {
    let va = a[listSort.col] || '', vb = b[listSort.col] || '';
    if (typeof va === 'string') va = va.toLowerCase();
    if (typeof vb === 'string') vb = vb.toLowerCase();
    return (va < vb ? -1 : va > vb ? 1 : 0) * (listSort.desc ? -1 : 1);
  });
  
  const tbody = $('list-tbody');
  tbody.innerHTML = '';
  for (const ch of filtered) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="padding:4px 8px; font-weight:bold;">${escapeHtml(ch.name)}</td>
      <td style="padding:4px 8px;">${ch.users}</td>
      <td style="padding:4px 8px; color:var(--dim);">${escapeHtml(ch.modes)}</td>
      <td style="padding:4px 8px;">${renderIrcHtml(ch.topic)}</td>
    `;
    tr.ondblclick = () => {
      cmd(`/join ${ch.name}`);
      $('list-modal').classList.add('hidden');
    };
    tbody.appendChild(tr);
  }
  $('list-count').textContent = `${filtered.length} channels`;
}

$('sort-channel').onclick = () => {
  listSort = { col: 'name', desc: listSort.col === 'name' ? !listSort.desc : false };
  renderList();
};
$('sort-users').onclick = () => {
  listSort = { col: 'users', desc: listSort.col === 'users' ? !listSort.desc : true };
  renderList();
};

// ---------- connect dialog ----------

let networks = [];
let selNetName = null;

$('btn-connect').onclick = openConnect;

document.querySelectorAll('[data-close]').forEach((b) => {
  b.onclick = () => {
    const back = b.closest('.modal-back');
    if (back && back.id === 'settings-modal') revertThemePreview();
    back.classList.add('hidden');
  };
});

$('c-go').onclick = doConnect;
$('c-save').onclick = saveNetwork;
$('set-tab-connect').addEventListener('keydown', (e) => { if (e.key === 'Enter') doConnect(); });

async function openConnect() {
  await openSettings('set-tab-connect');
  networks = await jirc.networksList();
  if (!networks.some((n) => n.name === selNetName)) selNetName = networks[0] ? networks[0].name : null;
  renderNetList();
  if (selNetName) fillNetForm(networks.find((n) => n.name === selNetName));
  $('c-nick').focus();
}

function renderNetList() {
  const list = $('net-list');
  list.textContent = '';
  for (const n of networks) {
    const li = document.createElement('li');
    li.textContent = n.name;
    li.classList.toggle('sel', n.name === selNetName);
    li.onclick = () => { selNetName = n.name; fillNetForm(n); renderNetList(); };
    li.ondblclick = doConnect;
    list.appendChild(li);
  }
}

function fillNetForm(n) {
  $('c-name').value = n.name || '';
  $('c-host').value = n.host || '';
  $('c-port').value = n.port || (n.tls === false ? 6667 : 6697);
  $('c-tls').checked = n.tls !== false;
  // nick fields are global-ish in mIRC: keep whatever the user typed if the entry has none
  if (n.nick || !$('c-nick').value) $('c-nick').value = n.nick || '';
  if (n.altNick || !$('c-altnick').value) $('c-altnick').value = n.altNick || '';
  $('c-user').value = n.username || '';
  $('c-real').value = n.realname || '';
  $('c-pass').value = n.password || '';
  $('c-bouncer').checked = !!n.bouncer;
  $('c-bouncer-user').value = n.bouncerUser || '';
  $('c-bouncer-pass').value = n.bouncerPass || '';
  $('c-bouncer-net').value = n.bouncerNet || '';
  $('bouncer-fields').classList.toggle('hidden', !n.bouncer);
  $('bouncer-status').textContent = '';
  $('c-sasl-user').value = n.saslUser || '';
  $('c-sasl-pass').value = n.saslPass || '';
  $('c-chans').value = (n.autojoin || []).join(', ');
}

$('c-bouncer').onchange = () => {
  $('bouncer-fields').classList.toggle('hidden', !$('c-bouncer').checked);
  if ($('c-bouncer').checked) $('c-bouncer-user').focus();
};

$('c-bouncer-fetch').onclick = async () => {
  const host = $('c-host').value.trim();
  const username = $('c-bouncer-user').value.trim();
  const password = $('c-bouncer-pass').value;
  const st = $('bouncer-status');
  if (!host || !username) { st.textContent = 'Server and bouncer username are required'; return; }
  st.textContent = `Asking ${host} for networks…`;
  const res = await jirc.bouncerProbe({
    host,
    port: parseInt($('c-port').value, 10) || ($('c-tls').checked ? 6697 : 6667),
    tls: $('c-tls').checked,
    username, password,
  });
  const dl = $('bouncer-nets');
  dl.textContent = '';
  if (res.networks && res.networks.length) {
    for (const n of res.networks) {
      const o = document.createElement('option');
      o.value = n;
      dl.appendChild(o);
    }
    st.textContent = `Networks: ${res.networks.join(', ')} — pick one below`;
    $('c-bouncer-net').focus();
  } else if (res.single) {
    st.textContent = 'Login OK — only one network, leave the field blank';
    $('c-bouncer-net').value = '';
  } else {
    st.textContent = `Failed: ${res.error || 'no reply'}`;
  }
};

function readNetForm() {
  const host = $('c-host').value.trim();
  const tls = $('c-tls').checked;
  return {
    name: $('c-name').value.trim() || host,
    host,
    port: parseInt($('c-port').value, 10) || (tls ? 6697 : 6667),
    tls,
    nick: $('c-nick').value.trim(),
    altNick: $('c-altnick').value.trim(),
    username: $('c-user').value.trim(),
    realname: $('c-real').value.trim(),
    password: $('c-pass').value,
    bouncer: $('c-bouncer').checked,
    bouncerUser: $('c-bouncer-user').value.trim(),
    bouncerPass: $('c-bouncer-pass').value,
    bouncerNet: $('c-bouncer-net').value.trim(),
    saslUser: $('c-sasl-user').value.trim(),
    saslPass: $('c-sasl-pass').value,
    autojoin: $('c-chans').value.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

async function saveNetwork() {
  const n = readNetForm();
  if (!n.host) return;
  networks = await jirc.networkSave(n);
  selNetName = n.name;
  renderNetList();
}

$('n-new').onclick = () => {
  selNetName = null;
  fillNetForm({ nick: $('c-nick').value, altNick: $('c-altnick').value });
  renderNetList();
  $('c-name').focus();
};

$('n-del').onclick = async () => {
  if (!selNetName) return;
  networks = await jirc.networkDelete(selNetName);
  selNetName = networks[0] ? networks[0].name : null;
  if (selNetName) fillNetForm(networks.find((n) => n.name === selNetName));
  renderNetList();
};

async function doConnect() {
  const n = readNetForm();
  if (!n.host) return;
  $('settings-modal').classList.add('hidden');
  await jirc.connect({
    host: n.host,
    port: n.port,
    tls: n.tls,
    nick: n.nick || 'jircUser',
    altNick: n.altNick || undefined,
    username: n.username || undefined,
    realname: n.realname || undefined,
    password: n.bouncer ? (n.bouncerPass || undefined) : (n.password || undefined),
    bouncer: n.bouncer || undefined,
    bouncerUser: n.bouncerUser || undefined,
    bouncerNet: n.bouncerNet || undefined,
    label: n.name,
    saslUser: n.saslUser || undefined,
    saslPass: n.saslPass || undefined,
    autojoin: n.autojoin,
  });
}

// ---------- script editor (Alt+R) ----------

let currentScript = null;

$('btn-scripts').onclick = toggleScripts;

async function toggleScripts() {
  const modal = $('scripts-modal');
  if (!modal.classList.contains('hidden')) { modal.classList.add('hidden'); return; }
  resetScriptsBox();
  modal.classList.remove('hidden');
  await refreshScriptList();
}

// Recenter the Remotes box (undo any dragged position) each time it's opened.
function resetScriptsBox() {
  const box = document.querySelector('#scripts-modal .modal');
  box.style.position = ''; box.style.left = ''; box.style.top = ''; box.style.margin = '';
}

// Drag the Remotes box by its header, like a window.
(function makeScriptsDraggable() {
  const box = document.querySelector('#scripts-modal .modal');
  const handle = document.querySelector('#scripts-modal .scripts-head');
  let drag = null;
  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('.tabs') || e.target.closest('.hint') || e.target.tagName === 'BUTTON') return;
    const r = box.getBoundingClientRect();
    box.style.position = 'absolute';
    box.style.margin = '0';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const nx = Math.max(0, Math.min(e.clientX - drag.dx, window.innerWidth - 60));
    const ny = Math.max(0, Math.min(e.clientY - drag.dy, window.innerHeight - 40));
    box.style.left = nx + 'px';
    box.style.top = ny + 'px';
  });
  window.addEventListener('mouseup', () => { drag = null; });
})();

async function refreshScriptList(selectName) {
  const files = await jirc.scriptsList();
  const list = $('script-list');
  list.textContent = '';
  for (const f of files) {
    const li = document.createElement('li');
    li.textContent = f;
    li.onclick = () => loadScriptFile(f);
    if (f === (selectName || currentScript)) li.classList.add('sel');
    list.appendChild(li);
  }
  const pick = selectName || currentScript || files[0];
  if (pick) loadScriptFile(pick);
  refreshMenubarButton();
}

async function loadScriptFile(name) {
  currentScript = name;
  $('script-editor').value = await jirc.scriptRead(name);
  document.querySelectorAll('#script-list li').forEach((li) => {
    li.classList.toggle('sel', li.textContent === name);
  });
  $('s-status').textContent = name;
  $('s-status').className = '';
}

$('s-save').onclick = saveScript;
$('script-editor').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveScript(); }
});

async function saveScript() {
  const st = $('s-status');
  if (scriptsTab === 'vars') {
    const n = await jirc.varsSave($('vars-editor').value);
    st.textContent = `saved ${n} variable${n === 1 ? '' : 's'}`;
    st.className = 'ok';
    return;
  }
  if (!currentScript) return;
  const res = await jirc.scriptWrite(currentScript, $('script-editor').value);
  if (res.errors && res.errors.length) {
    st.textContent = res.errors[0];
    st.className = 'err';
  } else {
    st.textContent = `saved · ${res.aliases} aliases · ${res.events} events`;
    st.className = 'ok';
  }
  refreshMenubarButton();
}

$('vars-editor').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveScript(); }
});

// Electron blocks window.prompt(), so we roll our own small modal.
function promptModal(title, label, def = '') {
  return new Promise((resolve) => {
    $('prompt-title').textContent = title;
    $('prompt-label').textContent = label;
    const input = $('prompt-input');
    input.value = def;
    $('prompt-modal').classList.remove('hidden');
    input.focus(); input.select();
    const done = (val) => {
      $('prompt-modal').classList.add('hidden');
      $('prompt-ok').onclick = $('prompt-cancel').onclick = null;
      input.onkeydown = null;
      resolve(val);
    };
    $('prompt-ok').onclick = () => done(input.value.trim() || null);
    $('prompt-cancel').onclick = () => done(null);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); done(input.value.trim() || null); }
      else if (e.key === 'Escape') { e.preventDefault(); done(null); }
    };
  });
}

$('s-new').onclick = async () => {
  const name = await promptModal('New script', 'File name:', 'myscript.mrc');
  if (!name) return;
  const file = await jirc.scriptNew(name);
  await refreshScriptList(file);
};

$('s-import').onclick = async () => {
  const imported = await jirc.scriptImport();
  if (!imported.length) return;
  const withErrors = imported.filter((i) => i.errors > 0);
  const st = $('s-status');
  st.textContent = `imported ${imported.length} script${imported.length === 1 ? '' : 's'}`
    + (withErrors.length ? ` (${withErrors.length} with parse warnings)` : '');
  st.className = withErrors.length ? 'err' : 'ok';
  await refreshScriptList(imported[0].file);
};

$('s-del').onclick = async () => {
  if (!currentScript) return;
  if (!confirm(`Delete ${currentScript}?`)) return;
  await jirc.scriptDelete(currentScript);
  currentScript = null;
  await refreshScriptList();
};

// ---------- mSL script dialogs ----------
// The engine (main process) owns control state; we draw floating panels and
// report interaction back over IPC as dialog events.

const dlgPanels = new Map(); // name(lower) -> panel
let dlgZ = 60;

jirc.on('dialog-open', (def) => {
  removeDlgPanel(def.name);
  dlgPanels.set(def.name.toLowerCase(), buildDlgPanel(def));
});
jirc.on('dialog-close', ({ name }) => removeDlgPanel(name));
jirc.on('dialog-update', (u) => updateDlgPanel(u));

function removeDlgPanel(name) {
  const p = dlgPanels.get(String(name).toLowerCase());
  if (p) { p.root.remove(); dlgPanels.delete(String(name).toLowerCase()); }
}

function dlgSend(name, event, id, state) {
  jirc.dialogEvent({ name, event, id, state });
}

function userCloseDlg(name) {
  removeDlgPanel(name);
  dlgSend(name, 'close', 0, null);
  inputEl.focus();
}

function buildDlgPanel(def) {
  const s = def.scale || 2;
  const panel = { name: def.name, controls: new Map(), activeTab: 0, root: null, body: null, titleEl: null };

  const root = document.createElement('div');
  root.className = 'dlg-panel';
  root.tabIndex = -1;
  root.style.width = `${def.w * s + 18}px`;
  root.style.zIndex = ++dlgZ;

  const bar = document.createElement('div');
  bar.className = 'dlg-titlebar';
  const title = document.createElement('span');
  title.textContent = def.title;
  const close = document.createElement('button');
  close.className = 'close';
  close.textContent = '×';
  close.title = 'Close';
  close.onclick = () => userCloseDlg(def.name);
  bar.appendChild(title);
  bar.appendChild(close);

  const body = document.createElement('div');
  body.className = 'dlg-body';
  body.style.height = `${def.h * s}px`;

  root.appendChild(bar);
  root.appendChild(body);
  panel.root = root; panel.body = body; panel.titleEl = title;

  const tabs = def.controls.filter((c) => c.type === 'tab');
  if (tabs.length) { panel.activeTab = tabs[0].id; buildDlgTabBar(panel, tabs, s); }
  for (const c of def.controls) {
    if (c.type === 'tab') continue;
    body.appendChild(buildDlgControl(panel, c, s));
  }

  const left = def.x >= 0 ? def.x * s : (window.innerWidth - def.w * s) / 2;
  const top = def.y >= 0 ? def.y * s : (window.innerHeight - def.h * s) / 3;
  root.style.left = `${Math.max(10, Math.round(left))}px`;
  root.style.top = `${Math.max(10, Math.round(top))}px`;

  root.addEventListener('mousedown', () => { root.style.zIndex = ++dlgZ; });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); userCloseDlg(def.name); }
  });
  dlgDragWire(root, bar);
  document.body.appendChild(root);
  root.focus();
  return panel;
}

function dlgDragWire(root, bar) {
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.tagName === 'BUTTON') return;
    e.preventDefault();
    const dx = e.clientX - root.offsetLeft, dy = e.clientY - root.offsetTop;
    const move = (ev) => {
      root.style.left = `${Math.max(0, ev.clientX - dx)}px`;
      root.style.top = `${Math.max(0, ev.clientY - dy)}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

// ---------- custom @windows ----------

const customWins = new Map(); // key(lower) -> { name, el, listEl, titleEl, selected }
function cwinNetId() { return active ? active.netId : (nets.keys().next().value ?? 0); }

jirc.on('cwin-open', (def) => createCustomWin(def));
jirc.on('cwin-update', (def) => updateCustomWin(def));
jirc.on('cwin-close', ({ name }) => {
  const cw = customWins.get(name.toLowerCase());
  if (cw) { cw.el.remove(); customWins.delete(name.toLowerCase()); }
});
jirc.on('cwin-activate', ({ name }) => {
  const cw = customWins.get(name.toLowerCase());
  if (cw) raiseCwin(cw);
});

function raiseCwin(cw) {
  let maxZ = 1;
  document.querySelectorAll('.mdi-window').forEach((w) => { maxZ = Math.max(maxZ, parseInt(w.style.zIndex || 1, 10)); });
  cw.el.style.zIndex = maxZ + 1;
}

function createCustomWin(def) {
  const key = def.name.toLowerCase();
  if (customWins.get(key)) { updateCustomWin(def); return; }

  const el = document.createElement('div');
  el.className = 'mdi-window cwin';
  const tb = document.createElement('div'); tb.className = 'mdi-titlebar';
  const title = document.createElement('div'); title.className = 'mdi-title'; title.textContent = def.title || def.name;
  const ctrl = document.createElement('div'); ctrl.className = 'mdi-controls';
  const btnClose = document.createElement('button'); btnClose.className = 'mdi-btn'; btnClose.textContent = '✕';
  ctrl.append(btnClose); tb.append(title, ctrl);
  const list = document.createElement('div'); list.className = 'mdi-content cwin-list';
  el.append(tb, list);
  workspaceEl.append(el);

  // geometry: window x y w h (mIRC dbu-ish); -1 = auto. Clamp to workspace.
  const W = workspaceEl.clientWidth, H = workspaceEl.clientHeight;
  const w = def.w > 0 ? Math.min(def.w * 1.6, W - 20) : Math.min(460, W - 40);
  const h = def.h > 0 ? Math.min(def.h * 1.4, H - 20) : Math.min(320, H - 40);
  el.style.width = w + 'px'; el.style.height = h + 'px';
  el.style.left = (def.x >= 0 ? Math.min(def.x, W - w) : Math.max(0, (W - w) / 2 + customWins.size * 24)) + 'px';
  el.style.top = (def.y >= 0 ? Math.min(def.y, H - h) : Math.max(0, (H - h) / 2 + customWins.size * 24)) + 'px';

  const cw = { name: def.name, key, el, listEl: list, titleEl: title, selected: [] };
  customWins.set(key, cw);
  dlgDragWire(el, tb);
  el.addEventListener('mousedown', () => raiseCwin(cw));
  btnClose.onclick = (e) => {
    e.stopPropagation();
    jirc.cwinEvent({ netId: cwinNetId(), name: def.name, event: 'close' });
    el.remove(); customWins.delete(key);
  };
  updateCustomWin(def);
  raiseCwin(cw);
}

function updateCustomWin(def) {
  const cw = customWins.get(def.name.toLowerCase());
  if (!cw) { createCustomWin(def); return; }
  cw.titleEl.textContent = def.title || def.name;
  cw.selected = def.selected || [];
  const stick = cw.listEl.scrollTop + cw.listEl.clientHeight >= cw.listEl.scrollHeight - 8;
  cw.listEl.textContent = '';
  const frag = document.createDocumentFragment();
  (def.lines || []).forEach((text, i) => {
    const ln = i + 1;
    const row = document.createElement('div');
    row.className = 'cwin-line' + (cw.selected.includes(ln) ? ' sel' : '');
    row.appendChild(renderIrcText(text));
    row.onclick = () => jirc.cwinEvent({ netId: cwinNetId(), name: def.name, event: 'sclick', line: ln });
    row.ondblclick = () => jirc.cwinEvent({ netId: cwinNetId(), name: def.name, event: 'dclick', line: ln });
    row.oncontextmenu = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const items = await jirc.cwinMenu(cwinNetId(), def.name, ln);
      if (items && items.length) showMenu(cwinMenuItems(items, def.name, ln), e.clientX, e.clientY);
    };
    frag.appendChild(row);
  });
  cw.listEl.appendChild(frag);
  if (stick) cw.listEl.scrollTop = cw.listEl.scrollHeight;
}

function cwinMenuItems(items, name, line) {
  return (items || []).map((it) => {
    if (!it) return null;
    if (it.submenu) return { label: it.label, submenu: cwinMenuItems(it.submenu, name, line) };
    return { label: it.label, onClick: () => jirc.cwinRunMenu(cwinNetId(), it.command, name, line) };
  });
}

function buildDlgTabBar(panel, tabs, s) {
  const first = tabs[0];
  const bar = document.createElement('div');
  bar.className = 'dlg-tabs';
  bar.style.left = `${first.x * s}px`;
  bar.style.top = `${first.y * s}px`;
  bar.style.width = `${first.w * s}px`;
  for (const t of tabs) {
    const b = document.createElement('button');
    b.textContent = t.text;
    b.classList.toggle('sel', t.id === panel.activeTab);
    b.onclick = () => {
      panel.activeTab = t.id;
      for (const x of bar.children) x.classList.toggle('sel', x === b);
      for (const e of panel.controls.values()) applyDlgControlState(panel, e);
      dlgSend(panel.name, 'sclick', t.id, null);
    };
    bar.appendChild(b);
  }
  panel.body.appendChild(bar);
}

function buildDlgControl(panel, c, s) {
  const name = panel.name;
  const entry = { cur: c, el: null, input: null, labelSpan: null, focusEl: null };
  let el;
  switch (c.type) {
    case 'edit': {
      if (c.styles.includes('multi')) {
        el = document.createElement('textarea');
      } else {
        el = document.createElement('input');
        el.type = c.styles.includes('pass') ? 'password' : 'text';
      }
      el.className = 'dlg-edit';
      if (c.styles.includes('read')) el.readOnly = true;
      el.addEventListener('input', () => dlgSend(name, 'edit', c.id, { text: el.value }));
      entry.focusEl = el;
      break;
    }
    case 'button': {
      el = document.createElement('button');
      el.className = 'dlg-btn' + (c.styles.includes('ok') || c.styles.includes('default') ? ' primary' : '');
      el.addEventListener('click', () => dlgSend(name, 'sclick', c.id, null));
      entry.focusEl = el;
      break;
    }
    case 'check':
    case 'radio': {
      el = document.createElement('label');
      el.className = 'dlg-check';
      const input = document.createElement('input');
      input.type = c.type === 'check' ? 'checkbox' : 'radio';
      if (c.type === 'radio') input.name = `dlg-${name}-g${c.group}`;
      const span = document.createElement('span');
      el.appendChild(input);
      el.appendChild(span);
      input.addEventListener('change', () => dlgSend(name, 'sclick', c.id, { checked: input.checked }));
      entry.input = input; entry.labelSpan = span; entry.focusEl = input;
      break;
    }
    case 'list': {
      el = document.createElement('div');
      el.className = 'dlg-list';
      entry.focusEl = el;
      break;
    }
    case 'combo': {
      el = document.createElement('select');
      el.className = 'dlg-combo';
      el.addEventListener('change', () => dlgSend(name, 'sclick', c.id, { sel: el.selectedIndex + 1 }));
      entry.focusEl = el;
      break;
    }
    case 'box': {
      el = document.createElement('div');
      el.className = 'dlg-box';
      const lbl = document.createElement('span');
      el.appendChild(lbl);
      entry.labelSpan = lbl;
      break;
    }
    default: { // text, link
      el = document.createElement('div');
      el.className = 'dlg-text';
      if (c.styles.includes('center')) el.style.textAlign = 'center';
      if (c.styles.includes('right')) el.style.textAlign = 'right';
    }
  }
  el.style.left = `${c.x * s}px`;
  el.style.top = `${c.y * s}px`;
  el.style.width = `${c.w * s}px`;
  if (c.type !== 'combo') el.style.height = `${c.h * s}px`;
  entry.el = el;
  panel.controls.set(c.id, entry);
  applyDlgControlState(panel, entry);
  return el;
}

function applyDlgControlState(panel, entry) {
  const c = entry.cur;
  const el = entry.el;
  const onTab = c.tab === undefined || c.tab === null || c.tab === panel.activeTab;
  el.style.display = c.visible && onTab ? '' : 'none';
  switch (c.type) {
    case 'edit':
      if (el.value !== c.text) el.value = c.text;
      el.disabled = !c.enabled;
      break;
    case 'button':
      el.textContent = c.text;
      el.disabled = !c.enabled;
      break;
    case 'check':
    case 'radio':
      entry.labelSpan.textContent = c.text;
      entry.input.checked = c.checked;
      entry.input.disabled = !c.enabled;
      break;
    case 'list':
      renderDlgList(panel, entry);
      break;
    case 'combo': {
      el.textContent = '';
      for (const line of c.lines || []) {
        const o = document.createElement('option');
        o.textContent = line;
        el.appendChild(o);
      }
      el.selectedIndex = (c.sel || 0) - 1;
      el.disabled = !c.enabled;
      break;
    }
    case 'box':
      entry.labelSpan.textContent = c.text;
      break;
    default:
      el.textContent = c.text;
  }
}

function renderDlgList(panel, entry) {
  const c = entry.cur;
  entry.el.textContent = '';
  (c.lines || []).forEach((line, i) => {
    const item = document.createElement('div');
    item.className = 'dlg-list-item' + (i + 1 === c.sel ? ' sel' : '');
    item.textContent = line;
    item.onclick = () => {
      c.sel = i + 1;
      renderDlgList(panel, entry);
      dlgSend(panel.name, 'sclick', c.id, { sel: i + 1 });
    };
    item.ondblclick = () => dlgSend(panel.name, 'dclick', c.id, { sel: i + 1 });
    entry.el.appendChild(item);
  });
}

function updateDlgPanel(u) {
  const panel = dlgPanels.get(String(u.name).toLowerCase());
  if (!panel) return;
  if (u.title !== undefined) panel.titleEl.textContent = u.title;
  for (const c of u.controls || []) {
    const entry = panel.controls.get(c.id);
    if (!entry) continue;
    entry.cur = c;
    applyDlgControlState(panel, entry);
  }
  if (u.focus) {
    const entry = panel.controls.get(u.focus);
    if (entry && entry.focusEl) entry.focusEl.focus();
  }
}

$('btn-window').onclick = (e) => {
  e.stopPropagation();
  const m = $('window-menu');
  m.classList.toggle('hidden');
};
document.addEventListener('click', () => $('window-menu').classList.add('hidden'));

// All buffer windows in the current network (arranging is per-network, like mIRC).
// Windows spawn maximized, so tiling/cascading must first un-maximize them —
// otherwise there'd be nothing to arrange.
function getArrangeableBuffers() {
  const out = [];
  if (!active) return out;
  const net = nets.get(active.netId);
  if (!net) return out;
  for (const b of net.buffers.values()) if (b.windowEl) out.push(b);
  return out;
}

function unmaximize(b) {
  b.isMaximized = false;
  b.windowEl.classList.remove('maximized');
}

$('win-cascade').onclick = () => {
  const bufs = getArrangeableBuffers();
  const W = workspaceEl.clientWidth, H = workspaceEl.clientHeight;
  const w = Math.max(320, Math.floor(W * 0.6));
  const h = Math.max(220, Math.floor(H * 0.6));
  let x = 8, y = 8;
  for (const b of bufs) {
    unmaximize(b);
    const el = b.windowEl;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.width = w + 'px'; el.style.height = h + 'px';
    x += 28; y += 28;
    if (x + w > W || y + h > H) { x = 8; y = 8; }
  }
  if (bufs.length) switchTo(active.netId, active.key);
};

// Grid tile: lay every window out as equal little SQUARES, packed left-to-right
// in rows. We pick the column count that yields the largest square side that
// still fits all N windows in the workspace. `preferMoreCols` breaks ties so
// "tile horizontal" spreads wider and "tile vertical" stacks taller.
function gridTile(preferMoreCols = true) {
  const bufs = getArrangeableBuffers();
  const n = bufs.length;
  if (!n) return;
  const GAP = 6;
  const W = workspaceEl.clientWidth, H = workspaceEl.clientHeight;

  let best = { side: -1, cols: 1 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const side = Math.floor(Math.min((W - GAP * (cols + 1)) / cols, (H - GAP * (rows + 1)) / rows));
    // >= keeps the last (more-columns) option on ties when preferMoreCols
    const better = preferMoreCols ? side >= best.side : side > best.side;
    if (side > 0 && better) best = { side, cols };
  }
  const { side, cols } = best;
  const rows = Math.ceil(n / cols);
  // centre the whole block in the workspace
  const blockW = cols * side + (cols + 1) * GAP;
  const blockH = rows * side + (rows + 1) * GAP;
  const ox = Math.max(0, Math.floor((W - blockW) / 2));
  const oy = Math.max(0, Math.floor((H - blockH) / 2));

  bufs.forEach((b, i) => {
    unmaximize(b);
    const r = Math.floor(i / cols), c = i % cols;
    const inRow = Math.min(cols, n - r * cols);
    // centre a short last row under the grid
    const rowOx = ox + Math.floor(((cols - inRow) * (side + GAP)) / 2);
    const el = b.windowEl;
    el.style.left = (rowOx + GAP + c * (side + GAP)) + 'px';
    el.style.top = (oy + GAP + r * (side + GAP)) + 'px';
    el.style.width = side + 'px';
    el.style.height = side + 'px';
  });
  if (active) switchTo(active.netId, active.key);
}

$('win-tile-h').onclick = () => gridTile(true);   // squares, spread into wider rows
$('win-tile-v').onclick = () => gridTile(false);  // squares, stacked into taller columns
