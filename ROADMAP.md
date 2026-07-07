# jIRC → mIRC feature-parity roadmap

Status legend: ✅ done · 🔶 partial · ⬜ not started

jIRC's north star is a Linux mIRC: a full IRC client whose behaviour is driven by a
real mSL interpreter running `.mrc` scripts and dialogs. This file tracks how close
we are and what's next, grouped into phases. Each phase is roughly shippable on its own.

---

## Phase 0 — Core client (done)

- ✅ TLS/plaintext sockets, IRCv3 message-tag parser
- ✅ Channels, queries, status window; nicklist with prefixes
- ✅ mIRC colour/format code rendering (bold/italic/underline/colour/reverse)
- ✅ Nick tab-complete, input history, buffer cycling, per-nick colours
- ✅ Sandboxed renderer (contextIsolation, no nodeIntegration)

## Phase 1 — Connectivity (done)

- ✅ Network list, persisted to `networks.json` (7 nets preloaded)
- ✅ Server password (`PASS`), SASL PLAIN, alt-nick on 433
- ✅ Bouncer login (`user/network:password`) + network-discovery probe (lurker/ZNC/soju)
- ✅ Auto-reconnect with backoff + auto-rejoin; `/server` opens extra networks
- ✅ Autojoin on registration

## Phase 2 — Client UX (partially done)

- ✅ Icon toolbar (connect/disconnect/join/central/whois/remotes/variables)
- ✅ Real tree switchbar: collapsible networks, connection-state dot, channel/query groups
- ✅ Nick right-click menu (query/whois/op/voice/kick/ban/slap)
- ✅ WHOIS dialog, Channel Central (modes/key/limit/topic/bans/mutes)
- ✅ Desktop notifications, per-target disk logging
- ✅ Typed ignores (per-message-type + per-channel rules, Settings editor + `/ignore`)
- ✅ Whois routing — dialog from UI, configurable text destination when typed
- ✅ MDI windows for Channels/Queries (drag/maximize/close), tiling H/V + cascade
- ✅ Channel-window right-click menu (Channel Central / part / clear)
- ✅ Multi-line topic bar (click to expand/collapse long topics)
- 🔶 Menu bar + channel-list (`/list`) browser window (channel list UI done)
- ✅ Away log / mark-as-read line, timestamps toggle
- ✅ Themes: dark / light / classic mIRC, with live preview + revert-on-cancel
- ⬜ Resizable tree/nicklist splitter borders

## Phase 3 — mSL language core (mostly done)

- ✅ Aliases (multi/single line), params `$1 $2- $0`, `/return`, `$identifier` calls
- ✅ Events (TEXT/ACTION/NOTICE/JOIN/PART/QUIT/NICK/KICK/CONNECT/DISCONNECT/INPUT/CTCP)
- ✅ Control flow (if/elseif/else, while, break/continue/halt/haltdef/return)
- ✅ Operators, `%vars` (persisted) + Variables editor, local `/var`, `/set /inc /dec /unset`
- ✅ ~70 identifiers, `$+` concatenation, timers
- ✅ **Dialogs**: tables, tabs, `/dialog`, `/did`, `$did`, `$dialog`, `on DIALOG` events
- 🔶 Regex matchtext (`on $*:TEXT:/re/`) — literal/wildcard only today
- ⬜ `$regex`/`$regsub`/`$regml` family
- ⬜ `/goto` + labels
- ✅ `menu` blocks → actual context-menu integration (parsed, not wired) (default context menu wired by Antigravity)

## Phase 4 — mSL data & I/O (done)

- ✅ Hash tables: `/hmake /hadd /hdel /hfree /hload /hsave`, `$hget` (item / Nth / count), `$hfind` (w/W/r/R)
- ✅ File I/O: `/write` (append, `-c` clear, `-lN` overwrite, `-dlN` delete), `$read` (N / `w` / `s`), `$lines`
- ✅ INI files: `/writeini`, `$readini`
- ✅ `/mkdir /remove`, `$isfile $exists` (paths resolve under `jirc-data/`)
- ⬜ `$read` with binary `&bvar`, `/bset` — low priority
- ⬜ `/copy /rename`, `$file` metadata — low priority

## Phase 5 — Networking primitives

- ✅ DCC SEND/GET with a Transfers window (progress bars, accept/cancel, ack-based completion)
- ✅ `/dcc send <nick> [file]` + nick-menu "Send File…"; incoming offers land in Transfers
- 🔶 DCC CHAT (offer is parsed & noted; interactive session not yet wired)
- ⬜ DCC resume (ACCEPT/RESUME parsed; not yet acted on)
- ⬜ Custom sockets: `/sockopen /socklisten /sockwrite`, `on SOCKOPEN/READ`, `$sock`
- ⬜ `$urlget` / basic HTTP fetch

## Phase 5b — Custom @windows (done)

- ✅ `/window` create/close/activate custom `@windows` (list style `-l`, geometry)
- ✅ Line editing: `/aline /iline /rline /dline /cline /sline`, `/clear @win`, `titlebar @win`
- ✅ Identifiers: `$window`, `$line` (Nth / count / `.ln`), `$fline` (wildcard search), `$sline`
- ✅ Rendered as draggable MDI windows with a scrollable line list; line select, double-click
- ✅ `menu @name { }` popups with `lbclick`/`dclick` handlers; `on *:CLOSE:@name` events
- ⬜ Picture windows / `/drawtext` (list windows only for now)

## Phase 6 — Protocol depth

- ✅ ISUPPORT (`005`): PREFIX/CHANTYPES/CHANMODES drive channel detection, NAMES prefix
  parsing, live MODE application (multi-prefix, rank-ordered), and nicklist sorting
- ✅ IRCv3: `server-time` (history timestamps), `multi-prefix`, `away-notify` (dimmed
  nicklist), `account-notify`, `chghost`, `message-tags`, `batch`
- ⬜ echo-message, labeled-response
- ⬜ Monitor/WATCH for notify list; `on NOTIFY`
- ⬜ SASL EXTERNAL (client-cert), SCRAM

## Phase 7 — Polish & scripting parity

- ⬜ Popups editor (Alt+P), Users/Servers editors
- ⬜ `/timer` full switch set (`-m -o -h`, `$timer`), `$ctimer`
- ⬜ Full identifier coverage pass against mIRC's list ($regex, $sqrt, $hash, $encode…)
- ⬜ Multi-server-aware `$scon`/`/scid`, `$comchan`
- 🔶 Sound/beep, `/splay`, tray icon + minimize-to-tray (beep sound & desktop notifs done by Antigravity)

---

### Suggested order

Phases 0–4 are done: the language core (aliases, events, control flow, dialogs, regex,
goto, menus) plus hash tables and file I/O now cover the large majority of real-world
`.mrc` scripts. Next highest-value:

1. **Phase 6 ISUPPORT depth** — drive PREFIX/CHANMODES/CHANTYPES from `005` everywhere
   so mode/prefix handling is correct on non-standard networks. Low-risk, high-correctness.
2. **Phase 5 DCC** — CHAT + SEND/GET with a transfer window; the most visible
   "it's really mIRC now" feature.
3. **Phase 7 popups/timers** — full `/timer` switch set and a popups editor.

DCC (Phase 5) and popups (Phase 7) are the most visible parity features now that the
scripting core is complete.
