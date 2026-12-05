// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the lab page's Compare pane and its two quiet listeners (docs/LAB-COMPARE-MCP-PLAN.md).
 *
 * THE PANE: bare scans on one side, supported results on the other, a table that pairs them, then Line up (the
 * matcher turns each result onto its scan and finds its support tips), then File into samples. The rules are
 * compareRows.mjs; the work is the server's (compareRoutes.mjs). Two ways in, on purpose:
 * - DROP a file: the browser hands over bytes and no path, so the lab keeps a COPY in its holding folder - filing moves
 *   that copy, and the owner's original stays where it was;
 * - CHOOSE files in the system's dialog: the lab gets the real path, and filing MOVES the original (copied, checked,
 *   then removed - intake.mjs).
 *
 * THE LISTENERS, always on while the page is open, one GET each every few seconds:
 * - /focus: an AI asked to show scans (show_in_lab) - they open as a new session, the same as an import;
 * - /save-request: an AI asks to save a type - a banner shows the code to read back to it, or Approve / Decline here.
 *
 * TRAP: the page script is a module that loads after this one may run - everything that needs it goes through
 * `window.labPage` (importPaths, loadCatalog, loadDrafts), set at the end of viewer.html's module, and waits for it.
 */
import { buildRows, doubledResults, fileable, fileName, rowState } from './compareRows.mjs';

const CATEGORIES = ['aligner', 'retainer', 'denture'];
const json = (response) => response.json().catch(() => ({ error: `the lab answered ${response.status}` }));
const post = (path, body) => fetch(path, { method: 'POST', body: JSON.stringify(body ?? {}) }).then(json).catch((error) => ({ error: error.message }));
const get = (path) => fetch(path).then(json).catch((error) => ({ error: error.message }));
const el = (tag, props = {}, kids = []) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
const page = () => new Promise((done) => { const wait = () => (window.labPage ? done(window.labPage) : setTimeout(wait, 100)); wait(); });

const state = { picked: { scan: [], result: [] }, staged: { scan: [], result: [] }, rows: [], status: null, types: [], poll: null };

function pane() {
  const dialog = el('dialog', { id: 'compare-pane', className: 'compare-pane' });
  dialog.dataset.ui = 'compare-pane';
  dialog.innerHTML = `
    <header><h2>Compare</h2><button type="button" class="icon-button" data-act="close" aria-label="Close" title="Close (Esc)">×</button></header>
    <p class="muted">Bare scans on the left, their supported results on the right. Pair them, line them up, then file each pair into
      samples as <code>&lt;scan&gt;.stl</code> and <code>&lt;scan&gt;-sup.stl</code>. A dropped file is a copy - your original stays where it is;
      files chosen with <b>Choose</b> are moved.</p>
    <div class="compare-drops">
      ${['scan', 'result'].map((side) => `
        <div class="compare-drop" data-side="${side}" data-ui="compare-drop-${side}">
          <div class="compare-drop-head"><strong>${side === 'scan' ? 'Bare scans' : 'Supported results'}</strong>
            <button type="button" data-act="choose" data-side="${side}" title="Choose files in the system's dialog: these are moved into samples when filed.">Choose</button></div>
          <span class="muted">${side === 'scan' ? 'as scanned: no supports, any orientation' : 'oriented and supported, as printed'} - drop STL files here</span>
          <ul data-list="${side}"></ul>
        </div>`).join('')}
    </div>
    <div class="compare-table"><table data-ui="compare-rows"><thead><tr><th>Bare scan</th><th>Supported result</th><th>Category</th><th>Type folder</th><th>New</th><th>State</th></tr></thead><tbody></tbody></table></div>
    <datalist id="compare-type-folders"></datalist>
    <footer>
      <button type="button" class="primary" data-act="lineup" data-ui="compare-lineup" title="Turn each result onto its scan and find its support tips, one pair at a time.">Line up</button>
      <button type="button" data-act="stop" data-ui="compare-stop" hidden>Stop</button>
      <button type="button" data-act="file" data-ui="compare-file" title="Move each lined-up pair into samples/&lt;category&gt;/&lt;type&gt;/. Nothing already there is overwritten.">File into samples</button>
      <button type="button" data-act="open" data-ui="compare-open-session" title="Open the lined-up scans in the lab as a session, to run and tune a type on them.">Open in lab</button>
      <button type="button" class="danger" data-act="clear" data-ui="compare-clear" title="Empty the lab's holding folder of dropped copies. Chosen files are only taken off the list.">Clear</button>
      <span class="muted" data-ui="compare-status" role="status"></span>
    </footer>`;
  document.body.append(dialog);
  return dialog;
}

