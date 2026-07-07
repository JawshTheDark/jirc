'use strict';
// mSL custom sockets (/sockopen, /sockread, on SOCKREAD, $sock …).
// Runs in the main process on Node net/tls. The manager owns a name->socket map
// and dispatches SOCK* events back into the engine (mirrors the raw/line wiring).
//
// Text (line) mode is implemented now; binary &bvar mode arrives with Phase C3.
const net = require('net');
const tls = require('tls');

class SocketManager {
  constructor(engine) {
    this.engine = engine;
    this.socks = new Map(); // lowername -> entry
    this.lastBr = 0;        // $sockbr — bytes read by the most recent /sockread
  }

  _key(name) { return String(name || '').toLowerCase(); }
  get(name) { return this.socks.get(this._key(name)) || null; }

  // Ask the host whether a connection is permitted (SSRF guard lives in main.js).
  _allowed(host, port, opts) {
    const fn = this.engine.host && this.engine.host.socketAllowed;
    if (typeof fn !== 'function') return true; // permissive when unguarded (tests)
    try { return !!fn(String(host), parseInt(port, 10) || 0, opts || {}); }
    catch (_) { return false; }
  }

  _fire(event, name, extra) {
    try { this.engine.dispatchSocket(event, name, extra || {}); }
    catch (e) { this.engine.host.scriptError(`on ${event} (${name}): ${e.message}`); }
  }

  /** /sockopen [-e] name host port */
  open(name, host, port, ssl) {
    const key = this._key(name);
    if (!name || this.socks.has(key)) return;
    if (!this._allowed(host, port, { ssl: !!ssl })) {
      const entry = { name, host, port, status: 'error', err: 'connection blocked', mark: '',
        rbuf: Buffer.alloc(0), sock: null };
      this.socks.set(key, entry);
      this._fire('SOCKOPEN', name, { sockerr: 1 });
      return;
    }
    const entry = { name, host, port, status: 'connecting', err: '', mark: '',
      rbuf: Buffer.alloc(0), sent: 0, received: 0, sock: null, listener: false };
    this.socks.set(key, entry);
    const onConnect = () => { entry.status = 'active'; this._fire('SOCKOPEN', name, { sockerr: 0 }); };
    let sock;
    try {
      if (ssl) sock = tls.connect({ host, port: parseInt(port, 10), servername: host, rejectUnauthorized: false }, onConnect);
      else sock = net.connect({ host, port: parseInt(port, 10) }, onConnect);
    } catch (e) {
      entry.status = 'error'; entry.err = e.message;
      this._fire('SOCKOPEN', name, { sockerr: 1 });
      return;
    }
    entry.sock = sock;
    this._wire(entry);
  }

  // Attach the data/error/close handlers common to connected sockets.
  _wire(entry) {
    const { sock } = entry;
    sock.on('data', (chunk) => {
      entry.received += chunk.length;
      entry.rbuf = Buffer.concat([entry.rbuf, chunk]);
      this._fire('SOCKREAD', entry.name, {});
    });
    sock.on('error', (e) => { entry.status = 'error'; entry.err = e.message || 'error'; });
    sock.on('close', () => {
      // only fire SOCKCLOSE once, and keep the entry briefly so the handler can read $sock().
      if (entry.status !== 'closed') {
        entry.status = 'closed';
        this._fire('SOCKCLOSE', entry.name, { sockerr: entry.err ? 1 : 0 });
      }
      this.socks.delete(this._key(entry.name));
    });
  }

  /** /socklisten name [port] */
  listen(name, port) {
    const key = this._key(name);
    if (!name || this.socks.has(key)) return;
    if (!this._allowed('0.0.0.0', port, { listen: true })) return;
    const entry = { name, host: '', port, status: 'listening', err: '', mark: '',
      rbuf: Buffer.alloc(0), sock: null, server: null, listener: true, pending: null };
    const server = net.createServer((conn) => {
      entry.pending = conn; // one at a time; /sockaccept binds it to a new named sock
      this._fire('SOCKLISTEN', name, {});
    });
    server.on('error', (e) => { entry.status = 'error'; entry.err = e.message; });
    try { server.listen(parseInt(port, 10) || 0); } catch (e) { entry.status = 'error'; entry.err = e.message; return; }
    entry.server = server;
    this.socks.set(key, entry);
  }

