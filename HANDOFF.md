# jIRC — Handoff / continuation outline

For an agent picking this up cold. jIRC is a mIRC-style IRC client (Electron, no
build step) with a real mSL interpreter. Working dir: `/home/jawsh/Desktop/jirc`.

**UPDATE FROM ANTIGRAVITY (2026-07-06):**
The UI layout has just been heavily overhauled! We migrated from a static flexbox layout into an MDI (Multiple Document Interface) layout with floating, draggable, and resizable `.mdi-window` panes for channels and queries. Soju BNC auto-discovery and IRCv3 `batch` support was also added. The UI is stable, but a few outstanding requests remain to reach feature parity.

Not a git repo. Run engine tests with `npm test` (headless, no Electron). Launch with
`npm start`. **Note:** `npm install` does not fetch the Electron binary here; if
missing, extract a cached zip from `~/.cache/electron/*/electron-v31.7.7-linux-x64.zip`
into `node_modules/electron/dist/` and write `electron` into `node_modules/electron/path.txt`.

## Architecture (where things live)

- `src/main/main.js` — Electron main, IPC handlers, network/vars/logging/ignore, DEFAULT_SCRIPT + DEMO_DIALOG_SCRIPT. Engine runs here.
- `src/main/irc/client.js` — one `IrcClient` per connection. Socket, IRC protocol, SASL, bouncer login, WHOIS/ban/quiet collection. Emits semantic events.
- `src/main/irc/parser.js` — RFC1459 + IRCv3 tag parser.
- `src/main/irc/bouncer-probe.js` — connects with `PASS user:password` (no network), parses lurker's `464 … Available: a, b, c` reply to enumerate networks.
- `src/main/msl/{script-parser,engine,identifiers}.js` — the mSL interpreter. Dialogs live here (dialog tables, `/dialog`, `/did`, `$did`, `on DIALOG`).
- `src/preload.js` — contextBridge `jirc` API + whitelisted IPC channels. **Any new IPC channel must be added to the `ok` array here or the renderer can't receive it.**
- `src/renderer/{index.html,app.js,styles.css}` — sandboxed UI (contextIsolation, no nodeIntegration).
- `ROADMAP.md` — phased parity plan. `test/run-tests.js` — 61-check engine suite.

Renderer state: `nets` Map(netId → {name, network, nick, connected, collapsed, buffers, order}). `active = {netId, key}`. IPC in via `jirc.on(channel, cb)`, out via `jirc.<method>()`.

---

## TASK 1 — Show network name, not the FQDN, in the tree  (small, do first)

**Symptom:** tree header shows `CHAT.IRC.SO` (the host typed in Connect). For a bouncer
it should show the network name (e.g. `lurker` / `Libera.Chat`).

**Root cause:** `main.js` `connectNet()` sends `net-add {name: opts.host}`; renderer
(`app.js` ~line 507) sets `network: name`. `client.js` only upgrades `this.network`
from ISUPPORT `NETWORK` (005), which a bouncer may not send or sends as the server FQDN.

**Fix:**
1. `app.js` `doConnect()` — pass a friendly label: add `label: n.name` and keep
   `bouncerNet` in the `jirc.connect({...})` call.
2. `client.js` constructor — add `this.networkLabel = opts.bouncerNet || opts.label || null;`
   and initialise `this.network = this.networkLabel || opts.host;`
3. `client.js` line ~181 (`if (this.isupport.NETWORK) this.network = ...`) — only apply
   when `!this.networkLabel`, so a user-set bouncer network name wins over ISUPPORT.
4. `main.js` `connectNet()` — `const label = opts.bouncerNet || opts.label || opts.host;`
   then `send('net-add', {netId, name: label, nick: opts.nick})`.
