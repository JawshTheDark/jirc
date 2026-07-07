'use strict';
// Compatibility test: load real-world mIRC scripts through jIRC's parser/engine
// and report what parses, what errors, and which identifiers/commands they use
// that jIRC doesn't implement. Not pass/fail — a coverage report.
//
//   node test/compat-scripts.js ["dir"]

const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseScript, parseBlock } = require('../src/main/msl/script-parser');
const { MslEngine } = require('../src/main/msl/engine');
const { identifiers } = require('../src/main/msl/identifiers');

const DIR = process.argv[2] || path.join(__dirname, 'test scripts');

// ---- known surface ----
const KNOWN_IDENTS = new Set([
  ...Object.keys(identifiers),
  'iif', 'eval', 'true', 'false', 'null',
  'v1', 'v2', // operands of the last if-comparison (handled in engine.evalToken)
]);
const ENGINE_CMDS = new Set(['halt', 'haltdef', 'return', 'break', 'continue', 'echo', 'msg', 'say',
  'me', 'describe', 'notice', 'ctcp', 'join', 'part', 'nick', 'quit', 'mode', 'topic', 'kick',
  'invite', 'whois', 'away', 'raw', 'quote', 'noop', 'dialog', 'did', 'hmake', 'hadd', 'hdel',
  'hfree', 'hsave', 'hload', 'write', 'writeini', 'remove', 'mkdir', 'window', 'aline', 'iline',
  'rline', 'dline', 'cline', 'sline', 'clear', 'titlebar', 'set', 'var', 'inc', 'dec', 'unset',
  'goto', 'timer', 'server', 'ignore', 'dcc', 'rename', 'copy', 'if', 'elseif', 'else', 'while',
  'tokenize', 'sockopen', 'sockwrite', 'sockread', 'sockclose', 'socklisten', 'sockaccept',
  'sockmark', 'sockrename', 'sockpause', 'sockresume']);
const SWALLOWED = new Set(['bline', 'renwin', 'closemsg', 'linesep', 'drawtext', 'cleartext',
  'auser', 'ruser', 'guser', 'disable', 'enable', 'notify', 'unnotify', 'ame', 'amsg', 'ignore',
  'unignore', 'filter', 'loadbuf', 'savebuf', 'flushini', 'remini', 'saveini', 'dcc', 'fsend',
  'pdcc', 'sound', 'splay', 'play', 'beep', 'run', 'dll', 'com', 'sockopen', 'socklisten',
  'sockwrite', 'sockclose', 'sockudp', 'sockrename', 'ial', 'ialclear', 'ialfill']);

function findMrc(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...findMrc(p));
    else if (/\.mrc$/i.test(e.name)) out.push(p);
  }
  return out;
}

// pull every $identifier NAME used in the raw source (ignoring params like $1, $2-)
function identUsage(src) {
  const tally = {};
  const re = /\$\$?([a-z_][a-z0-9_]*)/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    const name = m[1].toLowerCase();
    if (/^\d/.test(name)) continue;
    tally[name] = (tally[name] || 0) + 1;
  }
  return tally;
}

