'use strict';
const path = require('path');
const os = require('os');
const fs = require('fs');
const { MslEngine } = require('../src/main/msl/engine');

const echoed = [];
const sent = [];
const errors = [];

const fakeChan = {
  name: '#linux', topic: 'welcome',
  users: new Map([['Jawsh', '@'], ['alice', '+'], ['bob', '']]),
};
const fakeClient = {
  nick: 'Jawsh', network: 'TestNet', host: 'irc.test', registered: true,
  chan: (n) => (String(n).toLowerCase() === '#linux' ? fakeChan : null),
  say: (t, x) => sent.push(`MSG ${t} ${x}`),
  action: (t, x) => sent.push(`ACT ${t} ${x}`),
  notice: (t, x) => sent.push(`NOT ${t} ${x}`),
  sendRaw: (l) => sent.push(`RAW ${l}`),
  disconnect: () => sent.push('QUIT'),
};

const dlgLog = [];
const host = {
  echo: ({ target, text }) => echoed.push(`[${target || 'status'}] ${text}`),
  scriptError: (t) => errors.push(t),
  getActiveTarget: () => '#linux',
  dialogOpen: (d) => dlgLog.push({ type: 'open', data: d }),
  dialogClose: (d) => dlgLog.push({ type: 'close', data: d }),
  dialogUpdate: (d) => dlgLog.push({ type: 'update', data: d }),
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jirc-test-'));
const engine = new MslEngine(host, tmp);

const script = `
; classic mIRC-style script
alias greet {
  var %who = $iif($1 == $null, world, $1)
  echo -a Hello %who $+ !
  return done- $+ %who
}

alias math {
  var %i = 1, %total = 0
  while (%i <= 5) {
    inc %total %i
    inc %i
  }
  echo -a total is %total and calc says $calc(2 + 3 * 4)
}

alias strtest {
  echo -a $upper(abc) $len(hello) $mid(abcdef,2,3) $gettok(a.b.c,2,46) $replace(foo bar,bar,baz)
}

on *:TEXT:!hello*:#: {
  msg $chan Hi $nick $+ , you said: $1-
  if ($nick isop $chan) { msg $chan (you have ops) }
  elseif ($nick isvoice $chan) { msg $chan (you have voice) }
  else { msg $chan (regular user) }
}

on *:TEXT:*:?: {
  msg $nick auto-reply: I am away
}

on *:JOIN:#linux: {
  set %joins $calc(%joins + 1)
  notice $nick Welcome to $chan $+ ! You are visitor number %joins
}

on *:INPUT:#: {
  if ($left($1,1) == !) {
    echo -a intercepted command input: $1-
    halt
  }
}
alias testRegex {
  var %n = $regex(myre, Hello World, /(o)/g)
  echo -a Count: %n
  echo -a First: $regml(myre, 1)
  echo -a Second: $regml(myre, 2)
  var %res
  var %n2 = $regsub(myre2, abcde, /(c)/, Z, $+(%,res))
  echo -a SubCount: %n2
  echo -a SubRes: %res
}
alias testGoto {
  var %i = 1
  :loop
  if (%i == 3) {
    goto end
  }
  inc %i
  goto loop
  :end
  echo -a Done: %i
}
`;

const result = engine.loadScript('test.mrc', script);
console.log('Loaded:', JSON.stringify(result));

let pass = 0, fail = 0;
function check(desc, cond) {
  if (cond) { pass++; console.log(`  ok: ${desc}`); }
  else { fail++; console.log(`FAIL: ${desc}`); }
}

// alias with $iif, $+, var, return
const ctx = engine.makeCtx(fakeClient, {}, '');
const ret = engine.runAliasBlock(engine.findAlias('greet'), 'Jawsh', ctx);
check('greet echoes', echoed.some((l) => l.includes('Hello Jawsh!')));
check('greet return value', ret === 'done-Jawsh');

engine.runCommand(fakeClient, '#linux', '/greet');
check('greet default $iif branch', echoed.some((l) => l.includes('Hello world!')));

// while loop + inc + $calc
engine.runCommand(fakeClient, '#linux', '/math');
check('while/inc math', echoed.some((l) => l.includes('total is 15')));
check('$calc precedence', echoed.some((l) => l.includes('calc says 14')));

// string identifiers
engine.runCommand(fakeClient, '#linux', '/strtest');
check('string identifiers', echoed.some((l) => l.includes('ABC 5 bcd b foo baz')));

// on TEXT in channel, isop branch
engine.dispatch('TEXT', fakeClient, { nick: 'Jawsh', user: 'j', host: 'h', chan: '#linux', target: '#linux', text: '!hello there friend' });
check('on TEXT reply', sent.some((l) => l === 'MSG #linux Hi Jawsh, you said: !hello there friend'));
check('isop branch', sent.some((l) => l.includes('(you have ops)')));

sent.length = 0;
engine.dispatch('TEXT', fakeClient, { nick: 'alice', user: 'a', host: 'h', chan: '#linux', target: '#linux', text: '!hello' });
check('isvoice branch', sent.some((l) => l.includes('(you have voice)')));

sent.length = 0;
engine.dispatch('TEXT', fakeClient, { nick: 'bob', user: 'b', host: 'h', chan: '#linux', target: '#linux', text: 'no trigger' });
check('matchtext filters non-matching', sent.length === 0);

// query target '?'
engine.dispatch('TEXT', fakeClient, { nick: 'carol', target: 'Jawsh', text: 'hey' });
check('query event target ?', sent.some((l) => l === 'MSG carol auto-reply: I am away'));

// on JOIN + persistent %vars
sent.length = 0;
engine.dispatch('JOIN', fakeClient, { nick: 'dave', user: 'd', host: 'h', chan: '#linux', target: '#linux' });
engine.dispatch('JOIN', fakeClient, { nick: 'erin', user: 'e', host: 'h', chan: '#linux', target: '#linux' });
check('on JOIN counter', sent.some((l) => l.includes('visitor number 2')));

// on INPUT halt
const r1 = engine.dispatch('INPUT', fakeClient, { chan: '#linux', target: '#linux', text: '!secret command' });
check('on INPUT halts', r1.halted === true);
const r2 = engine.dispatch('INPUT', fakeClient, { chan: '#linux', target: '#linux', text: 'normal chat' });
check('on INPUT passes normal text', r2.halted === false);

// conditions: isin, iswm, isnum, &&, ||
const c = engine.makeCtx(fakeClient, {}, '');
check('isin', engine.evalCond('ell isin hello', c) === true);
check('!isin', engine.evalCond('xyz !isin hello', c) === true);
check('iswm', engine.evalCond('*orro* iswm morrowind', c) === true);
check('isnum range', engine.evalCond('5 isnum 1-10', c) === true);
check('&& and ||', engine.evalCond('(1 == 1) && ((2 == 3) || (4 == 4))', c) === true);
check('negation', engine.evalCond('!(1 == 2)', c) === true);
check('numeric vs string compare', engine.evalCond('10 > 9', c) === true && engine.evalCond('HELLO == hello', c) === true);

// ---------- dialogs ----------

const dlgScript = `
dialog testdlg {
  title "Test Dialog"
  size -1 -1 200 140
  text "Name:", 1, 10 10 50 10
  edit "prefill", 2, 10 22 100 12
  button "OK", 3, 10 120 40 14, ok
  button "Apply", 4, 60 120 40 14
  list 5, 120 10 70 100, sort
  combo 6, 10 40 100 40
  check "Enable", 7, 10 60 60 10
  radio "Left", 8, 10 75 40 10
  radio "Right", 9, 55 75 40 10
  box "Options", 10, 5 55 110 40
  tab "First", 11, 5 95 190 20
  tab "Second", 12
}

on *:DIALOG:testdlg:init:0: {
  did -a testdlg 5 zebra
  did -a testdlg 5 apple
  did -ra testdlg 2 hello
  did -c testdlg 7
  did -c testdlg 8
  did -c testdlg 9
  set %dlg-init done
}
on *:DIALOG:testdlg:sclick:3,4: { set %dlg-click $did $did($dname,2).text }
on *:DIALOG:testdlg:sclick:5: { set %dlg-list $did(5).sel $did(5).seltext }
on *:DIALOG:testdlg:dclick:5: { set %dlg-dclick $did(5).sel }
on *:DIALOG:testdlg:edit:2: { set %dlg-edit $devent $did(2) }
on *:DIALOG:testdlg:close:0: { set %dlg-closed yes }
`;

const dlgResult = engine.loadScript('dialogs.mrc', dlgScript);
check('dialog script loads clean', dlgResult.errors.length === 0);

// parser: table + elements
const table = engine.findDialogTable('testdlg');
check('dialog table parsed', !!table && table.title === 'Test Dialog' && table.elements.length === 12);
check('dialog size parsed', table.w === 200 && table.h === 140 && table.x === -1);
const okBtn = table.elements.find((e) => e.id === 3);
check('captioned element fields', okBtn.type === 'button' && okBtn.text === 'OK' &&
  okBtn.x === 10 && okBtn.y === 120 && okBtn.w === 40 && okBtn.h === 14 && okBtn.styles.includes('ok'));
const listEl = table.elements.find((e) => e.id === 5);
check('plain element fields', listEl.type === 'list' && listEl.x === 120 && listEl.styles.includes('sort'));
check('radios share a group', table.elements.find((e) => e.id === 8).group === table.elements.find((e) => e.id === 9).group);

// parser: on DIALOG header fields
const dlgHandlers = engine.scripts.get('dialogs.mrc').events.filter((e) => e.event === 'DIALOG');
check('on DIALOG handlers parsed', dlgHandlers.length === 6);
check('on DIALOG id list parsed', dlgHandlers.some((h) => h.dlgEvent === 'sclick' && h.dlgId === '3,4'));

// /dialog -m opens, fires init
engine.runCommand(fakeClient, '#linux', '/dialog -m testdlg testdlg');
const dctx = engine.makeCtx(fakeClient, {}, '');
check('dialog -m reaches host', dlgLog.some((m) => m.type === 'open' && m.data.name === 'testdlg' && m.data.controls.length === 12));
check('init event fired', engine.globals.get('%dlg-init') === 'done');
check('$dialog(name)', engine.evalText('$dialog(testdlg)', dctx) === 'testdlg');
check('$dialog(name).title', engine.evalText('$dialog(testdlg).title', dctx) === 'Test Dialog');
check('did -ra sets edit text', engine.evalText('$did(testdlg,2)', dctx) === 'hello');
check('did -a sorted list', engine.evalText('$did(testdlg,5,1)', dctx) === 'apple');
check('$did().lines', engine.evalText('$did(testdlg,5).lines', dctx) === '2');
check('did -c check state', engine.evalText('$did(testdlg,7).state', dctx) === '1');
check('radio group exclusivity', engine.evalText('$did(testdlg,9).state', dctx) === '1' &&
  engine.evalText('$did(testdlg,8).state', dctx) === '0');

// /did line ops + enable/visible
engine.runCommand(fakeClient, '#linux', '/did -o testdlg 5 1 apricot');
check('did -o overwrites line', engine.evalText('$did(testdlg,5,1)', dctx) === 'apricot');
engine.runCommand(fakeClient, '#linux', '/did -d testdlg 5 2');
check('did -d deletes line', engine.evalText('$did(testdlg,5).lines', dctx) === '1');
engine.runCommand(fakeClient, '#linux', '/did -c testdlg 5 1');
check('did -c selects line', engine.evalText('$did(testdlg,5).sel', dctx) === '1');
engine.runCommand(fakeClient, '#linux', '/did -b testdlg 4');
check('did -b disables', engine.evalText('$did(testdlg,4).enabled', dctx) === '$false');
engine.runCommand(fakeClient, '#linux', '/did -v testdlg 4');
check('did -b leaves visible', engine.evalText('$did(testdlg,4).visible', dctx) === '$true');
engine.runCommand(fakeClient, '#linux', '/did -u testdlg 7');
check('did -u unchecks', engine.evalText('$did(testdlg,7).state', dctx) === '0');

// renderer-side events → mirror update + event dispatch
engine.handleDialogEvent({ name: 'testdlg', event: 'edit', id: 2, state: { text: 'world' } });
check('edit event updates mirror', engine.globals.get('%dlg-edit') === 'edit world');
engine.handleDialogEvent({ name: 'testdlg', event: 'sclick', id: 5, state: { sel: 1 } });
check('list sclick event', engine.globals.get('%dlg-list') === '1 apricot');
engine.handleDialogEvent({ name: 'testdlg', event: 'dclick', id: 5, state: { sel: 1 } });
check('list dclick event', engine.globals.get('%dlg-dclick') === '1');
engine.handleDialogEvent({ name: 'testdlg', event: 'sclick', id: 4 });
check('button sclick, $did/$dname', engine.globals.get('%dlg-click') === '4 world');

// ok-style button fires sclick then closes with close event
engine.handleDialogEvent({ name: 'testdlg', event: 'sclick', id: 3 });
check('ok button sclick', engine.globals.get('%dlg-click') === '3 world');
check('ok button closes + close event', engine.globals.get('%dlg-closed') === 'yes');
check('dialog gone after close', engine.evalText('$dialog(testdlg)', dctx) === '' &&
  dlgLog.some((m) => m.type === 'close' && m.data.name === 'testdlg'));

// /dialog -t retitles, -x closes without the close event
engine.globals.delete('%dlg-closed');
engine.runCommand(fakeClient, '#linux', '/dialog -m testdlg');
engine.runCommand(fakeClient, '#linux', '/dialog -t testdlg New Title');
check('dialog -t retitles', engine.evalText('$dialog(testdlg).title', dctx) === 'New Title');
engine.runCommand(fakeClient, '#linux', '/dialog -x testdlg');
check('dialog -x closes silently', !engine.globals.has('%dlg-closed') &&
  engine.evalText('$dialog(testdlg)', dctx) === '');

// timers
engine.runCommand(fakeClient, '#linux', '/timertest 1 0.1 echo -a timer fired');
setTimeout(() => {
  check('timer fired once', echoed.some((l) => l.includes('timer fired')));
  check('timer cleaned up', engine.timers.size === 0);

  // $nick(#chan,N)
  const c2 = engine.makeCtx(fakeClient, {}, '');
  check('$nick(#,0) count', engine.evalText('$nick(#linux,0)', c2) === '3');
  check('$nick(#,2)', engine.evalText('$nick(#linux,2)', c2) === 'alice');
  check('$gettok range', engine.evalText('$gettok(a b c d,2-3,32)', c2) === 'b c');
  check('$duration', engine.evalText('$duration(3661)', c2) === '1hr 1min 1sec');
  check('$str', engine.evalText('$str(ab,3)', c2) === 'ababab');
  check('$+()', engine.evalText('$+(a,b,c)', c2) === 'abc');

  // ---- Phase 4: hash tables ----
  engine.execCommand('/hmake colors', c2);
  engine.execCommand('/hadd colors sky blue', c2);
  engine.execCommand('/hadd colors grass green', c2);
  engine.execCommand('/hadd -m10 colors sun yellow', c2);
  check('$hget item lookup', engine.evalText('$hget(colors,grass)', c2) === 'green');
  check('$hget -m switch ignored', engine.evalText('$hget(colors,sun)', c2) === 'yellow');
  check('$hget(name,0) count', engine.evalText('$hget(colors,0)', c2) === '3');
  check('$hget(name,N).item', engine.evalText('$hget(colors,1).item', c2) === 'sky');
  check('$hget(name,N).data', engine.evalText('$hget(colors,2).data', c2) === 'green');
  engine.execCommand('/hdel colors sky', c2);
  check('/hdel removes item', engine.evalText('$hget(colors,sky)', c2) === '' && engine.evalText('$hget(colors,0)', c2) === '2');
  check('$hfind wildcard item', engine.evalText('$hfind(colors,gr*,1,w).item', c2) === 'grass');
  check('$hfind count', engine.evalText('$hfind(colors,*,0,w)', c2) === '2');
  check('$hfind by data (W)', engine.evalText('$hfind(colors,yellow,1,W)', c2) === 'sun');
  engine.execCommand('/hsave colors colors.hsh', c2);
  engine.execCommand('/hfree colors', c2);
  check('/hfree clears table', engine.evalText('$hget(colors,0)', c2) === '');
  engine.execCommand('/hload colors colors.hsh', c2);
  check('/hload round-trips', engine.evalText('$hget(colors,grass)', c2) === 'green' && engine.evalText('$hget(colors,0)', c2) === '2');

  // ---- Phase 4: file I/O ----
  engine.execCommand('/write notes.txt first line', c2);
  engine.execCommand('/write notes.txt second line', c2);
  engine.execCommand('/write notes.txt third apple', c2);
  check('$lines counts', engine.evalText('$lines(notes.txt)', c2) === '3');
  check('$read line N', engine.evalText('$read(notes.txt,2)', c2) === 'second line');
  check('$read wildcard search', engine.evalText('$read(notes.txt,w,*apple*)', c2) === 'third apple');
  check('$read plain search', engine.evalText('$read(notes.txt,s,first)', c2) === 'first line');
  check('$isfile true', engine.evalText('$isfile(notes.txt)', c2) === '$true');
  check('$isfile false', engine.evalText('$isfile(nope.txt)', c2) === '$false');
  engine.execCommand('/write -c notes.txt only line', c2);
  check('/write -c clears', engine.evalText('$lines(notes.txt)', c2) === '1' && engine.evalText('$read(notes.txt,1)', c2) === 'only line');
  engine.execCommand('/remove notes.txt', c2);
  check('/remove deletes', engine.evalText('$isfile(notes.txt)', c2) === '$false');
  engine.execCommand('/writeini conf.ini User nick Jawsh', c2);
  engine.execCommand('/writeini conf.ini User quit see ya', c2);
  check('$readini reads value', engine.evalText('$readini(conf.ini,User,nick)', c2) === 'Jawsh');
  check('$readini multi-word value', engine.evalText('$readini(conf.ini,User,quit)', c2) === 'see ya');
  check('$readini missing item', engine.evalText('$readini(conf.ini,User,nope)', c2) === '');

  // ---- real-script compat additions ($nopath $deltok $mask $lof /rename) ----
  check('$nopath windows', engine.evalText('$nopath(C:\\a\\b\\file.mkv)', c2) === 'file.mkv');
  check('$nopath unix', engine.evalText('$nopath(/x/y/f.txt)', c2) === 'f.txt');
  check('$deltok single', engine.evalText('$deltok(a.b.c.d,2,46)', c2) === 'a.c.d');
  check('$deltok range', engine.evalText('$deltok(a b c d e,2-3,32)', c2) === 'a d e');
  check('$mask type2', engine.evalText('$mask(bob!~u@a.b.com,2)', c2) === '*!*@a.b.com');
  check('$mask type4', engine.evalText('$mask(bob!~u@a.b.com,4)', c2) === '*!*@*.b.com');
  engine.execCommand('/write sz.txt hello', c2);
  check('$lof file size', engine.evalText('$lof(sz.txt)', c2) === '5');
  engine.execCommand('/rename sz.txt sz2.txt', c2);
  check('/rename moves file', engine.evalText('$isfile(sz.txt)', c2) === '$false' && engine.evalText('$isfile(sz2.txt)', c2) === '$true');

  // ---- Phase 5: DCC parsing/encoding ----
  const dcc = require('../src/main/irc/dcc');
  check('ipToInt/intToIp round-trip', dcc.intToIp(dcc.ipToInt('192.168.1.5')) === '192.168.1.5');
  check('ipToInt 127.0.0.1', dcc.ipToInt('127.0.0.1') === 2130706433);
  const offer = dcc.parseDccCtcp('SEND "my file.txt" ' + dcc.ipToInt('10.0.0.2') + ' 5000 12345');
  check('parse DCC SEND', offer && offer.type === 'send' && offer.filename === 'my file.txt' && offer.ip === '10.0.0.2' && offer.port === 5000 && offer.size === 12345);
  const chatOffer = dcc.parseDccCtcp('CHAT chat ' + dcc.ipToInt('10.0.0.2') + ' 6000');
  check('parse DCC CHAT', chatOffer && chatOffer.type === 'chat' && chatOffer.ip === '10.0.0.2' && chatOffer.port === 6000);
  check('cleanFilename strips path', dcc.cleanFilename('../../etc/passwd') === 'passwd');
  check('parse rejects junk', dcc.parseDccCtcp('SEND onlyname') === null);

  // ---- inline if/else event & alias bodies (mIRC single-line form) ----
  const inlineRes = engine.loadScript('inline.mrc',
    'on *:TEXT:flip*:#:if ( $2 == heads ) { msg # heads it is } | else { msg # tails }\n' +
    'alias -l dub if ( $1 > 0 ) { return $calc($1 * 2) } | else { return 0 }');
  check('bare # resolves to current channel', engine.evalText('#', engine.makeCtx(fakeClient, { chan: '#linux' }, '')) === '#linux');
  check('inline if/else parses without errors', inlineRes.errors.length === 0);
  check('inline event + alias counted', inlineRes.events === 1 && inlineRes.aliases === 1);
  sent.length = 0;
  engine.dispatch('TEXT', fakeClient, { nick: 'x', chan: '#linux', target: '#linux', text: 'flip heads' });
  check('inline if branch runs', sent.some((l) => l === 'MSG #linux heads it is'));
  sent.length = 0;
  engine.dispatch('TEXT', fakeClient, { nick: 'x', chan: '#linux', target: '#linux', text: 'flip tails' });
  check('inline else branch runs', sent.some((l) => l === 'MSG #linux tails'));
  check('inline alias body returns', engine.evalText('$dub(5)', c2) === '10');
  engine.unloadScript('inline.mrc');

  // ---- popups / menu parsing (dot-nesting + piped commands) ----
  engine.loadScript('menus.mrc',
    'menu nicklist {\n' +
    '  Whois:whois $$1\n' +
    '  -\n' +
    '  Control\n' +
    '  .Op:mode $chan +o $$1\n' +
    '  .Kickban:mode $chan +b $$1 | kick $chan $$1\n' +
    '}');
  const menuCtx = engine.makeCtx(fakeClient, { chan: '#linux', target: '#linux', nick: 'bob' }, 'bob');
  const menuItems = engine.buildMenu('nicklist', menuCtx);
  check('menu top items + separator', menuItems[0].label === 'Whois' && menuItems[1] === null);
  const ctrl = menuItems.find((i) => i && i.submenu);
  check('menu dot-nesting builds submenu', !!ctrl && ctrl.label === 'Control' && ctrl.submenu.length === 2);
  check('menu $chan/$1 resolve', ctrl.submenu[0].label === 'Op' && ctrl.submenu[0].command === 'mode $chan +o $$1');
  sent.length = 0;
  engine.runMenuCommand(ctrl.submenu[1].command, menuCtx);
  check('menu piped command runs both parts', sent.includes('RAW MODE #linux +b bob') && sent.includes('RAW KICK #linux bob'));
  engine.unloadScript('menus.mrc');

  // comma-separated menu types (menu nicklist,channel) apply to each type
  engine.loadScript('mc.mrc', 'menu nicklist,channel {\n  Ping:ctcp $$1 PING\n}');
  check('comma menu -> nicklist', engine.buildMenu('nicklist', engine.makeCtx(fakeClient, { chan: '#linux', nick: 'bob' }, 'bob')).filter(Boolean).some((i) => i.label === 'Ping'));
  check('comma menu -> channel', engine.buildMenu('channel', engine.makeCtx(fakeClient, { chan: '#linux' }, '#linux')).filter(Boolean).some((i) => i.label === 'Ping'));
  engine.unloadScript('mc.mrc');

  // multi-line { } menu command joins into one item
  const { parseMenu } = require('../src/main/msl/script-parser');
  const mlt = parseMenu('Do it:if (%x == off) {\n  echo hi\n} | else {\n  echo bye\n}\nOther:echo z');
  check('multi-line menu command merges', mlt.length === 2 && mlt[0].label === 'Do it'
    && mlt[0].command.includes('echo hi') && mlt[0].command.includes('echo bye') && mlt[1].label === 'Other');

  // ---- command robustness: swallow unimplemented UI cmds, honor . prefix ----
  engine.loadScript('flood.mrc', 'on *:TEXT:*boom*:#:{ .disable #g | auser x | sockopen a b 1 | dll x y }');
  sent.length = 0;
  engine.dispatch('TEXT', fakeClient, { nick: 'x', chan: '#linux', target: '#linux', text: 'boom' });
  check('unimplemented UI cmds not sent to server', sent.length === 0);
  engine.unloadScript('flood.mrc');
  sent.length = 0;
  engine.runCommand(fakeClient, '#linux', '/.msg bob hey');   // silent prefix routes to msg
  check('. silent prefix routes command', sent.includes('MSG bob hey'));
  sent.length = 0;
  engine.runCommand(fakeClient, '#linux', '/whowas someone');  // user-typed unknown still passes through
  check('user-typed unknown still sent raw', sent.includes('RAW whowas someone'));

  // ---- custom @windows ----
  engine.runCommand(fakeClient, null, '/window -al @W 0 0 200 200');
  engine.runCommand(fakeClient, null, '/aline @W [DIR] movies');
  engine.runCommand(fakeClient, null, '/aline @W [FILE] a.mkv');
  engine.runCommand(fakeClient, null, '/aline @W [FILE] b.mp3');
  check('$window exists', engine.evalText('$window(@W)', c2) === '@W' && engine.evalText('$window(@nope)', c2) === '');
  check('$line count + Nth', engine.evalText('$line(@W,0)', c2) === '3' && engine.evalText('$line(@W,2)', c2) === '[FILE] a.mkv');
  check('$fline match', engine.evalText('$fline(@W,*b.mp3*,1)', c2) === '3');
  engine.runCommand(fakeClient, null, '/iline @W 1 [BACK] ..');
  check('/iline inserts', engine.evalText('$line(@W,1)', c2) === '[BACK] ..' && engine.evalText('$line(@W,0)', c2) === '4');
  engine.runCommand(fakeClient, null, '/rline @W 2 [DIR] shows');
  check('/rline replaces', engine.evalText('$line(@W,2)', c2) === '[DIR] shows');
  engine.runCommand(fakeClient, null, '/sline @W 3');
  check('$sline text + .ln', engine.evalText('$sline(@W,1)', c2) === '[FILE] a.mkv' && engine.evalText('$sline(@W,1).ln', c2) === '3');
  engine.runCommand(fakeClient, null, '/dline @W 1');
  check('/dline removes', engine.evalText('$line(@W,0)', c2) === '3' && engine.evalText('$line(@W,1)', c2) === '[DIR] shows');
  engine.runCommand(fakeClient, null, '/titlebar @W 3 files here');
  check('/titlebar sets title', engine.evalText('$window(@W).title', c2) === '3 files here');
  engine.runCommand(fakeClient, null, '/clear @W');
  check('/clear empties window', engine.evalText('$line(@W,0)', c2) === '0');

  // ---- /tokenize sets $1-$N ----
  const tkCtx = engine.makeCtx(fakeClient, {}, '');
  engine.execCommand('/tokenize 32 alpha beta gamma', tkCtx);
  check('/tokenize 32 (space) fills $N', engine.evalText('$1', tkCtx) === 'alpha'
    && engine.evalText('$2', tkCtx) === 'beta' && engine.evalText('$0', tkCtx) === '3'
    && engine.evalText('$2-', tkCtx) === 'beta gamma');
  engine.execCommand('/tokenize 44 one,two,three', tkCtx);
  check('/tokenize 44 (comma) fills $N', engine.evalText('$1', tkCtx) === 'one'
    && engine.evalText('$3', tkCtx) === 'three' && engine.evalText('$0', tkCtx) === '3');

  // ---- $v1 / $v2 = operands of last if-comparison ----
  engine.loadScript('vtest.mrc',
    'alias -l vt {\n  if ( $1 > 3 ) { echo -a big $v1 gt $v2 }\n  if ( abc isin $2 ) { echo -a in $v1 of $v2 }\n}');
  echoed.length = 0;
  engine.runCommand(fakeClient, '#linux', '/vt 5 xabcy');
  check('$v1/$v2 numeric compare', echoed.some((l) => l === '[#linux] big 5 gt 3'));
  check('$v1/$v2 isin compare', echoed.some((l) => l === '[#linux] in abc of xabcy'));
  engine.unloadScript('vtest.mrc');

  // ---- raw (server-numeric) events ----
  const rawRes = engine.loadScript('raw.mrc',
    'raw 352:*:{ echo -a WHO $2 nick $6 }\nraw 001,002:*:{ echo -a connected }');
  check('raw events parse cleanly', rawRes.errors.length === 0 && rawRes.events === 2);
  echoed.length = 0;
  engine.dispatch('RAW', fakeClient, { numeric: '352', text: 'me #linux user host serv Jawsh H :0 real' }, '#linux');
  check('raw 352 fires with $N tokens', echoed.some((l) => l === '[#linux] WHO #linux nick Jawsh'));  // $6 = nick in WHO reply
  echoed.length = 0;
  engine.dispatch('RAW', fakeClient, { numeric: '315', text: 'me #linux :End of WHO' }, '#linux');
  check('raw numeric gate blocks non-matching', echoed.length === 0);
  echoed.length = 0;
  engine.dispatch('RAW', fakeClient, { numeric: '002', text: 'me :your host is' }, '#linux');
  check('raw multi-numeric list matches', echoed.some((l) => l === '[#linux] connected'));
  engine.unloadScript('raw.mrc');

  // ---- dialog scroll + menu-bar directives ----
  const { parseScript } = require('../src/main/msl/script-parser');
  const dr = parseScript(
    'dialog dtest {\n  scroll "", 5, 10 10 100 8\n  menu "File", 20\n  item "Open", 21, 20\n'
    + '  tab "Styles" 22, 0 0 50 8\n  text "Hi", 1, 10 30 100 8\n}', 'dtest.mrc');
  check('dialog scroll/menu/item parse cleanly', dr.errors.length === 0);
  const dtEls = dr.dialogs.get('dtest').elements.map((e) => e.type);
  check('dialog scroll kept, menu/item dropped', dtEls.join(',') === 'scroll,tab,text');
  check('tab space-separated id recovered', dr.dialogs.get('dtest').elements.find((e) => e.type === 'tab').id === 22);

  // literal braces inside a quoted caption must not close the dialog block early
  const brace = parseScript(
    'dialog btest {\n  text "unload C}{$ version?", 1, 0 0 100 8\n  button "Yes", 2, 0 10 40 12, ok\n}', 'b.mrc');
  check('brace-in-caption does not truncate block', brace.errors.length === 0
    && brace.dialogs.get('btest').elements.length === 2
    && brace.dialogs.get('btest').elements[0].text === 'unload C}{$ version?');

  // stray label / non-element line inside a dialog is ignored (not an error)
  const stray = parseScript('dialog stest {\n  \'A-B\n  text "hi", 1, 0 0 40 8\n}', 's.mrc');
  check('stray dialog label ignored', stray.errors.length === 0
    && stray.dialogs.get('stest').elements.length === 1);

  // empty on-event level (`on :JOIN:`) is tolerated and treated as *
  const lvl = engine.loadScript('lvl.mrc', 'on :JOIN:#:{ echo -a joined }');
  check('empty on-level parses as event', lvl.errors.length === 0 && lvl.events === 1);
  echoed.length = 0;
  engine.dispatch('JOIN', fakeClient, { nick: 'z', chan: '#linux', target: '#linux' }, '#linux');
  check('empty-level event still fires', echoed.some((l) => l === '[#linux] joined'));
  engine.unloadScript('lvl.mrc');

  // ---- Phase C1: utility identifiers ----
  const cc = engine.makeCtx(fakeClient, {}, '');
  const V = (e) => engine.evalText(e, cc);
  // colours
  check('$rgb(r,g,b) packs', V('$rgb(255,128,0)') === '33023');
  check('$rgb(N) unpacks', V('$rgb(33023)') === '255 128 0');
  check('$color(name)->index', V('$color(red)') === '4' && V('$colour(blue)') === '2');
  check('$color(N)->name', V('$color(4)') === 'red');
  // quoting + path parts
  check('$qt adds quotes only w/ space', V('$qt(a b)') === '"a b"' && V('$qt(ab)') === 'ab');
  check('$noqt strips quotes', V('$noqt("a b")') === 'a b');
  check('$nofile returns path part', V('$nofile(/x/y/z.txt)') === '/x/y/');
  check('$shortfn/$longfn identity', V('$shortfn(/a/b)') === '/a/b' && V('$longfn(/a/b)') === '/a/b');
  // filesystem (fixtures under the engine data dir `tmp`)
  fs.mkdirSync(path.join(tmp, 'c1sub'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'c1a.txt'), 'hello');
  fs.writeFileSync(path.join(tmp, 'c1sub', 'c1b.txt'), 'world!');
  fs.writeFileSync(path.join(tmp, 'c1.ini'), '[Main]\nnick=Jawsh\nport=6667\n[Extra]\nx=1\n');
  check('$isdir true/false', V('$isdir(c1sub)') === '$true' && V('$isdir(c1a.txt)') === '$false');
  check('$findfile recursive count', V(`$findfile(${tmp},c1*.txt,0)`) === '2');
  check('$findfile Nth match', V(`$findfile(${tmp},c1a.txt,1)`).endsWith('c1a.txt'));
  check('$finddir count', V(`$finddir(${tmp},c1sub,0)`) === '1');
  check('$file(name).size', V('$file(c1a.txt).size') === '5');
  check('$file existence', V('$file(c1a.txt)') === 'c1a.txt' && V('$file(nope.xyz)') === '');
  // ini enumeration
  check('$ini section count/name', V('$ini(c1.ini,0)') === '2' && V('$ini(c1.ini,1)') === 'Main');
  check('$ini item count/name', V('$ini(c1.ini,Main,0)') === '2' && V('$ini(c1.ini,Main,1)') === 'nick');
  check('$ini item lookup N', V('$ini(c1.ini,Main,port)') === '2');
  // $script + $input stub
  check('$script count + Nth', /^\d+$/.test(V('$script(0)')) && V('$script(0)') !== '0');
  check('$input stub resolves empty', V('$input(prompt me)') === '');

  if (errors.length) console.log('\nScript errors:', errors);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}, 400);

echoed.length = 0;
engine.execCommand('/testRegex', ctx);
check('regex functions', 
  echoed.length === 5 && 
  echoed[0] === '[#linux] Count: 2' &&
  echoed[1] === '[#linux] First: o' &&
  echoed[2] === '[#linux] Second: o' &&
  echoed[3] === '[#linux] SubCount: 1' &&
  echoed[4] === '[#linux] SubRes: abZde'
);

echoed.length = 0;
engine.execCommand('/testGoto', ctx);
check('goto jumps', 
  echoed.length === 1 && 
  echoed[0] === '[#linux] Done: 3'
);