const dialog = pane();
const say = (words) => { dialog.querySelector('[data-ui="compare-status"]').textContent = words; };
const allOf = (side) => [...state.staged[side], ...state.picked[side]];

async function refresh({ propose = false } = {}) {
  const staged = await get('/staged');
  if (!staged.error) state.staged = { scan: staged.scan ?? [], result: staged.result ?? [] };
  let proposal;
  if (propose && allOf('scan').length && allOf('result').length) proposal = await post('/propose', { scans: allOf('scan'), results: allOf('result') });
  state.rows = buildRows({ scans: allOf('scan'), results: allOf('result'), proposal: proposal?.error ? undefined : proposal, previous: state.rows });
  draw();
}

function draw() {
  for (const side of ['scan', 'result']) {
    dialog.querySelector(`[data-list="${side}"]`).replaceChildren(...allOf(side).map((path) => el('li', { textContent: fileName(path), title: path })));
  }
  const doubled = doubledResults(state.rows);
  const results = allOf('result');
  const body = dialog.querySelector('tbody');
  body.replaceChildren(...state.rows.map((row) => {
    const { state: s, words } = rowState(row, state.status);
    const partner = el('select', {}, [el('option', { value: '', textContent: '(none)' }), ...results.map((r) => el('option', { value: r, textContent: fileName(r), selected: r === row.result }))]);
    partner.addEventListener('change', () => { row.result = partner.value || null; draw(); });
    if (row.result && doubled.has(row.result)) partner.classList.add('compare-doubled');
    const category = el('select', {}, CATEGORIES.map((c) => el('option', { value: c, textContent: c, selected: c === row.category })));
    category.addEventListener('change', () => { row.category = category.value; });
    const type = el('input', { value: row.type, placeholder: 'g', spellcheck: false });
    type.setAttribute('list', 'compare-type-folders');
    type.addEventListener('input', () => { row.type = type.value.trim().toLowerCase(); });
    const fresh = el('input', { type: 'checkbox', checked: row.newType, title: 'Create this type folder: it is new.' });
    fresh.addEventListener('change', () => { row.newType = fresh.checked; });
    const cell = (...kids) => el('td', {}, kids);
    return el('tr', { className: `compare-${s}` }, [cell(el('span', { textContent: fileName(row.scan), title: row.scan })), cell(partner), cell(category), cell(type), cell(fresh), cell(el('span', { textContent: words }))]);
  }));
  dialog.querySelector('#compare-type-folders').replaceChildren(...state.types.map((t) => el('option', { value: t.split('/')[1] })));
  const running = Boolean(state.status?.running);
  dialog.querySelector('[data-act="stop"]').hidden = !running;
  dialog.querySelector('[data-act="lineup"]').disabled = running;
}

async function pollPairs() {
  state.status = await get('/pairs');
  draw();
  if (state.status?.running) { state.poll = setTimeout(pollPairs, 1500); return; }
  state.poll = null;
  // Counted over THIS table's pairs: the server's last line-up may be of other files (an AI's, an earlier batch).
  const states = state.rows.filter((row) => row.result).map((row) => rowState(row, state.status).state);
  if (states.some((s) => s !== 'paired')) say(`${states.filter((s) => s === 'matched').length} of ${states.length} lined up.`);
}

async function lineUp() {
  const paired = state.rows.filter((row) => row.result);
  if (paired.length === 0) { say('Pair at least one scan with its supported result first.'); return; }
  if (doubledResults(paired).size) { say('A supported result is paired with two scans - each result goes with one scan.'); return; }
  const started = await post('/pairs', { pairs: paired.map((row) => ({ scan: row.scan, result: row.result })) });
  if (started.error) { say(started.error); return; }
  say(`Lining up ${paired.length} pair(s)...`);
  pollPairs();
}

async function fileRows() {
  const ready = fileable(state.rows, state.status);
  if (ready.length === 0) { say('Nothing to file: a pair must be lined up and have a type folder name.'); return; }
  const done = await post('/intake', { rows: ready.map(({ scan, result, category, type, newType }) => ({ scan, result, category, type, newType })) });
  if (done.error) { say(done.error); return; }
  const filed = (done.rows ?? []).filter((r) => r.outcome === 'filed');
  const notFiled = (done.rows ?? []).filter((r) => r.outcome !== 'filed');
  for (const side of ['scan', 'result']) state.picked[side] = state.picked[side].filter((p) => !filed.some((r) => r[side] === p));
  state.rows = state.rows.filter((row) => !filed.some((r) => r.scan === row.scan));
  say(`${filed.length} pair(s) filed.${notFiled.length ? ` Not filed: ${notFiled.map((r) => `${fileName(r.scan)} - ${r.reason}`).join('; ')}` : ''} ${done.note ?? ''}`);
  await loadTypeFolders();
  refresh();
}