// walk parsed blocks and collect the first word (command) of every statement
function commandUsage(parsed) {
  const tally = {};
  const walk = (nodes) => {
    for (const n of nodes || []) {
      const raw = (n.head || '').trim();
      // skip goto labels (:name) and statements that are just an identifier/%var
      if (!raw.startsWith(':') && !raw.startsWith('$') && !raw.startsWith('%')) {
        const cmd = (raw.replace(/^[/.]/, '').split(/\s+/)[0] || '').toLowerCase();
        if (cmd && /^[a-z]/.test(cmd)) tally[cmd] = (tally[cmd] || 0) + 1;
      }
      if (n.block) walk(n.block);
    }
  };
  for (const a of parsed.aliases.values()) walk(a.block);
  for (const e of parsed.events) walk(e.block);
  return tally;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jirc-compat-'));
const files = findMrc(DIR).sort();
if (!files.length) { console.log('No .mrc files under', DIR); process.exit(1); }

console.log(`\n=== jIRC script compatibility report ===\nScanning: ${DIR}\n`);

let totalErrors = 0;
const globalUnknownIdents = {};
const globalUnknownCmds = {};
const globalSwallowed = {};
let fullySupported = 0; // files with 0 parse errors + 0 unknown idents + 0 unknown cmds

for (const file of files) {
  const rel = path.relative(DIR, file);
  const src = fs.readFileSync(file, 'utf8');

  // parse via engine.loadScript to capture host.scriptError output
  const errs = [];
  const engine = new MslEngine({ echo() {}, scriptError: (t) => errs.push(t), getActiveTarget: () => null,
    dialogOpen() {}, dialogClose() {}, dialogUpdate() {}, windowOpen() {}, windowUpdate() {}, windowClose() {}, windowActivate() {} }, tmp);
  let parsed;
  try { parsed = parseScript(src, rel); engine.loadScript(rel, src); }
  catch (e) { console.log(`✗ ${rel}\n    FATAL parse crash: ${e.message}\n`); totalErrors++; continue; }

  const aliasNames = new Set([...parsed.aliases.keys()]);
  const idents = identUsage(src);
  const cmds = commandUsage(parsed);

  const unknownIdents = Object.entries(idents)
    .filter(([n]) => !KNOWN_IDENTS.has(n) && !aliasNames.has(n))
    .sort((a, b) => b[1] - a[1]);
  const unknownCmds = Object.entries(cmds)
    .filter(([n]) => !ENGINE_CMDS.has(n) && !SWALLOWED.has(n) && !aliasNames.has(n) && !n.startsWith('timer') && n.length > 0)
    .sort((a, b) => b[1] - a[1]);
  const swallowedUsed = Object.entries(cmds).filter(([n]) => SWALLOWED.has(n)).sort((a, b) => b[1] - a[1]);

  for (const [n, c] of unknownIdents) globalUnknownIdents[n] = (globalUnknownIdents[n] || 0) + c;
  for (const [n, c] of unknownCmds) globalUnknownCmds[n] = (globalUnknownCmds[n] || 0) + c;
  for (const [n, c] of swallowedUsed) globalSwallowed[n] = (globalSwallowed[n] || 0) + c;

  const parseErrs = parsed.errors.length;
  totalErrors += parseErrs;
  if (parseErrs === 0 && unknownIdents.length === 0 && unknownCmds.length === 0) fullySupported++;
  const mark = parseErrs ? '⚠' : '✓';
  console.log(`${mark} ${rel}`);
  console.log(`    parsed: ${parsed.aliases.size} aliases · ${parsed.events.length} events · ${parsed.menus.length} menus · ${parsed.dialogs.size} dialogs`);
  if (parseErrs) {
    console.log(`    parse errors (${parseErrs}):`);
    for (const e of parsed.errors.slice(0, 6)) console.log(`      - ${e}`);
    if (parseErrs > 6) console.log(`      … +${parseErrs - 6} more`);
  }
  if (unknownIdents.length) console.log(`    unsupported idents: ${unknownIdents.slice(0, 12).map(([n, c]) => `$${n}×${c}`).join(' ')}${unknownIdents.length > 12 ? ' …' : ''}`);
  if (unknownCmds.length) console.log(`    unsupported cmds:   ${unknownCmds.slice(0, 12).map(([n, c]) => `/${n}×${c}`).join(' ')}${unknownCmds.length > 12 ? ' …' : ''}`);
  if (swallowedUsed.length) console.log(`    no-op (known/UI):   ${swallowedUsed.map(([n, c]) => `/${n}×${c}`).join(' ')}`);
  console.log('');
}

const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
console.log('=== summary ===');
console.log(`Files scanned:  ${files.length}`);
console.log(`Total parse errors: ${totalErrors}`);
const covPct = files.length ? (100 * fullySupported / files.length).toFixed(1) : '0';
console.log(`Functional coverage: ${fullySupported}/${files.length} files (${covPct}%) use only implemented surface`);
console.log(`\nMost-used UNSUPPORTED identifiers (candidates to implement):`);
for (const [n, c] of top(globalUnknownIdents, 20)) console.log(`  $${n}  ×${c}`);
console.log(`\nMost-used UNSUPPORTED commands:`);
for (const [n, c] of top(globalUnknownCmds, 20)) console.log(`  /${n}  ×${c}`);

fs.rmSync(tmp, { recursive: true, force: true });