5. Verify: bouncer entry with network `lurker` shows `LURKER` in the tree header
   (it's CSS `text-transform: uppercase`), not the host.

---

## TASK 2 — Join button opens a dialog, not text in the editbox

**Symptom:** `app.js` `$('btn-join').onclick` sets `inputEl.value = '/join #'`. Wanted:
a proper Join dialog.

**Fix:**
1. `index.html` — add a modal after the Channel Central modal:
   ```html
   <div class="modal-back hidden" id="join-modal">
     <div class="modal">
       <h2>Join a channel</h2>
       <label>Channel <input id="j-chan" placeholder="#channel" /></label>
       <label>Key (optional) <input id="j-key" /></label>
       <div class="modal-actions">
         <button class="ghost" data-close>Cancel</button>
         <button class="primary" id="j-go">Join</button>
       </div>
     </div>
   </div>
   ```
2. `app.js` — replace the btn-join handler:
   ```js
   $('btn-join').onclick = () => {
     if (!active) return;
     $('j-chan').value = '#'; $('j-key').value = '';
     $('join-modal').classList.remove('hidden'); $('j-chan').focus();
   };
   function doJoin() {
     let ch = $('j-chan').value.trim(); if (!ch) return;
     if (!/^[#&]/.test(ch)) ch = '#' + ch;
     cmd(`/join ${ch}${$('j-key').value.trim() ? ' ' + $('j-key').value.trim() : ''}`);
     $('join-modal').classList.add('hidden');
   }
   $('j-go').onclick = doJoin;
   $('join-modal').addEventListener('keydown', (e) => { if (e.key==='Enter') doJoin(); });
   ```
3. Add `$('join-modal').classList.add('hidden');` to the Escape handler (~line 638)
   alongside the other modals. `data-close` already wires Cancel.
4. Optional follow-on (Phase 2 channel-list browser): a `/list` window with sortable
   name/users/topic — bigger, separate task.

---

## TASK 3 — File sharing: chibisafe + zipline  (NEEDS USER INPUT — see NOTE)

**Goal:** upload a local file and paste the resulting URL into the current buffer,
mirroring how the lurker project uploads. Two backends the user mentioned:
"my zipfile" (interpret as **zipline** self-host, or a local zip step — CONFIRM) and
**chibisafe** self-host.

**NOTE — unresolved questions the user must answer before building:**
- chibisafe instance base URL + API key (chibisafe uses `POST /api/upload` with an
  `x-api-key` header; returns JSON `{url}`).
- What "my zipfile" means: a zipline instance (URL + token, `POST /api/upload`,
  header `authorization: <token>`, returns `{files:[url]}`)? or zip-then-upload?
- Reference the lurker upload implementation for the exact contract:
  `/home/jawsh/Desktop/lurker-main/server/routes/uploads.ts` and
  `server/db/uploadHistory.ts` (read these first — the user already has a working
  uploader there; match its endpoint/auth/env-var names rather than inventing).

**Suggested design once confirmed:**
1. Settings persisted to `jirc-data/uploaders.json`:
   `{ chibisafe:{url,apiKey}, zipline:{url,token}, default:'chibisafe' }`.
2. `main.js` IPC `upload-file` → reads file, POSTs via Node (multipart/form-data using
   built-in `fetch` in Electron 31's Node, or `https` + manual boundary), returns URL.
   Add matching preload method + a `settings-get/set` pair. Keep secrets in main only.
3. Renderer: a paperclip toolbar button + drag-drop onto `#messages`. On drop → upload
   → on success insert URL into the active buffer's input (or send directly). Show a
   progress line via `bufferLine(... 'info')`.
4. mSL surface (parity): `$upload(file)` identifier or `/upload <file>` command that
   returns/echoes the URL, so scripts can use it.
5. Add uploader config UI (reuse the modal pattern; e.g. a tab in Remotes or a small
   Settings modal).

---

## TASK 4 — Finish Phase 2 (client UX) — Outstanding MDI / Parity Features

**Antigravity just implemented the base MDI `.mdi-window` system.** Claude needs to pick up where Antigravity left off to fulfill the user's recent request:
*"need to be able to tile or cascade windows... right click on channel windows to access channel options/control... multiline topic that splits effectively... light and dark mode switcher doesnt work"*

1. **MDI Tiling and Cascading (High Priority)**
   - Wire up the `win-cascade`, `win-tile-h`, and `win-tile-v` buttons in `app.js` (they already exist in `index.html` under `#window-menu`).
   - Implement functions to iterate over all open `.mdi-window`s, toggle off `isMaximized`, and calculate/set their `left`, `top`, `width`, and `height` properties based on `#workspace` dimensions.
2. **Channel Window Right-Click Context Menu**
   - Hook up an `oncontextmenu` listener on channel windows (e.g. on the `.mdi-titlebar`).
   - Expose options to access Channel Central (modes, topic, bans), Close Window, etc. (Can use `jirc.contextMenu(..., 'channel')` or a custom UI menu).
3. **Multi-line Topic UI**
   - Update `#topic` in `index.html`/`styles.css` so that long topics split effectively and are readable. Apply `white-space: pre-wrap`, a `max-height`, and `overflow-y: auto`, or build an expandable topic bar.
4. **Fix Theme Switcher**
   - The user reported the Light/Dark mode switcher doesn't work. Check the logic in `app.js` (`$('set-theme')` inside `applySettings`) and how `styles.css` handles `[data-theme="light"]`. Ensure it persists correctly and updates immediately without a reload.
5. **Menu bar + `/list` channel browser** (Lower Priority)
   - Read `322`/`323` numerics in `client.js`, buffer them, and relay to the renderer to populate a sortable `/list` UI.

Each is independent; do them as separate small PRs and keep `npm test` green. Launch the app to verify.

---

## TASK 5 — Finish Phase 3 (mSL language core)  — see ROADMAP.md Phase 3

Remaining items, highest-value first. **Add a test to `test/run-tests.js` for each.**
1. **`/goto` + labels** — in `engine.js` `runBlock`, support `:label` lines and
   `/goto label` by scanning the current block's nodes for the target; guard against
   infinite loops (reuse the while-loop 100000 guard pattern). Errors already stubbed
   at `execCommand` ("/goto is not supported").
2. **`menu` blocks → context menus** — parser already stores `menus` (script-parser.js).
   Wire them: serialize menu items for `channel`/`nick`/`query`/`menubar` types, send to
   renderer, merge into the existing nick right-click menu (`nickMenu` in app.js) and add
   channel/message menus. `$1` in a menu action = the clicked nick/channel.
3. **Regex matchtext** — `on $*:TEXT:/regex/:#:` and the `$regex/$regsub/$regml` family.
   In `matchtextMatches` (engine.js) detect `/.../flags` and use RegExp; store captures
   in ctx for `$regml`. Add identifiers in identifiers.js.
4. Keep going into **Phase 4 (hash tables + file I/O)** — the roadmap flags this as the
   biggest unlock for real-world scripts: `/hadd /hget /hdel /hload /hsave $hget $hfind`
   and `$read /write $lines`, `$readini /writeini`. Storage under `jirc-data/`.

---

## Conventions & gotchas

- **New IPC channel → whitelist it** in `src/preload.js` (`ok` array for main→renderer,
  and add a method for renderer→main). Easy to forget; silent failure if you don't.
- Renderer is sandboxed: no `require`, no Node. All privileged work goes through IPC.
- The engine holds authoritative dialog control state ("the mirror"); the renderer
  reports user interactions via `dialog-event` and re-renders from `dialog-update`.
- A second Claude session authored the dialog system; its files are
  `msl/{script-parser,engine,identifiers}.js` + dialog IPC + renderer dialog code. It is
  stable and tested — read before modifying.
- Keep `npm test` at 61+ passing. Engine changes must add coverage.
- Persisted data all lives in `app.getPath('userData')/jirc-data/`:
  `networks.json`, `vars.json`, `ignore.json`, `scripts/*.mrc`, `logs/<net>/<target>.log`.

## Quick verification checklist after each task
- `node --check` the files you touched; `npm test` stays green.
- `npm start` (or the Electron-binary workaround above) and click through the feature.
- For protocol work, the pattern in prior smoke tests: spin a fake server with Node
  `net.createServer`, drive `IrcClient` against it, assert emitted events.
