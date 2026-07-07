'use strict';
const net = require('net');
const tls = require('tls');

/**
 * Bouncer network discovery. Connects with "PASS user:password" (no network).
 * lurker replies to multi-network accounts with "464 ... Available: net1, net2";
 * a 001 welcome means the bouncer auto-selected a single network.
 * Resolves {networks: [...]} | {single: true} | {error: text} — never rejects.
 */
function bouncerProbe(opts) {
  return new Promise((resolve) => {
    let finished = false;
    let sock = null;
    const done = (r) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch (_) {}
      resolve(r);
    };
    const timer = setTimeout(() => done({ error: 'Timed out waiting for bouncer reply' }), 8000);
    const onConnect = () => {
      sock.write(`PASS ${opts.username}:${opts.password}\r\nNICK jirc_probe\r\nUSER jirc 0 * :jIRC network probe\r\n`);
    };
    try {
      sock = opts.tls
        ? tls.connect({ host: opts.host, port: opts.port, rejectUnauthorized: false }, onConnect)
        : net.connect({ host: opts.host, port: opts.port }, onConnect);
    } catch (e) { return done({ error: e.message }); }
    sock.setEncoding('utf8');
    sock.on('error', (e) => done({ error: e.message }));
    sock.on('close', () => done({ error: 'Connection closed by bouncer (check username/password)' }));
    let buf = '';
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        if (/^PING/i.test(line)) { sock.write(`PONG :${line.split(':').pop()}\r\n`); continue; }
        const avail = line.match(/Available:\s*(.+?)\s*$/i);
        if (avail) return done({ networks: avail[1].split(',').map((s) => s.trim()).filter(Boolean) });
        if (/^\S+\s+001\s/.test(line) || /^001\s/.test(line)) {
          try { sock.write('QUIT :probe\r\n'); } catch (_) {}
          return done({ single: true });
        }
        if (/\s464\s|^ERROR/i.test(line)) {
          const t = line.indexOf(' :');
          return done({ error: t !== -1 ? line.slice(t + 2) : line });
        }
      }
    });
  });
}

module.exports = { bouncerProbe };
