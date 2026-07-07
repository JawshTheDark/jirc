'use strict';
const net = require('net');
const tls = require('tls');
const { EventEmitter } = require('events');
const { parseLine } = require('./parser');

/**
 * One IrcClient per network connection.
 * Emits: 'connected', 'registered', 'disconnected', 'line' (raw),
 *        'message' ({type, ...}) for the UI, plus semantic events
 *        consumed by the mSL engine ('text','join','part','quit','nick',
 *        'kick','notice','action','mode','topic','ctcp').
 */
class IrcClient extends EventEmitter {
  constructor(opts) {
    super();
    this.id = opts.id;
    this.host = opts.host;
    this.port = opts.port || (opts.tls ? 6697 : 6667);
    this.useTls = !!opts.tls;
    this.nick = opts.nick;
    this.altNick = opts.altNick || null;
    this.username = opts.username || opts.nick;
    this.realname = opts.realname || opts.nick;
    this.password = opts.password || null;
    this.saslUser = opts.saslUser || null;
    this.saslPass = opts.saslPass || null;
    this._saslRequested = false;
    this.userQuit = false;
    // Bouncer mode (lurker/ZNC/soju): login as user[/network]:password.
    // Network may be blank — bouncers auto-select when only one network exists.
    if (opts.bouncer) {
      const acct = opts.bouncerUser || opts.username || opts.nick;
      const login = opts.bouncerNet ? `${acct}/${opts.bouncerNet}` : acct;
      this.password = `${login}:${this.password || ''}`;
      if (this.saslUser && opts.bouncerNet) this.saslUser = `${this.saslUser}/${opts.bouncerNet}`;
    }
    this.bouncerBindNetId = opts.bouncerBindNetId || null;
    this.bouncerNetworksEnabled = opts.bouncerNetworksEnabled || false;
    this._bouncerNetSupported = false;
    // An explicit bouncer network or a custom entry name wins and is never
    // overridden by ISUPPORT NETWORK. A label that just echoes the host is NOT
    // treated as explicit, so a plain connection still gets the real network
    // name from ISUPPORT (005) once it registers.
    const explicitName = opts.bouncerNet || (opts.label && opts.label !== opts.host ? opts.label : null);
    this.networkLabel = explicitName || null;
    this.network = explicitName || opts.host;
    this.channels = new Map(); // name(lower) -> { name, topic, users: Map(nick -> prefix) }
    this.sock = null;
    this.buf = '';
    this.registered = false;
    this.isupport = {};
    // ISUPPORT-derived, with RFC defaults until 005 refines them
    this.prefixModes = 'ov';   // status mode letters, high→low
    this.prefixChars = '@+';   // matching prefix glyphs, high→low
    this.chanTypes = '#&';
    this.chanModes = 'beI,k,l,imnpstr'; // A,B,C,D groups (CHANMODES)
    this._whois = new Map();   // nick(lower) -> collected whois fields
    this._banBuf = new Map();  // chan(lower) -> [{mask, by, ts}]
    this._quietBuf = new Map();
    this.awayNicks = new Set(); // lowercased nicks currently marked away (away-notify)
  }

  isAway(nick) { return this.awayNicks.has(String(nick || '').toLowerCase()); }

  // ---------- ISUPPORT (Phase 6) ----------