async function loadTypeFolders() {
  const read = await get('/samples');
  state.types = read.types ?? [];
}

async function upload(side, files) {
  for (const file of files) {
    say(`Copying ${file.name}...`);
    const kept = await fetch(`/stage?side=${side}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }).then(json).catch((error) => ({ error: error.message }));
    if (kept.error) { say(`${file.name}: ${kept.error}`); return; }
  }
  say('');
  refresh({ propose: true });
}

dialog.addEventListener('click', async (event) => {
  const act = event.target.closest('[data-act]')?.dataset.act;
  if (act === 'close') dialog.close();
  if (act === 'lineup') lineUp();
  if (act === 'stop') post('/pairs-stop');
  if (act === 'file') fileRows();
  if (act === 'clear') { await post('/stage-clear'); state.picked = { scan: [], result: [] }; state.rows = []; refresh(); }
  if (act === 'choose') {
    const side = event.target.closest('[data-act]').dataset.side;
    const picked = await post('/pick-files');
    if (picked.error) { say(picked.error); return; }
    state.picked[side] = [...new Set([...state.picked[side], ...(picked.paths ?? [])])];
    refresh({ propose: true });
  }
  if (act === 'open') {
    const lined = state.rows.filter((row) => rowState(row, state.status).state === 'matched');
    if (lined.length === 0) { say('Line up a pair first.'); return; }
    dialog.close();
    const lab = await page();
    lab.importPaths(lined.map((row) => row.scan), lined[0].category === 'denture' ? 'denture' : 'aligner');
  }
});
// A drop anywhere in the pane but its two areas is nothing - it must not reach the page's own drop (an earlier result folder).
dialog.addEventListener('dragover', (event) => { event.preventDefault(); event.stopPropagation(); });
dialog.addEventListener('drop', (event) => { event.preventDefault(); event.stopPropagation(); });
for (const drop of dialog.querySelectorAll('.compare-drop')) {
  drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('compare-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('compare-over'));
  drop.addEventListener('drop', (event) => {
    // The page's own drop (an earlier result folder) must not also take these files.
    event.preventDefault();
    event.stopPropagation();
    drop.classList.remove('compare-over');
    upload(drop.dataset.side, [...event.dataTransfer.files]);
  });
}

document.getElementById('compare-open')?.addEventListener('click', async () => {
  dialog.showModal();
  await loadTypeFolders();
  await refresh({ propose: true });
  pollPairs();
});

/* THE LISTENERS. The first read only notes where things stand, so an ask made before this page opened is not replayed. */
let seenFocus = null;
async function listenFocus() {
  const focus = await get('/focus');
  if (typeof focus.seq === 'number') {
    if (seenFocus !== null && focus.seq > seenFocus && focus.paths?.length) (await page()).importPaths(focus.paths, focus.category);
    seenFocus = focus.seq;
  }
  setTimeout(listenFocus, 3000);
}

const banner = el('div', { className: 'save-ask', hidden: true });
banner.dataset.ui = 'save-ask';
banner.setAttribute('role', 'alert');
document.body.append(banner);
// The ask on screen (its time), or 'result' while the outcome of Approve waits for OK - the next poll finds no ask
// then, and must not take the answer away before it is read.
let shownAsk = null;
async function listenSave() {
  const read = await get('/save-request');
  const ask = read.pending;
  if (!ask) { if (shownAsk !== 'result') { banner.hidden = true; shownAsk = null; } }
  else if (shownAsk !== ask.at) {
    shownAsk = ask.at;
    banner.replaceChildren(
      el('span', { textContent: `An AI asks to save the ${ask.category} type "${ask.name}" (${ask.id}). Read it this code if you agree: ` }),
      el('b', { className: 'save-code', textContent: ask.code ?? '' }),
      el('button', { type: 'button', className: 'primary', textContent: 'Approve', onclick: async () => {
        const saved = await post('/save-confirm', { code: ask.code });
        shownAsk = 'result';
        banner.replaceChildren(el('span', { textContent: saved.error ? `Not saved: ${saved.error}` : saved.same ? 'Nothing new to save: it is the same as the save in force.' : `Saved as ${saved.path}. ${saved.note ?? ''}` }),
          el('button', { type: 'button', textContent: 'OK', onclick: () => { banner.hidden = true; shownAsk = null; } }));
        (await page()).loadCatalog?.();
      } }),
      el('button', { type: 'button', textContent: 'Decline', onclick: async () => { await post('/save-decline'); banner.hidden = true; } }),
    );
    banner.hidden = false;
  }
  setTimeout(listenSave, 3000);
}
listenFocus();
listenSave();
