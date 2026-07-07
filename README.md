# jIRC

A mIRC-style IRC client for Linux with a real **mSL (mIRC Scripting Language) interpreter**. Built with Electron — no runtime dependencies beyond Electron itself.

![jIRC main window](docs/screenshots/main.png)

<p align="center">
  <img src="docs/screenshots/channel-central.png" width="49%" alt="Channel Central — modes, key/limit, ban and mute lists" />
  <img src="docs/screenshots/connect.png" width="49%" alt="Network manager with bouncer support" />
</p>

<sub>Channel Central (modes / bans / mutes) · the mIRC-style network manager with bouncer login</sub>

## Run it

```bash
npm install     # downloads Electron (~100 MB, from GitHub releases)
npm start
```

Test the scripting engine without a GUI:

```bash
npm test
```

### Desktop integration (Linux)

Add a jIRC entry to your application menu, with icons:

```bash
npm run install-desktop     # installs icons + a .desktop launcher into ~/.local/share
npm run uninstall-desktop    # removes them
```

Icons live in `build/` (`icon.svg` source, rasterized PNGs in `build/icons/`, plus
`icon.ico` for Windows). The window/taskbar icon is wired automatically; the
`build.*` fields in `package.json` point electron-builder at these for packaging.

## Using it

- **Connect** button (top right) → mIRC-style network list (Libera, OFTC, EFnet, Rizon, DALnet, Undernet, QuakeNet preloaded). Each entry stores server/port/TLS, nick + alt nick, username/realname, **server password** (`PASS`), **SASL PLAIN** account/password, and autojoin channels — **Save** persists it to `networks.json`, **Connect** just uses what's in the form. Channels are joined once registration completes; if your nick is taken, the alt nick (then `nick_`) is tried automatically
- **Bouncer** toggle (lurker / ZNC / soju): dedicated bouncer username / network / password fields — logs in with `PASS username/network:password` (network blank = bouncer auto-selects if you only have one). **Fetch** probes the bouncer without a network and fills the network dropdown from its `Available: …` reply
- **Auto-reconnect**: drops that you didn't ask for retry up to 5 times with backoff, and rejoin your channels; `/quit` or the Connect-dialog disconnect stays down
- `/server host [+]port [password]` opens an additional network connection
- **Right-click** a nick for query / whois / op / voice / kick / ban; **highlights and PMs** raise a desktop notification when the window is unfocused
- **Ignores** (Settings → Ignores, or `/ignore <nick|mask>` / `-r` / `-l`) — hostmask rules that can be narrowed to **message types** (msgs, notices, actions, ctcps, joins, parts, quits, nicks, kicks, modes, topics) and to specific **channels**. Blank types = ignore everything from that mask
- **Whois** — the nick menu / whois button open the formatted **dialog**; a typed `/whois` prints text to a configurable destination (Settings → IRC Options: active window / status / a Whois window)
- **Link previews** (Settings → Appearance, **off by default**) — Discord-style embed cards (site name, title, description) under messages containing URLs. Fetching happens in the main process with an SSRF guard (blocks localhost / private / link-local hosts) and is cached; **enabling it reveals your IP to any linked site**, so it's opt-in
- **Logging**: channels and queries are logged to `~/.config/jirc/jirc-data/logs/<network>/<target>.log`
- **Icon toolbar** across the top: connect, disconnect, join, Channel Central, whois, Remotes, Variables
- **Tree switchbar**: collapsible per-network nodes with a connection-state dot, channels and queries grouped beneath
- **Whois dialog** (toolbar or nick menu) — formatted account/channels/idle/server/TLS info
- **Channel Central** (toolbar, on a channel) — topic, mode toggles (i/m/n/t/s/p), key/limit, and editable ban (+b) and mute (+q) lists
- **Variables** tab in Remotes — view and edit your global `%vars` directly
- `/demo` opens a dialog written in `demo-dialog.mrc` (created on first launch) that showcases tabs, lists, combos, `$did`, and `on DIALOG` events

See [ROADMAP.md](ROADMAP.md) for the phased plan toward full mIRC parity.
- **Alt+R** opens **Remotes**, the script editor. Scripts are plain `.mrc` files stored in `~/.config/jirc/jirc-data/scripts/` — drop your old mIRC scripts in there and restart, or paste them into the editor and hit Ctrl+S
- **Alt+Up/Down** cycles buffers · **Tab** completes nicks · **↑/↓** input history
- **Double-click** a nick in the user list to open a query
- `/clear`, `/query <nick>` are handled by the UI; everything else (`/join`, `/msg`, `/whois`, your aliases, unknown commands as raw) goes through the mSL engine

A starter script (`welcome.mrc`) is created on first launch with a `/slap` alias, a join greeter, and a `!ping` responder.

## mSL support (v0.1)

