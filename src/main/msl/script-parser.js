'use strict';
// Parses .mrc script files into aliases + event handlers,
// and parses { } bodies into executable statement trees.

// A statement node: { head: string, block: [nodes] | null }
// Control flow (if/elseif/else/while) keeps its condition in `head`
// and its body in `block`.

function stripComments(src) {
  const out = [];
  let inBlockComment = false;
  for (const rawLine of src.split(/\r?\n/)) {
    let line = rawLine;
    if (inBlockComment) {
      const end = line.indexOf('*/');
      if (end === -1) { out.push(''); continue; }
      line = line.slice(end + 2);
      inBlockComment = false;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith(';')) { out.push(''); continue; }
    if (trimmed.startsWith('/*')) {
      const end = line.indexOf('*/');
      if (end === -1) { inBlockComment = true; out.push(''); continue; }
      line = line.slice(end + 2);
    }
    out.push(line);
  }
  return out.join('\n');
}

// Parse the inside of a block into statement nodes.
// Statements are separated by newlines or top-level " | ".
function parseBlock(src) {
  const nodes = [];
  let head = '';
  let i = 0;
  const n = src.length;
  let paren = 0;

  const pushHead = () => {
    const h = head.trim().replace(/^\//, '');
    if (h.length) nodes.push({ head: h, block: null });
    head = '';
  };

  while (i < n) {
    const c = src[i];
    if (c === '(') { paren++; head += c; i++; continue; }
    if (c === ')') { paren = Math.max(0, paren - 1); head += c; i++; continue; }

    if (c === '{' && paren === 0) {
      // find matching }
      let depth = 1; let j = i + 1;
      while (j < n && depth > 0) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
        j++;
      }
      const inner = src.slice(i + 1, j - 1);
      const h = head.trim().replace(/^\//, '');
      nodes.push({ head: h, block: parseBlock(inner) });
      head = '';
      i = j;
      continue;
    }

    if (c === '\n' && paren === 0) { pushHead(); i++; continue; }

    if (c === '|' && paren === 0) {
      // mIRC statement separator: pipe surrounded by whitespace
      const prev = src[i - 1], next = src[i + 1];
      if ((prev === ' ' || prev === '\n' || prev === undefined) && (next === ' ' || next === '\n' || next === undefined)) {
        pushHead(); i++; continue;
      }
    }

    head += c;
    i++;
  }
  pushHead();
  return nodes;
}

// Parse a whole .mrc file.
// Returns { aliases: Map(lowername -> {name, params?, block}), events: [...], dialogs: Map }
function parseScript(src, fileName) {
  src = stripComments(src);
  const aliases = new Map();
  const events = [];
  const menus = []; // parsed but unused for now
  const dialogs = new Map(); // lowername -> dialog table
  const errors = [];

  // Walk top-level definitions
  let i = 0;
  const n = src.length;
  while (i < n) {
    // skip whitespace/newlines
    while (i < n && /\s/.test(src[i])) i++;
    if (i >= n) break;

    // read the definition line up to `{` or end-of-line
    let lineEnd = i;
    let braceStart = -1;
    while (lineEnd < n && src[lineEnd] !== '\n') {
      if (src[lineEnd] === '{') { braceStart = lineEnd; break; }
      lineEnd++;
    }

    // Is the `{` a body wrapper (`on ...:{`, `alias name {`, `menu x {`, `dialog x {`),
    // or does it belong to inline code like `on ...:if (x) { y } | else { z }`?
    // Wrapper if the text before it ends with `:` or is a bare alias/menu/dialog header.
    let wrapped = false;
    if (braceStart !== -1) {
      const before = src.slice(i, braceStart).trim();
      wrapped = /:$/.test(before)
        || /^alias(\s+-l)?\s+[^\s{]+$/i.test(before)
        || /^menu\s+\S[^{]*$/i.test(before)
        || /^dialog\s+[^\s{-]\S*$/i.test(before); // table def is `dialog name` (no flags; `/dialog -x` is a command)
    }

    let header, body = null;
    if (braceStart !== -1 && wrapped) {
      header = src.slice(i, braceStart).trim();
      let depth = 1; let j = braceStart + 1; let inQuote = false;
      while (j < n && depth > 0) {
        const ch = src[j];
        if (ch === '\n') inQuote = false;          // quotes don't span lines in mSL
        else if (ch === '"') inQuote = !inQuote;
        else if (!inQuote) {                        // ignore braces inside "captions with }{"
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
        }
        j++;
      }
      body = src.slice(braceStart + 1, j - 1);
      i = j;
    } else {
      // inline single-line construct (braces, if any, belong to inline if/while/else).
      // lineEnd may be sitting on the first `{`, so scan on to the real end of line.
      let le = lineEnd;
      while (le < n && src[le] !== '\n') le++;
      header = src.slice(i, le).trim();
      i = le + 1;
    }

    if (!header) continue;

    const aliasMatch = header.match(/^alias\s+(-l\s+)?([^\s]+)\s*(.*)$/i);
    const onMatch = header.match(/^on\s+([^:]*):([^:]+):(.*)$/i);   // level may be empty (`on :dialog:` → treat as *)
    const ctcpMatch = header.match(/^ctcp\s+([^:]*):([^:]+):(.*)$/i);
    // raw <numerics>:<matchtext>:{ } — server numeric events (e.g. `raw 352:*:`)
    const rawMatch = header.match(/^raw\s+([^:]+):(.*)$/i);

    if (aliasMatch) {
      const name = aliasMatch[2].replace(/^\//, '').toLowerCase(); // `alias /foo` ≡ `alias foo`
      const inline = aliasMatch[3];
      const block = body !== null ? parseBlock(body) : parseBlock(inline || '');
      aliases.set(name, { name, block, local: !!aliasMatch[1], file: fileName });
    } else if (onMatch || ctcpMatch) {
      const m = onMatch || ctcpMatch;
      const level = m[1].trim() || '*';
      const eventName = onMatch ? m[2].trim().toUpperCase() : 'CTCP';
      let rest = m[3];
      let matchtext = null, target = null, inlineCmds = null;
      let dlgEvent = null, dlgId = null;
      const ctcpCmd = ctcpMatch ? m[2].trim() : null;

      // Events with matchtext:target — TEXT, ACTION, NOTICE, INPUT (no target)
      const hasMatch = ['TEXT', 'ACTION', 'NOTICE', 'INPUT', 'OPEN', 'CTCP'].includes(eventName) || ctcpMatch;
      if (eventName === 'DIALOG') {
        // on *:DIALOG:name:event:id: { }
        const parts = splitEventFields(rest);
        matchtext = (parts[0] || '*').trim() || '*';
        dlgEvent = ((parts[1] || '*').trim() || '*').toLowerCase();
        dlgId = (parts[2] || '*').trim() || '*';
        target = '*';
        inlineCmds = parts.slice(3).join(':');
      } else if (/^SOCK/.test(eventName)) {
        // on *:SOCKREAD:name:{ } — the field after the event is the socket name (matchtext)
        const parts = splitEventFields(rest);
        matchtext = (parts[0] ?? '*') || '*';
        target = '*';
        inlineCmds = parts.slice(1).join(':');
      } else if (hasMatch && !ctcpMatch) {
        // rest = matchtext:target:commands  (INPUT: matchtext? actually on INPUT:*:{ })
        const parts = splitEventFields(rest);
        if (eventName === 'INPUT') {
          target = parts[0] || '*';
          inlineCmds = parts.slice(1).join(':');
        } else {
          matchtext = parts[0] ?? '*';
          target = parts[1] ?? '*';
          inlineCmds = parts.slice(2).join(':');
        }
      } else if (ctcpMatch) {
        const parts = splitEventFields(rest);
        matchtext = ctcpCmd;
        target = parts[0] ?? '*';
        inlineCmds = parts.slice(1).join(':');
      } else {
        // e.g. on *:JOIN:#: { }  → rest = "#: ..." or just commands after ":"
        const parts = splitEventFields(rest);
        target = parts[0] ?? '*';
        inlineCmds = parts.slice(1).join(':');
      }

      const block = body !== null ? parseBlock(body) : parseBlock((inlineCmds || '').trim());
      events.push({ level, isRegex: level.includes('$'), event: eventName, matchtext, target: target || '*', dlgEvent, dlgId, block, file: fileName });
    } else if (rawMatch) {
      const numerics = rawMatch[1].trim();          // e.g. "352" or "352,353" or "*"
      const parts = splitEventFields(rawMatch[2]);
      const matchtext = parts[0] ?? '*';
      const inlineCmds = parts.slice(1).join(':');
      const block = body !== null ? parseBlock(body) : parseBlock((inlineCmds || '').trim());
      events.push({ level: '*', event: 'RAW', matchtext, target: '*', rawNumeric: numerics, block, file: fileName });
    } else if (/^menu\s/i.test(header)) {
      const name = header.replace(/^menu\s+/i, '').trim().toLowerCase();
      menus.push({ name, nodes: body !== null ? parseMenu(body) : [] });
    } else if (/^dialog\s/i.test(header)) {
      const dm = header.match(/^dialog\s+([^\s{-]\S*)$/i); // table def: single name, no flags
      if (dm && body !== null) {
        const dlg = parseDialogTable(dm[1], body, fileName, errors);
        dialogs.set(dlg.name.toLowerCase(), dlg);
      } else if (/^dialog\s+-/i.test(header)) {
        // `/dialog -flags name` is a runtime command, not a table definition — ignore at parse time
      } else {
        errors.push(`(${fileName}) bad dialog definition: ${header}`);
      }
    } else if (body !== null) {
      // A `.item: { }` at top level is a stray popup fragment (popups files loaded as remotes) —
      // no valid remote header starts with `.`, so skip it silently rather than erroring.
      if (!header.startsWith('.')) errors.push(`(${fileName}) unrecognized block: ${header}`);
    }
    // bare lines outside blocks are ignored
  }

  return { aliases, events, menus, dialogs, errors };
}

// ---------- dialog tables ----------
// dialog name {
//   title "..."
//   size x y w h            (-1 = centred/auto)
//   option dbu|pixels
//   text "caption", id, x y w h [, styles]
//   edit "text",    id, x y w h [, styles]     styles: multi pass read autohs...
//   button "text",  id, x y w h [, ok|cancel|default ...]
//   list  id, x y w h [, sort ...]
//   combo id, x y w h [, sort drop ...]
//   check/radio "caption", id, x y w h [, group ...]
//   box "caption", id, x y w h
//   tab "caption", id [, x y w h]              controls join a tab via "tab N" style
// }

const DLG_CAPTIONED = ['text', 'edit', 'button', 'check', 'radio', 'box', 'tab', 'link', 'scroll'];
const DLG_PLAIN = ['list', 'combo'];
// dialog menu-bar directives: `menu "File", 10` / `item "Open", 11, 10` — accepted, not rendered
const DLG_MENUBAR = ['menu', 'item'];

function parseDialogTable(name, body, fileName, errors) {
  const dlg = { name, title: name, x: -1, y: -1, w: 200, h: 120, option: 'dbu', elements: [], file: fileName };
  let radioGroup = 0;

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const sp = line.search(/\s/);
    const kw = (sp === -1 ? line : line.slice(0, sp)).toLowerCase();
    const rest = sp === -1 ? '' : line.slice(sp + 1).trim();

    if (kw === 'title') { dlg.title = unquote(rest); continue; }
    if (kw === 'size') {
      const n = rest.split(/\s+/).map((v) => parseInt(v, 10));
      if (n.length >= 4 && n.every((v) => !isNaN(v))) [dlg.x, dlg.y, dlg.w, dlg.h] = n;
      continue;
    }
    if (kw === 'option') { dlg.option = rest.toLowerCase(); continue; }
    if (kw === 'icon' || DLG_MENUBAR.includes(kw)) continue; // accepted, not rendered

    const captioned = DLG_CAPTIONED.includes(kw);
    if (!captioned && !DLG_PLAIN.includes(kw)) {
      continue; // mIRC silently ignores non-element lines in dialog tables (stray labels, dividers)
    }

    const fields = splitCommaQuoted(rest);
    const el = { type: kw, text: '', id: 0, x: 0, y: 0, w: 0, h: 0, styles: [] };
    let fi = 0;
    if (captioned) {
      const cf = fields[fi++] ?? '';
      // caption may have the id jammed on with the comma omitted: `tab "Styles" 22` / `tab "x"105`
      const qm = cf.match(/^\s*"([^"]*)"\s*(\S.*)?$/);
      if (qm) {
        el.text = qm[1];
        if (qm[2]) fields.splice(fi, 0, qm[2].trim()); // recover the trailing id as its own field
      } else {
        el.text = unquote(cf);
      }
    }
    el.id = parseInt(fields[fi++], 10);
    if (isNaN(el.id)) {
      errors.push(`(${fileName}) dialog ${name}: missing id: ${line}`);
      continue;
    }
    const coordField = (fields[fi] ?? '').trim();
    if (/^-?\d/.test(coordField)) {
      const n = coordField.split(/\s+/).map((v) => parseInt(v, 10));
      el.x = n[0] || 0; el.y = n[1] || 0; el.w = n[2] || 0; el.h = n[3] || 0;
      fi++;
    }
    el.styles = fields.slice(fi).join(' ').toLowerCase().split(/[\s,]+/).filter(Boolean);

    // "tab N" style assigns the control to a tab pane
    const ti = el.styles.indexOf('tab');
    if (ti !== -1 && /^\d+$/.test(el.styles[ti + 1] || '')) el.tab = parseInt(el.styles[ti + 1], 10);

    // radios group together until a radio with the "group" style starts a new group
    if (kw === 'radio') {
      if (el.styles.includes('group') || radioGroup === 0) radioGroup++;
      el.group = radioGroup;
    }
    dlg.elements.push(el);
  }
  return dlg;
}

function splitCommaQuoted(s) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (const ch of s) {
    if (ch === '"') { inQ = !inQ; cur += ch; }
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function unquote(s) {
  s = s.trim();
  return s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s;
}

// Split "matchtext:target:commands" on colons, but respect that matchtext
// may itself contain escaped or nested colons in rare scripts. Keep it simple:
// split on ':' — mIRC does the same (colons in matchtext are uncommon).
function splitEventFields(s) {
  return s.split(':');
}

// Parse a mIRC `menu` body into a tree. Leading dots = nesting depth; a line
// with no `:` (and no dot-only) is a submenu header whose deeper-dotted lines
// are its children; `-` is a separator. The command (after the first `:`) is
// kept whole, including any `|` statement separators.
// Returns nodes of: {label, command} | {label, submenu:[...]} | {separator:true}
function parseMenu(body) {
  const root = [];
  const levels = [root];  // levels[d] = array to append depth-d nodes into
  const braceDepth = (s) => { let d = 0; for (const c of s) { if (c === '{') d++; else if (c === '}') d--; } return d; };
  // Merge menu items whose command is a multi-line `{ ... }` block onto one line.
  const rawLines = String(body).split(/\r?\n/);
  const merged = [];
  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i];
    let depth = braceDepth(line);
    while (depth > 0 && i + 1 < rawLines.length) { i++; line += ' ' + rawLines[i].trim(); depth += braceDepth(rawLines[i]); }
    merged.push(line);
  }
  for (const raw of merged) {
    const line = raw.trim();
    if (!line) continue;
    const dots = (line.match(/^\.*/)[0] || '').length;
    const rest = line.slice(dots).trim();
    if (!rest) continue;
    const parent = levels[dots] || root;
    if (rest === '-') { parent.push({ separator: true }); levels.length = dots + 1; continue; }
    const ci = rest.indexOf(':');
    if (ci === -1) {
      // submenu header — its children live one level deeper
      const node = { label: rest, submenu: [] };
      parent.push(node);
      levels[dots + 1] = node.submenu;
      levels.length = dots + 2;
    } else {
      parent.push({ label: rest.slice(0, ci).trim(), command: rest.slice(ci + 1).trim() });
      levels.length = dots + 1;
    }
  }
  return root;
}

module.exports = { parseScript, parseBlock, parseMenu, stripComments };
