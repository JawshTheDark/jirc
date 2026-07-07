'use strict';
// DCC (Direct Client-to-Client) file transfers over TCP.
//   SEND: we listen, peer connects, we stream the file; peer sends 4-byte
//         big-endian acks of total-bytes-received. Transfer ends at EOF/ack.
//   GET : peer offered a SEND; we connect to their ip:port and download,
//         acking each chunk with the running byte count.
// IPs in the CTCP handshake are 32-bit unsigned integers (network order).

const net = require('net');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

function ipToInt(ip) {
  const parts = String(ip).split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => isNaN(n) || n < 0 || n > 255)) return 0;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function intToIp(int) {
  const n = Number(int) >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

// mIRC quotes filenames with spaces in double quotes; unwrap for storage.
function cleanFilename(name) {
  let f = String(name || '').trim();
  if (f.startsWith('"') && f.endsWith('"')) f = f.slice(1, -1);
  return path.basename(f.replace(/\\/g, '/'));  // strip any path components (security)
}

// Parse the argument portion of a `DCC ...` CTCP (already stripped of \x01 and "DCC ").
// Returns {type:'send', filename, ip, port, size} | {type:'chat', ip, port} | null
function parseDccCtcp(arg) {
  const toks = tokenizeDcc(arg);
  const type = (toks[0] || '').toLowerCase();
  if (type === 'send' && toks.length >= 4) {
    // DCC SEND <filename> <ip-int> <port> <size> [token]
    const port = parseInt(toks[toks.length - 2], 10);
    const size = parseInt(toks[toks.length - 1], 10);
    const ipInt = toks[toks.length - 3];
    const filename = toks.slice(1, toks.length - 3).join(' ');
    return { type: 'send', filename: cleanFilename(filename), ip: intToIp(ipInt), port, size: size || 0 };
  }
  if (type === 'chat' && toks.length >= 4) {
    // DCC CHAT chat <ip-int> <port>
    return { type: 'chat', ip: intToIp(toks[2]), port: parseInt(toks[3], 10) };
  }
  if (type === 'accept' && toks.length >= 4) {
    // DCC ACCEPT <filename> <port> <position>  (resume ack)
    return { type: 'accept', filename: cleanFilename(toks[1]), port: parseInt(toks[toks.length - 2], 10), position: parseInt(toks[toks.length - 1], 10) };
  }
  if (type === 'resume' && toks.length >= 4) {
    return { type: 'resume', filename: cleanFilename(toks[1]), port: parseInt(toks[toks.length - 2], 10), position: parseInt(toks[toks.length - 1], 10) };
  }
  return null;
}

// split respecting a single double-quoted filename
function tokenizeDcc(s) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(s))) !== null) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

let idSeq = 1;

/**
 * A single transfer. Emits: 'progress'({transferred,total}), 'done', 'error'(msg).
 */
class DccTransfer extends EventEmitter {
  constructor(fields) {
    super();
    this.id = idSeq++;
    Object.assign(this, fields); // dir, nick, filename, ip, port, size, path
    this.transferred = 0;
    this.status = 'pending';     // pending | active | done | error | cancelled
    this._sock = null;
    this._server = null;
    this._fd = null;
  }

  _fail(msg) {
    if (this.status === 'done' || this.status === 'error' || this.status === 'cancelled') return;
    this.status = 'error';
    this._cleanup();
    this.emit('error', msg);
  }

  _finish() {
    if (this.status !== 'active') return;
    this.status = 'done';
    this._cleanup();
    this.emit('done');
  }

  _cleanup() {
    try { if (this._sock) this._sock.destroy(); } catch (_) {}
    try { if (this._server) this._server.close(); } catch (_) {}
    try { if (this._fd !== null) fs.closeSync(this._fd); } catch (_) {}
    this._fd = null;
  }

  cancel() {
    if (this.status === 'done') return;
    this.status = 'cancelled';
    this._cleanup();
    this.emit('error', 'cancelled');
  }

  /** Receiver: connect to the offerer and download to this.path. */
  startDownload() {
    this.status = 'active';
    let received = 0;
    let out;
    try { out = fs.createWriteStream(this.path); }
    catch (e) { return this._fail(`cannot open ${this.path}: ${e.message}`); }
    const sock = net.connect({ host: this.ip, port: this.port }, () => {});
    this._sock = sock;
    sock.on('data', (chunk) => {
      out.write(chunk);
      received += chunk.length;
      this.transferred = received;
      // ack: 4-byte big-endian running total
      const ack = Buffer.alloc(4);
      ack.writeUInt32BE(received >>> 0, 0);
      sock.write(ack);
      this.emit('progress', { transferred: received, total: this.size });
      if (this.size && received >= this.size) { sock.end(); }
    });
    sock.on('end', () => { out.end(() => this._finish()); });
    sock.on('error', (e) => { out.end(); this._fail(e.message); });
    sock.on('close', () => { out.end(); if (this.size && received >= this.size) this._finish(); });
  }

  /**
   * Sender: listen on a port, stream the file to the first peer that connects.
   * Calls back(port) once listening so the caller can send the CTCP offer.
   */
  startServe(bindHost, cb) {
    let stat;
    try { stat = fs.statSync(this.path); }
    catch (e) { return this._fail(`cannot read ${this.path}: ${e.message}`); }
    this.size = stat.size;
    this.filename = this.filename || path.basename(this.path);
    const server = net.createServer((sock) => {
      server.close(); // one peer only
      this.status = 'active';
      this._sock = sock;
      let sent = 0;
      const rs = fs.createReadStream(this.path);
      rs.on('data', (chunk) => {
        sent += chunk.length;
        this.transferred = sent;
        this.emit('progress', { transferred: sent, total: this.size });
      });
      rs.pipe(sock);
      rs.on('end', () => { /* wait for final ack matching size */ });
      rs.on('error', (e) => this._fail(e.message));
      // read the peer's 4-byte big-endian acks; finish when it confirms the full size
      let ackBuf = Buffer.alloc(0);
      sock.on('data', (d) => {
        ackBuf = Buffer.concat([ackBuf, d]);
        if (ackBuf.length >= 4) {
          const usable = ackBuf.length - (ackBuf.length % 4);
          const ack = ackBuf.readUInt32BE(usable - 4); // most recent complete ack
          ackBuf = ackBuf.slice(usable);               // keep any partial tail
          if (this.size && ack >= (this.size >>> 0)) this._finish();
        }
      });
      sock.on('close', () => this._finish()); // fallback if acks aren't sent
      sock.on('error', (e) => this._fail(e.message));
    });
    this._server = server;
    server.on('error', (e) => this._fail(e.message));
    server.listen(0, bindHost || '0.0.0.0', () => {
      const port = server.address().port;
      this.port = port;
      cb(port);
    });
    // give up if nobody connects
    this._timeout = setTimeout(() => {
      if (this.status === 'pending') this._fail('timed out waiting for peer');
    }, 120000);
    this.once('done', () => clearTimeout(this._timeout));
    this.once('error', () => clearTimeout(this._timeout));
  }
}

module.exports = { ipToInt, intToIp, cleanFilename, parseDccCtcp, tokenizeDcc, DccTransfer };
