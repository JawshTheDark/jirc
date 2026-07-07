'use strict';
// RFC 1459/2812 + IRCv3 message parser

function parseLine(line) {
  const msg = { raw: line, tags: {}, prefix: null, nick: null, user: null, host: null, command: null, params: [] };
  let rest = line;

  // IRCv3 message tags
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    const tagStr = rest.slice(1, sp);
    rest = rest.slice(sp + 1);
    for (const t of tagStr.split(';')) {
      const eq = t.indexOf('=');
      if (eq === -1) msg.tags[t] = true;
      else msg.tags[t.slice(0, eq)] = unescapeTag(t.slice(eq + 1));
    }
  }

  // Prefix
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    msg.prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1);
    const ex = msg.prefix.indexOf('!');
    const at = msg.prefix.indexOf('@');
    if (ex !== -1 && at !== -1) {
      msg.nick = msg.prefix.slice(0, ex);
      msg.user = msg.prefix.slice(ex + 1, at);
      msg.host = msg.prefix.slice(at + 1);
    } else {
      msg.nick = msg.prefix; // server name or bare nick
    }
  }

  // Command + params
  let trailing = null;
  const ti = rest.indexOf(' :');
  if (ti !== -1) {
    trailing = rest.slice(ti + 2);
    rest = rest.slice(0, ti);
  }
  const parts = rest.split(' ').filter(Boolean);
  msg.command = (parts.shift() || '').toUpperCase();
  msg.params = parts;
  if (trailing !== null) msg.params.push(trailing);
  return msg;
}

function unescapeTag(v) {
  return v.replace(/\\(.)/g, (_, c) => ({ ':': ';', 's': ' ', 'r': '\r', 'n': '\n', '\\': '\\' }[c] || c));
}

module.exports = { parseLine };
