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

---

# Compatibility track — running real archive scripts

The parser now loads the whole 1,342-file mIRC addon archive with **1 parse error**
(1049 → 1; the last is a genuine `on`→`n` typo in one addon that fails in mIRC too).
But *loading* is not *running*: a script parses fine and then silently no-ops the moment
it calls an unimplemented command or identifier.

**North-star metric — functional coverage:** the fraction of the archive that uses *only*
implemented surface. Baseline is **~3 %** (34 / 1,342 files); ~97 % touch at least one
missing subsystem. Re-measure after every phase — `test/compat-scripts.js` already ranks
the top unsupported commands/identifiers by frequency, and **that ranking is the backlog**.

Ordering principle: cheap high-frequency wins first → the biggest *coherent* subsystem
(sockets) → its dependency (binary vars) → the heavy renderer feature (drawing) → glue →
the DLL shim last (native `.dll` files cannot run on Linux, only be emulated).

## Phase C1 — Utility identifiers & filesystem helpers ✅ *(done)*

Knocked out the high-count **pure-function** identifiers scripts touch incidentally, so one
missing `$rgb` no longer poisons an otherwise-working script.

- ✅ Colour: `$rgb(r,g,b)` / `$rgb(N)`, `$color/$colour(name↔index)`
- ✅ Filesystem: `$findfile(dir,mask,N)` `$finddir` (recursive), `$shortfn`/`$longfn` (identity
  off Windows), `$nofile`, `$file(f).size/.ctime/.mtime/.attr`, `$isdir`
- ✅ Quoting: `$qt` (quote-if-spaces), `$noqt`
- ✅ Config: `$ini(file,N | file,sec,N | file,sec,item)` enumeration
- ✅ `$script(N)` loaded-script list
- 🔶 `$input(...)` — stubbed to `""` for now; needs a renderer modal round-trip (a real
  blocking prompt is awkward in the async main process — revisit with a dialog-based impl)
- ⬜ Not built into mIRC (DLL-provided): `$sinfo $mp3 $px $dll` → deferred to C6

**Landed in:** `identifiers.js` (pure fns) + engine fs-helpers (`findFile`, `fileInfo`, `isDir`,
`iniEnum`, `scriptName`) reusing the `jirc-data/` path resolver. 21 new unit tests (suite now
158). The top unknowns `$rgb ×2560 / $shortfn ×2326 / $colour ×1759 / $findfile ×1583 / $ini ×767`
all dropped off the ranking. **Functional coverage is now instrumented** in
`test/compat-scripts.js` and reads **18.2 % (244/1342)** post-C1.

## Phase C2 — Custom sockets ✅ *(done)*

Runs the whole class of socket bots: RSS/HTTP fetchers, API clients, port tools, custom
protocols. `$sock` appeared ×1918.

- ✅ Commands: `/sockopen [-e] name host port`, `/sockwrite [-n]`, `/sockread` (line mode),
  `/sockclose` (wildcard), `/socklisten`, `/sockaccept`, `/sockmark`, `/sockrename`,
  `/sockpause`/`/sockresume`
- ✅ Identifiers: `$sock(name/wild,N).ip/.port/.status/.mark/.sq/.rq/.sent/.rcvd`,
  `$sockname`, `$sockbr`, `$sockerr`
- ✅ Events: `on *:SOCKOPEN/SOCKREAD/SOCKWRITE/SOCKLISTEN/SOCKCLOSE:name:` — dispatched from
  the socket manager into the engine keyed on the socket name (mirrors the raw/line wiring)
- 🔶 `/sockread` line mode done; binary `&bvar` mode waits on C3

**Landed in:** new `src/main/msl/sockets.js` (Node `net`/`tls`, per-engine name→socket map,
buffered line reader); engine owns a `SocketManager`; parser learned SOCK\* events; dispatch
matches the name field against the socket name. **Security:** `socketConnectAllowed()` in
`main.js` blocks loopback/private/link-local by default (reuses the link-preview SSRF
classifier); `allowLocalSockets: true` in settings lifts it. The policy is a host hook, so the
engine stays permissive/testable. **Tests:** `test/sockets-test.js` — 13 async checks over
loopback (client open→write→read→close, listen/accept round-trip, blocked-by-policy). Suite
now 171 (158 engine + 13 socket). Functional coverage **18.2 % → 19.7 %** (many socket bots
also use `$bvar`, so C3 unlocks more of them).