  /** /sockaccept name — bind the pending inbound connection of a listening socket to `name` */
  accept(name) {
    // find a listening socket with a pending connection
    for (const src of this.socks.values()) {
      if (src.listener && src.pending) {
        const conn = src.pending; src.pending = null;
        const key = this._key(name);
        const entry = { name, host: conn.remoteAddress || '', port: conn.remotePort || 0,
          status: 'active', err: '', mark: '', rbuf: Buffer.alloc(0), sent: 0, received: 0, sock: conn, listener: false };
        this.socks.set(key, entry);
        this._wire(entry);
        this._fire('SOCKOPEN', name, { sockerr: 0 });
        return;
      }
    }
  }

  /** /sockwrite [-n] name text  → returns bytes queued */
  write(name, text, addCRLF) {
    const entry = this.get(name);
    if (!entry || !entry.sock) return 0;
    let data = String(text);
    if (addCRLF) data += '\r\n';
    const buf = Buffer.from(data, 'binary');
    try { entry.sock.write(buf); entry.sent += buf.length; } catch (_) { return 0; }
    return buf.length;
  }

  /**
   * /sockread %var (line mode): pull the next CRLF-terminated line from the buffer.
   * Sets $sockbr to the bytes consumed (0 if no complete line is buffered yet).
   * With force, returns whatever is buffered even without a terminator.
   * Returns the line string (or '' if nothing read).
   */
  readLine(name, force) {
    const entry = this.get(name);
    this.lastBr = 0;
    if (!entry) return '';
    const nl = entry.rbuf.indexOf(0x0a);
    if (nl === -1) {
      if (force && entry.rbuf.length) {
        const line = entry.rbuf.toString('binary');
        this.lastBr = entry.rbuf.length;
        entry.rbuf = Buffer.alloc(0);
        return line.replace(/\r$/, '');
      }
      return '';
    }
    const raw = entry.rbuf.slice(0, nl + 1);
    entry.rbuf = entry.rbuf.slice(nl + 1);
    this.lastBr = raw.length;
    return raw.toString('binary').replace(/\r?\n$/, '');
  }

  mark(name, text) { const e = this.get(name); if (e) e.mark = String(text ?? ''); }

  rename(oldName, newName) {
    const e = this.get(oldName);
    if (!e) return;
    this.socks.delete(this._key(oldName));
    e.name = newName;
    this.socks.set(this._key(newName), e);
  }

  pause(name) { const e = this.get(name); if (e && e.sock) { try { e.sock.pause(); } catch (_) {} } }
  resume(name) { const e = this.get(name); if (e && e.sock) { try { e.sock.resume(); } catch (_) {} } }

  close(name) {
    const e = this.get(name);
    if (!e) return;
    try { if (e.sock) e.sock.destroy(); } catch (_) {}
    try { if (e.server) e.server.close(); } catch (_) {}
    this.socks.delete(this._key(name));
  }

  closeAll() { for (const name of [...this.socks.keys()]) this.close(name); }

  // ---- $sock() support ----
  // $sock(name).prop / $sock(name) exists · $sock(wild,N) Nth match · $sock(0)/$sock(wild,0) count
  info(nameOrWild, sel, prop) {
    // enumeration form: second arg is numeric
    if (sel !== undefined && sel !== '' && /^\d+$/.test(String(sel).trim())) {
      const matches = this._match(nameOrWild);
      const n = parseInt(sel, 10);
      if (n === 0) return String(matches.length);
      const e = matches[n - 1];
      return e ? this._prop(e, prop) : '';
    }
    // single form: name (may be a wildcard → first match)
    const e = /[*?]/.test(String(nameOrWild)) ? this._match(nameOrWild)[0] : this.get(nameOrWild);
    if (!e) return '';
    if (!prop) return e.name; // bare $sock(name) → the name if it exists
    return this._prop(e, prop);
  }

  _match(wild) {
    const rx = new RegExp('^' + String(wild || '*')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
    return [...this.socks.values()].filter((e) => rx.test(e.name));
  }

  _prop(e, prop) {
    switch ((prop || '').toLowerCase()) {
      case '': case 'name': return e.name;
      case 'ip': case 'saddr': return String(e.host || '');
      case 'port': case 'sport': return String(e.port || '');
      case 'status': return e.status || '';
      case 'mark': return e.mark || '';
      case 'sq': return String(e.sock && e.sock.writableLength || 0); // send queue
      case 'rq': return String(e.rbuf ? e.rbuf.length : 0);            // receive queue
      case 'sent': return String(e.sent || 0);
      case 'rcvd': case 'received': return String(e.received || 0);
      case 'ls': return e.listener ? '$true' : '$false';
      default: return '';
    }
  }
}

module.exports = { SocketManager };