**Works:**
- `alias` blocks (multi-line + single-line), parameters `$1 $2 $1- $2-5 $0`, `/return` values, aliases callable as `$identifiers`
- Events: `on *:TEXT/ACTION/NOTICE/JOIN/PART/QUIT/NICK/KICK/CONNECT/DISCONNECT/INPUT`, `ctcp` events, and `raw <numerics>:<matchtext>:{ }` server-numeric events (`raw 352:*:` WHO replies, `raw 001,002:*:` numeric lists, `raw *:*:` all) — with wildcard matchtext (`* ? &`) and target matching (`#`, `?`, `*`, `#chan1,#chan2`)
- Control flow: `if / elseif / else`, `while`, `break`, `continue`, `halt`, `haltdef`, `return`
- Operators: `== === ==* != < > <= >= isin iswm isnum ison isop isvoice ischan isalpha` (+ negated forms), `&&`, `||`, `!`, parentheses
- Variables: global `%vars` (persisted to disk across restarts), `/set -uN`, `/unset` (with wildcards), `/inc`, `/dec`, local `/var %x = 1, %y = 2`
- `$+` and `$+()` concatenation, `$&` line continuation, `;` and `/* */` comments
- ~70 identifiers: `$me $nick $chan $target $active $network $time $date $ctime $ticks $duration $rand $calc $round $base $len $upper $lower $left $right $mid $pos $count $replace $remove $strip $str $iif $chr $asc $gettok $numtok $addtok $remtok $findtok $istok $nick(#,N) $chantopic $address $fulladdress $v1 $v2` … (`$v1`/`$v2` = the operands of the last `if` comparison)
- Utility identifiers: colours `$rgb(r,g,b)`/`$rgb(N)`, `$color/$colour(name↔index)`; quoting `$qt $noqt`; paths `$nofile $nopath $shortfn $longfn`; filesystem `$findfile $finddir` (recursive), `$isdir`, `$file().size/.ctime/.mtime/.attr`; config `$ini(file,section,item)` enumeration; `$script(N)` (`$input` prompt is stubbed pending a modal)
- Commands: `echo msg say me describe notice ctcp join part nick quit mode topic kick invite whois away raw/quote timer[name] tokenize` — `/tokenize <asciicode[,code]> <text>` refills `$1-$N` (space `32`, comma `44`, …); unknown commands fall through to your aliases, then to the server as raw
- `/timerName reps interval commands`, `/timerName off`, `/timers off`
- **Dialogs**: `dialog` tables (title/size/option dbu + text, edit, button, list, combo, check, radio, box, tab, link, scroll elements; menu-bar `menu`/`item` directives accepted), `/dialog -m -t -c -x`, `/did` (`-a -r -d -i -o -e -b -v -h -c -u -f`, combinable like `-ra`), `$did().text/.sel/.seltext/.lines/.state/.enabled/.visible`, `$dialog()`, `$dname`, `$devent`, and `on *:DIALOG:name:init/sclick/dclick/edit/close:id:` events (id lists `3,4` and ranges `2-8` match) — rendered as draggable floating panels. Try `/demo`
- **Menus**: `menu nicklist/channel/status/query { }` popups wired into the right-click menus (dot-nesting → submenus; `|` commands run in full). `menu menubar { }` menus appear under the toolbar **≡ Menus** button (shown only when a script defines one). `$scriptdir` resolves to the scripts folder so file-based menu commands work
- **Custom @windows**: `/window -l @name`, `/aline /iline /rline /dline /sline`, `titlebar @name`, `$line $fline $sline $window`, and `menu @name { lbclick: dclick: … }` popups — rendered as draggable list windows. Try `/windemo`
- **Import** existing `.mrc` scripts via Remotes → **Import…** (native file picker; copies them into the scripts dir and loads them). Inline single-line bodies like `on ...:if (x) { y } | else { z }` and inline aliases parse correctly; bare `#` resolves to the current channel
- **Regex**: `on $*:TEXT:/re/:#:` matchtext, `$regex $regsub $regml`, and `/goto` + labels
- **Hash tables**: `/hmake /hadd /hdel /hfree /hload /hsave`, `$hget` (item / Nth / count), `$hfind`
- **File I/O**: `/write` (append, `-c`, `-lN`, `-dlN`), `$read` (line / `w` / `s`), `$lines`, `/writeini` + `$readini`, `/mkdir /remove`, `$isfile $exists` — files resolve under `jirc-data/`

- **Custom sockets**: `/sockopen [-e] name host port`, `/sockwrite [-n]`, `/sockread` (line mode), `/sockclose`, `/socklisten`, `/sockaccept`, `/sockmark`, `/sockrename`, `/sockpause`; `$sock(name/wild,N).ip/.port/.status/.mark/.sq/.rq`, `$sockname`, `$sockbr`, `$sockerr`; `on *:SOCKOPEN/SOCKREAD/SOCKWRITE/SOCKLISTEN/SOCKCLOSE:name:` events. TLS via `-e`. **SSRF-guarded**: scripts can't open/connect to loopback/private/link-local hosts unless you set `allowLocalSockets: true` in settings. Binary `&bvar` read/write lands with the next phase
- **DCC**: file transfers via the Transfers window (toolbar ⬇ icon) — nick-menu "Send File…" or `/dcc send <nick>`; incoming offers show progress with accept/cancel
- **IRCv3 / ISUPPORT**: SASL, `server-time` (correct timestamps on bouncer history), `multi-prefix`, `away-notify` (away users dimmed in the nicklist), `account-notify`, `chghost`, `message-tags`, `batch`; PREFIX/CHANTYPES/CHANMODES drive mode and channel handling

**Not yet** (the honest list): DCC CHAT + resume, binary `&bvars` (so `/sockread &bin` and `/bset`), picture windows + `/draw*`, native DLLs (`$dll`), echo-message. Timer commands evaluate identifiers at fire time, not at creation. `/echo` colour codes are accepted but not rendered.

## Layout

```
src/main/irc/       socket + protocol (parser.js, client.js)
src/main/msl/       the interpreter (script-parser.js, engine.js, identifiers.js)
src/main/main.js    Electron main, IPC, script storage
src/renderer/       UI (tree, chat, nicklist, Remotes editor)
test/                run-tests.js (engine suite) + verify-dialog-dom.js (dialog UI via jsdom)
```

The engine runs in the main process; the renderer is sandboxed (contextIsolation, no nodeIntegration) and receives display events only.