> **Gap found during C2:** jIRC only evaluates `$id`/`%var` at the *start* of a
> whitespace-delimited token, so `foo:$bar` (no space) stays literal where mIRC would
> interpolate it. Pre-existing, cross-cutting; tracked as a follow-up (see below).

## Phase C3 — Binary variables (`&bvars`)  *(completes C2)*

Enables binary `/sockread`/`/sockwrite` and binary file work; `$bvar`/`/bset` ×900+.

- Storage: `&name` → Node `Buffer`, engine-scoped alongside `%vars`
- Commands: `/bset [-t]`, `/bunset`, `/bread`, `/bwrite`, `/bcopy`, `/bclear`, `/breplace`
- Identifiers: `$bvar(&v,N)` / `(&v,N-N)` / `.text/.count/.nbytes`, `$bfind`
- Wire back into C2 (`/sockread N &v`, `/sockwrite -b`) and file I/O (`$read/$write -b`)

**Where:** `evalToken` learns the `&name` namespace. **Effort:** ~2–3 days.

## Phase C4 — Picture windows & drawing  *(unlocks the visual addons)*

Skins, custom UIs, board games, status panels. `/drawrect ×1127`, `/drawline ×983`,
`/drawpic ×443`, `$inrect ×1347`.

- New window type: `/window -p[d] @name x y w h` → **canvas**-backed picwin
  (list `@windows` already exist; this adds a canvas surface)
- Commands: `/drawrect /drawline /drawdot /drawtext /drawpic /drawfill /drawcopy`
  `/drawscroll /drawreplace /drawsave`, `/clear -p @win`
- Identifiers: `$inrect` `$inellipse`, `$window(@n).dw/.dh`; pen/brush color via C1 `$rgb`
- Mouse events: `on *:CLICK/UCLICK/DCLICK:@win:`

**Where:** renderer gets an `<canvas>` per picwin; main streams a batched draw-command list
over a new `picwin-draw` IPC channel (mirrors the dialog / `@window` channels). `/drawpic`
loads images from `jirc-data/`. **Test:** jsdom + node-canvas command→pixel checks, plus a
`capturePage` visual smoke test. **Effort:** ~1–2 weeks (renderer + perf). **Risk:** high.

## Phase C5 — Script management, multi-server & OS glue

Multi-file addons that bootstrap themselves, plus scattered small commands.

- Script mgmt: `/load -rs`, `/unload -rs`, `/reload`, groups (`#grp on|off`,
  `/enable /disable`, `$group`, `$script(N)`) — gates which events fire
- Multi-server: `/scid /scon`, `$scon(N)`, `$cid`, `$comchan` (main already holds the
  multi-connection map)
- OS: `/run` (launch external — **behind consent**, it executes programs), `/splay` + `$vol`
  (sound via Electron), remaining `/timer` switches (`-m -o -h`, `$timer`)

**Effort:** ~1 week. **Risk:** medium (`/run` widens attack surface).

## Phase C6 — DLL / DCX compatibility  *(best-effort; native DLLs cannot run)*

mIRC `.dll` files are native Windows binaries — jIRC on Linux **cannot execute them**.
This phase is about failing gracefully and emulating the few ubiquitous ones.

- `$dll/$dllcall`, `/dll` → recognized, safe no-op returning `$null` (stop them poisoning
  scripts; already partly swallowed)
- **DCX** (`/xdialog /xdid`, the common dialog-extension DLL): *optionally* emulate its
  most-used control types on native dialog widgets so DCX dialogs at least render and fire
  basic events — scoped, opt-in, incremental, only if a target script demands it
- Document plainly: arbitrary DLLs will never work; only specifically-emulated ones do

**Effort:** ½ day for the no-op safety; DCX emulation open-ended.

## Cross-cutting

- **Add a `--coverage` mode** to `test/compat-scripts.js` that prints the functional-coverage
  % (files using only implemented surface) and track it phase over phase (baseline ~3 %).
- **Re-prioritize from data** after each phase — the harness's top-unsupported ranking is the
  living backlog; work it top-down.
- **Every phase:** unit tests + compat re-measure + a README “Works / Not yet” update.
- **Security posture:** sockets, `/run`, and file writes widen the surface for hostile
  scripts — keep them behind explicit opt-in settings and consent prompts, consistent with
  the link-preview SSRF-guard precedent.

**Sequence & payoff:** C1 (days, clears noise) → **C2 (biggest single jump in working
bots)** → C3 (completes C2) → C4 (visual addons) → C5 (multi-file / glue) → C6 (graceful
DLL). The coverage number should move most on **C1 + C2**.
