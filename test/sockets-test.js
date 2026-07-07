'use strict';
// Phase C2 custom sockets — async integration tests against loopback servers.
const os = require('os');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { MslEngine } = require('../src/main/msl/engine');

let pass = 0, fail = 0;
const check = (desc, cond) => {
  if (cond) { pass++; console.log(`  ok: ${desc}`); }
  else { fail++; console.log(`FAIL: ${desc}`); }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function newEngine() {
  const out = [];
  const eng = new MslEngine({
    echo: (e) => out.push(e.text),
    scriptError: (t) => out.push('ERR:' + t),
    getActiveTarget: () => null,
  }, fs.mkdtempSync(path.join(os.tmpdir(), 'c2-')));
  return { eng, out };
}

async function testClient() {
  const { eng, out } = newEngine();
  // echo server: greets, then PONGs any PING
  const server = net.createServer((c) => {
    c.write('HELLO\r\n');
    c.on('data', (d) => { if (/PING/.test(d.toString())) c.write('PONG world\r\n'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  eng.loadScript('bot.mrc', `
on *:SOCKOPEN:cbot:{
  echo -a OPEN $sockerr $sock(cbot).status
  sockwrite -n cbot PING
}
on *:SOCKREAD:cbot:{
  var %line
  sockread %line
  echo -a READ $sockbr : %line : $sockname
}
on *:SOCKCLOSE:cbot:{ echo -a CLOSED }
`);
  const events = [...eng.scripts.values()][0].events;
  check('SOCK events parse (name as matchtext)',
    events.length === 3 && events[0].event === 'SOCKOPEN' && events[0].matchtext === 'cbot');

  eng.runCommand(null, null, `/sockopen cbot 127.0.0.1 ${port}`);
  await wait(300);

  check('SOCKOPEN fired, $sockerr=0, status active', out.includes('OPEN 0 active'));
  check('SOCKREAD drains greeting (HELLO, $sockbr=7)', out.includes('READ 7 : HELLO : cbot'));
  check('SOCKREAD sees echoed reply', out.some((l) => l === 'READ 12 : PONG world : cbot'));
  check('$sock enumeration count', eng.evalText('$sock(*,0)', eng.makeCtx(null, {}, '')) === '1');
  check('$sock(name).ip resolves', eng.evalText('$sock(cbot).ip', eng.makeCtx(null, {}, '')) === '127.0.0.1');

  eng.runCommand(null, null, '/sockclose cbot');
  check('/sockclose removes the socket', eng.evalText('$sock(cbot)', eng.makeCtx(null, {}, '')) === '');
  server.close();
}

async function testListenAccept() {
  const { eng, out } = newEngine();
  eng.loadScript('srv.mrc', `
on *:SOCKLISTEN:lsnr:{ sockaccept incoming }
on *:SOCKOPEN:incoming:{ echo -a ACCEPTED }
on *:SOCKREAD:incoming:{ var %l | sockread %l | echo -a GOT %l | sockwrite -n incoming reply }
`);
  eng.runCommand(null, null, '/socklisten lsnr 0');
  await wait(50);
  const port = eng.sockets.get('lsnr').server.address().port;
  check('/socklisten opens a server port', port > 0);

  // external client connects and sends a line
  const cli = net.connect({ host: '127.0.0.1', port });
  const got = [];
  cli.on('data', (d) => got.push(d.toString()));
  await wait(50);
  cli.write('hey there\r\n');
  await wait(150);

  check('SOCKLISTEN → /sockaccept binds inbound (ACCEPTED)', out.includes('ACCEPTED'));
  check('accepted socket reads client line', out.includes('GOT hey there'));
  check('accepted socket can write back', got.join('').includes('reply'));
  cli.destroy();
  eng.runCommand(null, null, '/sockclose lsnr');
  eng.runCommand(null, null, '/sockclose incoming');
}

async function testBlocked() {
  // host policy that denies everything → SOCKOPEN fires with $sockerr=1, no connection
  const out = [];
  const eng = new MslEngine({
    echo: (e) => out.push(e.text), scriptError: (t) => out.push('ERR:' + t),
    getActiveTarget: () => null, socketAllowed: () => false,
  }, fs.mkdtempSync(path.join(os.tmpdir(), 'c2b-')));
  eng.loadScript('b.mrc', 'on *:SOCKOPEN:x:{ echo -a BLOCKED $sockerr }');
  eng.runCommand(null, null, '/sockopen x 10.0.0.1 9999');
  await wait(50);
  check('socketAllowed=false blocks connect, $sockerr=1', out.includes('BLOCKED 1'));
  check('blocked socket has error status', eng.evalText('$sock(x).status', eng.makeCtx(null, {}, '')) === 'error');
}

(async () => {
  console.log('=== Phase C2 socket tests ===');
  await testClient();
  await testListenAccept();
  await testBlocked();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