  _parseISupport() {
    if (this.isupport.PREFIX) {
      const m = String(this.isupport.PREFIX).match(/^\(([^)]*)\)(.*)$/);
      if (m) { this.prefixModes = m[1]; this.prefixChars = m[2]; }
    }
    if (this.isupport.CHANTYPES) this.chanTypes = String(this.isupport.CHANTYPES);
    if (this.isupport.CHANMODES) this.chanModes = String(this.isupport.CHANMODES);
  }

  isChannel(name) {
    return !!name && this.chanTypes.includes(String(name)[0]);
  }

  // rank of a prefix glyph (0 = highest); '' or unknown ranks lowest
  prefixRank(glyph) {
    if (!glyph) return this.prefixChars.length + 1;
    const i = this.prefixChars.indexOf(glyph[0]);
    return i === -1 ? this.prefixChars.length : i;
  }

  // does a non-prefix channel mode letter consume a parameter?
  _modeTakesParam(ch, adding) {
    const [A = '', B = '', C = ''] = this.chanModes.split(',');
    if (A.includes(ch) || B.includes(ch)) return true; // lists + always-param
    if (C.includes(ch)) return adding;                 // param only when set
    return false;                                       // type D + unknown
  }

  // apply a channel MODE line to the cached user prefixes (instant, multi-prefix aware)
  _applyModeChange(chanName, args) {
    const chan = this.chan(chanName);
    if (!chan) return;
    const modeStr = args[0] || '';
    let ai = 1, adding = true;
    for (const ch of modeStr) {
      if (ch === '+') { adding = true; continue; }
      if (ch === '-') { adding = false; continue; }
      const pIdx = this.prefixModes.indexOf(ch);
      if (pIdx !== -1) {
        const nick = args[ai++];
        const cur = chan.users.get(nick);
        if (cur === undefined) continue;
        const set = new Set(cur.split(''));
        if (adding) set.add(this.prefixChars[pIdx]); else set.delete(this.prefixChars[pIdx]);
        chan.users.set(nick, this.prefixChars.split('').filter((c) => set.has(c)).join(''));
      } else if (this._modeTakesParam(ch, adding)) {
        ai++;
      }
    }
  }

  _maybeBindAndEndCap() {
    if (this.bouncerBindNetId) this.sendRaw(`BOUNCER BIND ${this.bouncerBindNetId}`);
    this.sendRaw('CAP END');
  }

  connect() {
    this.buf = '';
    this.registered = false;
    this._saslRequested = false;
    this.userQuit = false;
    this.channels.clear();
    this._whois.clear();
    this._banBuf.clear();
    this._quietBuf.clear();
    this.awayNicks.clear();
    const onConnect = () => {
      this.emit('connected');
      this.sendRaw('CAP LS 302');
      if (this.password) this.sendRaw(`PASS ${this.password}`);
      this.sendRaw(`NICK ${this.nick}`);
      this.sendRaw(`USER ${this.username} 0 * :${this.realname}`);
    };
    this.sock = this.useTls
      ? tls.connect({ host: this.host, port: this.port, rejectUnauthorized: false }, onConnect)
      : net.connect({ host: this.host, port: this.port }, onConnect);

    this.sock.setEncoding('utf8');
    this.sock.on('data', (d) => this._onData(d));
    this.sock.on('error', (e) => this.emit('message', { type: 'error', text: `Socket error: ${e.message}` }));
    this.sock.on('close', () => { this.registered = false; this.emit('disconnected'); });
  }

  disconnect(reason) {
    this.userQuit = true;
    if (this.sock && !this.sock.destroyed) {
      try { this.sendRaw(`QUIT :${reason || 'jIRC'}`); } catch (_) {}
      this.sock.end();
    }
  }

  sendRaw(line) {
    if (!this.sock || this.sock.destroyed) return;
    this.sock.write(line.replace(/[\r\n]/g, '') + '\r\n');
    this.emit('raw-out', line);
  }

  say(target, text) {
    for (const chunk of String(text).split('\n')) {
      if (!chunk.length) continue;
      this.sendRaw(`PRIVMSG ${target} :${chunk}`);
      this.emit('self-message', { target, text: chunk, action: false });
    }
  }

  action(target, text) {
    this.sendRaw(`PRIVMSG ${target} :\x01ACTION ${text}\x01`);
    this.emit('self-message', { target, text, action: true });
  }

  notice(target, text) {
    this.sendRaw(`NOTICE ${target} :${text}`);
    this.emit('self-message', { target, text, notice: true });
  }

  chan(name) {
    return this.channels.get(String(name).toLowerCase());
  }

  _onData(data) {
    this.buf += data;
    let i;
    while ((i = this.buf.indexOf('\n')) !== -1) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      if (line.length) this._handle(parseLine(line));
    }
  }

  _handle(m) {
    // 'line' is emitted at the end so handlers can see m.__consumed
    switch (m.command) {
      case 'PING':
        this.sendRaw(`PONG :${m.params[m.params.length - 1] || ''}`);
        return;
      case 'CAP': {
        const sub = m.params[1];
        if (sub === 'LS') {
          const caps = (m.params[m.params.length - 1] || '').split(' ');
          const hasSasl = caps.some((c) => c === 'sasl' || c.startsWith('sasl='));
          const req = [];
          const want = ['message-tags', 'multi-prefix', 'server-time', 'away-notify', 'account-notify', 'chghost'];
          for (const w of want) {
            if (caps.some(c => c === w || c.startsWith(w + '='))) req.push(w);
          }
          if (caps.some(c => c === 'batch' || c.startsWith('batch='))) {
            req.push('batch');
          }
          if (hasSasl && this.saslUser && !this._saslRequested) {
            this._saslRequested = true;
            req.push('sasl');
          }
          if (caps.some(c => c === 'soju.im/bouncer-networks' || c.startsWith('soju.im/bouncer-networks='))) {
            if (this.bouncerBindNetId || this.bouncerNetworksEnabled) {
              this._bouncerNetSupported = true;
              req.push('soju.im/bouncer-networks');
            }
          }
          if (req.length > 0) {
            this.sendRaw('CAP REQ :' + req.join(' '));
          } else if (m.params[2] !== '*') {
            if (this.saslUser && this.saslPass && !this._saslRequested) {
              this.emit('message', { type: 'error', text: '* Server does not support SASL' });
            }
            this._maybeBindAndEndCap();
          }
        } else if (sub === 'ACK') {
          if (/(^| )sasl( |$)/.test(m.params[2] || '')) {
            this.sendRaw('AUTHENTICATE PLAIN');
          } else if (!this._saslRequested) {
            this._maybeBindAndEndCap();
          }
        } else if (sub === 'NAK') {
          this._maybeBindAndEndCap();
        }
        return;
      }
      case 'AUTHENTICATE':
        if (m.params[0] === '+') {
          const blob = Buffer.from(`${this.saslUser}\0${this.saslUser}\0${this.saslPass}`, 'utf8').toString('base64');
          this.sendRaw(`AUTHENTICATE ${blob}`);
        }
        return;
      case '903':
        this.emit('message', { type: 'info', text: `* SASL authentication successful as ${this.saslUser}` });
        this._maybeBindAndEndCap();
        break;
      case '902': case '904': case '905': case '906': case '907':
        this.emit('message', { type: 'error', text: `* SASL authentication failed: ${m.params[m.params.length - 1] || m.command}` });
        this._maybeBindAndEndCap();
        break;
      case '433': // nick in use — only auto-retry during registration
        if (!this.registered) {
          const tried = m.params[1] || this.nick;
          const next = this.altNick && tried !== this.altNick ? this.altNick : `${tried}_`;
          this.emit('message', { type: 'info', text: `* Nick "${tried}" is in use, trying "${next}"` });
          this.nick = next;
          this.sendRaw(`NICK ${next}`);
        }
        break;
      case '001':
        this.registered = true;
        this.nick = m.params[0] || this.nick;
        if (this._bouncerNetSupported && !this.bouncerBindNetId) {
          this.sendRaw('BOUNCER LISTNETWORKS');
        }
        this.emit('registered');
        break;
      case '005':
        for (const p of m.params.slice(1, -1)) {
          const eq = p.indexOf('=');
          if (eq === -1) this.isupport[p] = true;
          else this.isupport[p.slice(0, eq)] = p.slice(eq + 1);
        }
        this._parseISupport();
        if (this.isupport.NETWORK && !this.networkLabel) this.network = this.isupport.NETWORK;
        break;
      case '353': { // NAMES reply
        const chan = this._ensureChan(m.params[2]);
        const esc = this.prefixChars.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
        const re = new RegExp('^([' + esc + ']*)(.+)$');
        for (const n of (m.params[3] || '').split(' ').filter(Boolean)) {
          const pm = n.match(re);
          if (pm) chan.users.set(pm[2], pm[1]);
        }
        this.emit('names', { channel: chan.name });
        break;
      }
      case '321': { // RPL_LISTSTART
        this.listBuffer = [];
        this.emit('list-start');
        m.__consumed = true; break;
      }
      case '322': { // RPL_LIST
        if (!this.listBuffer) this.listBuffer = [];
        this.listBuffer.push({ name: m.params[1], users: parseInt(m.params[2], 10) || 0, topic: m.params[3] || '' });
        if (this.listBuffer.length >= 100) {
          this.emit('list-chunk', this.listBuffer);
          this.listBuffer = [];
        }
        m.__consumed = true; break;
      }
      case '323': { // RPL_LISTEND
        if (this.listBuffer && this.listBuffer.length > 0) {
          this.emit('list-chunk', this.listBuffer);
        }
        this.listBuffer = [];
        this.emit('list-end');
        m.__consumed = true; break;
      }
      case '332': {
        const chan = this._ensureChan(m.params[1]);
        chan.topic = m.params[2] || '';
        break;
      }
      
      case 'BATCH':
        if (m.params[0] && m.params[0].startsWith('+') && m.params[1] === 'soju.im/bouncer-networks') {
          this._inBouncerBatch = m.params[0].slice(1);
          this._bouncerNetworks = [];
        } else if (m.params[0] && m.params[0].startsWith('-') && m.params[0].slice(1) === this._inBouncerBatch) {
          this.emit('bouncer-networks', this._bouncerNetworks);
          this._inBouncerBatch = null;
        }
        break;
      case 'BOUNCER':
        if (m.params[0] === 'NETWORK' && m.params.length >= 3) {
          const netid = m.params[1];
          const attrs = m.params[2].split(';');
          const net = { netid };
          for (const a of attrs) {
            const eq = a.indexOf('=');
            if (eq !== -1) {
              const val = a.slice(eq + 1).replace(/\\s/g, ' ');
              net[a.slice(0, eq)] = val;
            }
          }
          if (this._inBouncerBatch) this._bouncerNetworks.push(net);
        }
        break;
      case 'JOIN': {
        const chName = m.params[0];
        if (m.nick === this.nick) this._ensureChan(chName);
        const chan = this._ensureChan(chName);
        chan.users.set(m.nick, chan.users.get(m.nick) || '');
        this.emit('join', { nick: m.nick, user: m.user, host: m.host, channel: chName });
        break;
      }
      case 'PART': {
        const chName = m.params[0];
        const chan = this.chan(chName);
        if (chan) chan.users.delete(m.nick);
        if (m.nick === this.nick) this.channels.delete(chName.toLowerCase());
        this.emit('part', { nick: m.nick, user: m.user, host: m.host, channel: chName, reason: m.params[1] || '' });
        break;
      }
      case 'KICK': {
        const [chName, victim] = m.params;
        const chan = this.chan(chName);
        if (chan) chan.users.delete(victim);
        if (victim === this.nick) this.channels.delete(chName.toLowerCase());
        this.emit('kick', { nick: m.nick, channel: chName, knick: victim, reason: m.params[2] || '' });
        break;
      }
      case 'QUIT': {
        const affected = [];
        for (const chan of this.channels.values()) {
          if (chan.users.delete(m.nick)) affected.push(chan.name);
        }
        this.emit('quit', { nick: m.nick, user: m.user, host: m.host, reason: m.params[0] || '', channels: affected });
        break;
      }
      case 'NICK': {
        const newNick = m.params[0];
        const affected = [];
        for (const chan of this.channels.values()) {
          if (chan.users.has(m.nick)) {
            chan.users.set(newNick, chan.users.get(m.nick));
            chan.users.delete(m.nick);
            affected.push(chan.name);
          }
        }
        if (m.nick === this.nick) this.nick = newNick;
        const key = m.nick.toLowerCase();
        if (this.awayNicks.delete(key)) this.awayNicks.add(newNick.toLowerCase());
        this.emit('nick', { nick: m.nick, newnick: newNick, channels: affected });
        break;
      }
      case 'AWAY': { // away-notify: trailing param present = away, absent = back
        const away = m.params.length > 0 && m.params[m.params.length - 1] !== '';
        const key = (m.nick || '').toLowerCase();
        if (away) this.awayNicks.add(key); else this.awayNicks.delete(key);
        const affected = [...this.channels.values()].filter((ch) => ch.users.has(m.nick)).map((ch) => ch.name);
        this.emit('away-notify', { nick: m.nick, away, message: away ? m.params[m.params.length - 1] : '', channels: affected });
        m.__consumed = true; break;
      }
      case 'ACCOUNT': { // account-notify
        this.emit('account', { nick: m.nick, account: m.params[0] === '*' ? '' : m.params[0] });
        m.__consumed = true; break;
      }
      case 'CHGHOST': { // chghost: nick changed user@host
        this.emit('chghost', { nick: m.nick, user: m.params[0], host: m.params[1] });
        m.__consumed = true; break;
      }
      case 'MODE':
        this.emit('mode', { nick: m.nick, target: m.params[0], modes: m.params.slice(1).join(' ') });
        if (this.isChannel(m.params[0])) {
          this._applyModeChange(m.params[0], m.params.slice(1));
          this.emit('names', { channel: m.params[0] }); // refresh nicklist from cache
        }
        break;
      case 'TOPIC': {
        const chan = this._ensureChan(m.params[0]);
        chan.topic = m.params[1] || '';
        this.emit('topic', { nick: m.nick, channel: m.params[0], topic: chan.topic });
        break;
      }
      case 'NOTICE': {
        const text = m.params[1] || '';
        this.emit('notice', { nick: m.nick, target: m.params[0], text, tags: m.tags });
        return; // standard mSL triggers on 'notice'
      }
      case 'TAGMSG': {
        this.emit('tagmsg', { nick: m.nick, target: m.params[0], tags: m.tags });
        m.__consumed = true; break;
      }
      case 'PRIVMSG': {
        const target = m.params[0];
        let text = m.params[1] || '';
        const ctcp = text.match(/^\x01([^\s\x01]+)(?: ([^\x01]*))?\x01?$/);
        if (ctcp) {
          const [, cmd, arg] = ctcp;
          if (cmd === 'ACTION') {
            this.emit('action', { nick: m.nick, user: m.user, host: m.host, target, text: arg || '' });
          } else {
            if (cmd === 'DCC') {
              this.emit('dcc', { nick: m.nick, user: m.user, host: m.host, arg: arg || '' });
              break;
            }
            if (cmd === 'VERSION') this.notice(m.nick, `\x01VERSION jIRC 0.1.0\x01`);
            if (cmd === 'PING') this.notice(m.nick, `\x01PING ${arg || ''}\x01`);
            this.emit('ctcp', { nick: m.nick, target, cmd, arg: arg || '' });
          }
        } else {
          this.emit('text', { nick: m.nick, user: m.user, host: m.host, target, text });
        }
        break;
      }
      case 'NOTICE':
        this.emit('notice', { nick: m.nick, target: m.params[0], text: m.params[1] || '' });
        break;
      case 'ERROR':
        this.emit('message', { type: 'error', text: m.params.join(' ') });
        break;

      // ---- WHOIS collection (311..319, emitted as one 'whois' event on 318) ----
      case '311': {
        const w = this._wh(m.params[1]);
        w.user = m.params[2]; w.host = m.params[3]; w.realname = m.params[5] || '';
        m.__consumed = true; break;
      }
      case '312': { const w = this._wh(m.params[1]); w.server = m.params[2]; w.serverInfo = m.params[3] || ''; m.__consumed = true; break; }
      case '313': this._wh(m.params[1]).oper = true; m.__consumed = true; break;
      case '301': // away — only part of whois when one is being collected
        if (this._whois.has((m.params[1] || '').toLowerCase())) {
          this._wh(m.params[1]).away = m.params[2] || '';
          m.__consumed = true;
        }
        break;
      case '317': {
        const w = this._wh(m.params[1]);
        w.idle = parseInt(m.params[2], 10) || 0;
        w.signon = parseInt(m.params[3], 10) || 0;
        m.__consumed = true; break;
      }
      case '319': {
        const w = this._wh(m.params[1]);
        w.channels = (w.channels || []).concat((m.params[2] || '').split(' ').filter(Boolean));
        m.__consumed = true; break;
      }
      case '330': { const w = this._wh(m.params[1]); w.account = m.params[2] || ''; m.__consumed = true; break; }
      case '671': this._wh(m.params[1]).secure = true; m.__consumed = true; break;
      case '318': {
        const key = (m.params[1] || '').toLowerCase();
        const w = this._whois.get(key);
        this._whois.delete(key);
        if (w) this.emit('whois', w);
        m.__consumed = true; break;
      }

      // ---- channel info (Channel Central) ----
      case '324':
        this.emit('chanmodes', { channel: m.params[1], modes: m.params[2] || '+', args: m.params.slice(3) });
        m.__consumed = true; break;
      case '329':
        this.emit('chancreated', { channel: m.params[1], ts: parseInt(m.params[2], 10) || 0 });
        m.__consumed = true; break;
      case '367': {
        const k = (m.params[1] || '').toLowerCase();
        if (!this._banBuf.has(k)) this._banBuf.set(k, []);
        this._banBuf.get(k).push({ mask: m.params[2], by: m.params[3] || '', ts: parseInt(m.params[4], 10) || 0 });
        m.__consumed = true; break;
      }
      case '368': {
        const k = (m.params[1] || '').toLowerCase();
        this.emit('banlist', { channel: m.params[1], bans: this._banBuf.get(k) || [] });
        this._banBuf.delete(k);
        m.__consumed = true; break;
      }
      case '728': { // quiet (+q) list entry: me chan q mask by ts
        const k = (m.params[1] || '').toLowerCase();
        if (!this._quietBuf.has(k)) this._quietBuf.set(k, []);
        this._quietBuf.get(k).push({ mask: m.params[3], by: m.params[4] || '', ts: parseInt(m.params[5], 10) || 0 });
        m.__consumed = true; break;
      }
      case '729': {
        const k = (m.params[1] || '').toLowerCase();
        this.emit('quietlist', { channel: m.params[1], quiets: this._quietBuf.get(k) || [] });
        this._quietBuf.delete(k);
        m.__consumed = true; break;
      }
    }
    this.emit('line', m);
  }

  _wh(nick) {
    const key = String(nick || '').toLowerCase();
    if (!this._whois.has(key)) this._whois.set(key, { nick });
    return this._whois.get(key);
  }

  _ensureChan(name) {
    const key = String(name).toLowerCase();
    if (!this.channels.has(key)) this.channels.set(key, { name, topic: '', users: new Map() });
    return this.channels.get(key);
  }
}

module.exports = { IrcClient };
