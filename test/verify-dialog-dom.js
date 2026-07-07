'use strict';
// End-to-end dialog verification: MslEngine (main) -> serialized def ->
// renderer app.js running in jsdom -> user events -> back into the engine.
// Run with: node test/verify-dialog-dom.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { JSDOM } = require('jsdom');
const { MslEngine } = require('../src/main/msl/engine');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function check(desc, cond) {
  if (cond) { pass++; console.log(`  ok: ${desc}`); }
  else { fail++; console.log(`FAIL: ${desc}`); }
}

// ---- engine side ----
const errors = [];
const toRenderer = []; // messages the main process would send
const host = {
  echo: () => {},
  scriptError: (t) => errors.push(t),
  getActiveTarget: () => null,
  dialogOpen: (d) => toRenderer.push(['dialog-open', d]),
  dialogClose: (d) => toRenderer.push(['dialog-close', d]),
  dialogUpdate: (d) => toRenderer.push(['dialog-update', d]),
};
const engine = new MslEngine(host, fs.mkdtempSync(path.join(os.tmpdir(), 'jirc-vfy-')));
const mainSrc = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
const demo = mainSrc.match(/const DEMO_DIALOG_SCRIPT = `([\s\S]*?)`;/)[1];
engine.loadScript('demo-dialog.mrc', demo);
const client = { nick: 'Jawsh', registered: true, chan: () => null, say: () => {}, action: () => {}, notice: () => {}, sendRaw: () => {} };

// ---- renderer side (jsdom) ----
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
const win = dom.window;
const handlers = {};
const rendererOut = []; // dialogEvent payloads the renderer would send to main
win.jirc = new Proxy({}, {
  get: (t, prop) => {
    if (prop === 'on') return (ch, cb) => { handlers[ch] = cb; };
    if (prop === 'dialogEvent') {
      return (payload) => { rendererOut.push(payload); engine.handleDialogEvent(payload); pump(); };
    }
    return () => Promise.resolve([]); // every other bridge call: benign async no-op
  },
});
win.eval(fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8'));

// deliver queued engine->renderer messages like the IPC channel would
function pump() {
  while (toRenderer.length) {
    const [ch, payload] = toRenderer.shift();
    if (handlers[ch]) handlers[ch](payload);
  }
}

check('renderer registered dialog handlers',
  typeof handlers['dialog-open'] === 'function' &&
  typeof handlers['dialog-close'] === 'function' &&
  typeof handlers['dialog-update'] === 'function');

// open the demo dialog
engine.runCommand(client, null, '/demo');
pump();

const doc = win.document;
const panel = doc.querySelector('.dlg-panel');
check('panel rendered', !!panel);
check('title rendered', panel.querySelector('.dlg-titlebar span').textContent === 'jIRC — dialog demo');
check('edit prefilled from init', panel.querySelector('.dlg-edit').value === 'Jawsh');
check('list items rendered', panel.querySelectorAll('.dlg-list-item').length === 2);
check('tab bar rendered', panel.querySelectorAll('.dlg-tabs button').length === 2);
check('combo options rendered', panel.querySelectorAll('.dlg-combo option').length === 3);
const radios = [...panel.querySelectorAll('input[type=radio]')];
check('radio checked from init', radios.filter((r) => r.checked).length === 1);
check('tab-1 controls visible, tab-2 hidden',
  panel.querySelector('.dlg-list').style.display !== 'none' &&
  [...panel.querySelectorAll('.dlg-box')].every((b) => b.style.display === 'none'));

// switch to tab 2
const tab2 = panel.querySelectorAll('.dlg-tabs button')[1];
tab2.click();
check('tab switch shows tab-2 controls',
  panel.querySelector('.dlg-box').style.display !== 'none' &&
  panel.querySelector('.dlg-list').style.display === 'none');
check('tab sclick reached engine', rendererOut.some((p) => p.event === 'sclick' && p.id === 2));
panel.querySelectorAll('.dlg-tabs button')[0].click();

// type into the edit control, click Greet
const edit = panel.querySelector('.dlg-edit');
edit.value = 'World';
edit.dispatchEvent(new win.Event('input', { bubbles: true }));
check('edit event updated engine mirror',
  engine.evalText('$did(demo,11)', engine.makeCtx(client, {}, '')) === 'World');

const greet = [...panel.querySelectorAll('button.dlg-btn')].find((b) => b.textContent === 'Greet');
greet.click();
check('greet sclick appended list line (engine + DOM)',
  panel.querySelectorAll('.dlg-list-item').length === 3 &&
  [...panel.querySelectorAll('.dlg-list-item')].some((i) => i.textContent.includes('World')));

// /did -b from a script disables the button in the DOM
engine.runCommand(client, null, '/did -b demo 12');
pump();
check('did -b disables DOM button', greet.disabled === true);
engine.runCommand(client, null, '/did -e demo 12');
pump();

// /dialog -t retitles the panel
engine.runCommand(client, null, '/dialog -t demo Retitled');
pump();
check('dialog -t retitles DOM panel', panel.querySelector('.dlg-titlebar span').textContent === 'Retitled');

// click a list line -> selection + sclick (list re-renders, so re-query)
panel.querySelector('.dlg-list-item').click();
check('list click selects line', panel.querySelector('.dlg-list-item').className.includes('sel'));
check('list click updates engine .sel',
  engine.evalText('$did(demo,13).sel', engine.makeCtx(client, {}, '')) === '1');

// OK button: sclick then dialog closes (engine sends dialog-close, panel removed)
const okBtn = [...panel.querySelectorAll('button.dlg-btn')].find((b) => b.textContent === 'OK');
okBtn.click();
check('OK closes dialog (DOM removed)', !doc.querySelector('.dlg-panel'));
check('engine instance gone', engine.openDialogs.size === 0);

// reopen and close via the titlebar ×
engine.runCommand(client, null, '/demo');
pump();
const panel2 = doc.querySelector('.dlg-panel');
check('reopen works', !!panel2);
panel2.querySelector('.dlg-titlebar .close').click();
check('titlebar × closes panel + engine', !doc.querySelector('.dlg-panel') && engine.openDialogs.size === 0);

if (errors.length) console.log('script errors:', errors);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail || errors.length ? 1 : 0);
