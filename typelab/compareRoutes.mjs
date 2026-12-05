// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the lab server's routes for the compare pane and for an AI (docs/LAB-COMPARE-MCP-PLAN.md): bring files in,
 * pair and line them up, file them into samples/, show a case on the page, and save a type only with the owner's
 * code. serve.mjs routes a request here first; `handle` answers true when it took the request.
 *
 *   GET  /health          { app, port } - lets a client tell this lab from another program on the port
 *   POST /stage?side=&name=  one dropped file's raw bytes into the holding folder (stagedFiles.mjs)
 *   GET  /staged          the held files by side          POST /stage-clear   empty the holding folder
 *   GET  /staged-ids      the same with each file's content id (for the MCP server, which passes on ids only)
 *   POST /propose         { scans, results } paths -> pairs proposed by name (pairProposal.mjs)
 *   POST /pairs           { pairs: [{ scan, result }] } start lining them up (pairJob.mjs)
 *   GET  /pairs           the rows as they stand          POST /pairs-stop
 *   POST /intake          { rows: [{ scan, result, category, type, newType }] } file matched pairs (intake.mjs)
 *   GET  /samples         every filed sample by category and type, with its target when it has one
 *   POST /focus           { paths, category } ask the page to open these scans   GET /focus  the latest ask
 *   POST /save-request    { draft, openedStamp } an AI asks to save a type: the page shows a code
 *   GET  /save-request    the pending ask (with its code, for the page)
 *   POST /save-confirm    { code } the code read back saves it (the page's Approve sends it too)
 *   POST /save-decline    drop the pending ask
 *   GET  /category-steps  what adding a category takes, and where its placeholder icon goes
 *
 * WHY A CODE TO SAVE (owner, 2026-12-05: an AI may save "once I say yes"): the server cannot see a chat, so "the owner
 * said yes" is only true when the AI holds something only the lab page showed. The code is shown on the page, used
 * once, and dies with the next ask. The page's own Approve button is the same act without the AI in between.
 *
 * Every route that reads or writes files outside typelab/output/ is refused under --lan (as /import already is).
 */
import { randomInt } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { applyIntake, contentId, hashFile, planIntake } from './intake.mjs';
import { proposePairs } from './pairProposal.mjs';
import { createPairJob } from './pairJob.mjs';
import { clearStaged, listStaged, stageUpload } from './stagedFiles.mjs';
import { samplesIndex, SAMPLES } from '../scripts/samples.mjs';

/** What `/category-steps` answers: the owner's question "where is the dummy icon" lands here. */
export const CATEGORY_STEPS = {
  steps: [
    'A category is code, reviewed like any change (src/components/README.md, "Adding a category").',
    'It runs on an existing engine pipeline - aligner or denture - unless it prints differently from both; then the engine needs a new kind first (a mixo-geocore request).',
    'Add its name to TypeCategory and TYPE_CATEGORIES and its pipeline to engineKindOf (src/dentalTypes/typeFile.ts), and a row to CATEGORY_TABLE (src/components/purposes.ts).',
    'Add its label in both locales (src/locales/ja.ts, src/locales/zh-Hant.ts; Taiwan wording).',
    'Copy src/ui/assets/art/generic.svg to src/ui/assets/art/<category>.svg as its placeholder icon - purposes.test.ts fails without one. Replace that file with the real icon when it is drawn.',
    'Add it to the lab server\'s category checks (typelab/serve.mjs saveDraft and the draft keys) and to typelab/intake.mjs INTAKE_CATEGORIES.',
    'Its types are then data: save them from the lab into types/<category>/.',
  ],
  placeholderIcon: 'src/ui/assets/art/<category>.svg (start from src/ui/assets/art/generic.svg)',
};

/**
 * @param {{ port: () => number, lan: boolean, outputDir: string, readBody: Function, sendJson: Function,
 *   saveType: (ask: object) => Promise<{ code: number, payload: object }>, samplesRoot?: string }} deps
 */
export function createCompareRoutes({ port, lan, outputDir, readBody, sendJson, saveType, samplesRoot = SAMPLES }) {
  const stagingDir = join(outputDir, 'intake-staging');
  const intakeLog = join(outputDir, 'intake.jsonl');
  clearStaged(stagingDir); // a holding area, not a library: nothing survives a restart (patient data)
  const pairing = createPairJob();
  let focus = { seq: 0, paths: [], category: null };
  let pendingSave = null;

  const isStaged = (path) => resolve(path).toLowerCase().startsWith(resolve(stagingDir).toLowerCase() + sep);
  const isFile = (path) => typeof path === 'string' && existsSync(path) && statSync(path).isFile();
  const offline = (response) => { sendJson(response, 403, { error: 'this is off while the lab is open to the network (--lan): it reads or moves files on this machine' }); return true; };

  function intake(request, response) {
    readBody(request, (ask) => {
      const rows = Array.isArray(ask?.rows) ? ask.rows : [];
      if (rows.length === 0) { sendJson(response, 400, { error: 'no rows to file' }); return; }
      // The server's own rows are the truth for "matched" and for the contents: a client cannot claim a match.
      const lined = pairing.status().rows ?? [];
      const same = (a, b) => typeof a === 'string' && resolve(a).toLowerCase() === resolve(b).toLowerCase();
      const confirmed = rows.map((row) => {
        const done = lined.find((r) => same(row.scan, r.scan.path) && same(row.result, r.result.path));
        return { scan: { path: String(row.scan ?? ''), sha256: done?.scan.sha256 ?? '', staged: isStaged(String(row.scan ?? '')) },
          result: { path: String(row.result ?? ''), sha256: done?.result.sha256 ?? '', staged: isStaged(String(row.result ?? '')) },
          category: String(row.category ?? ''), type: String(row.type ?? ''), newType: row.newType === true, matched: done?.state === 'matched' };
      });
      const { index, types } = samplesIndex(samplesRoot);
      const plan = planIntake(confirmed, { root: samplesRoot, index, exists: existsSync, typeFolders: types });
      const done = applyIntake(plan, { log: intakeLog });
      const filed = done.some((step) => step.outcome === 'filed');
      sendJson(response, 200, { rows: done.map((step) => ({ scan: step.row.scan.path, result: step.row.result.path, outcome: step.outcome, reason: step.reason,
        filedAs: step.outcome === 'filed' ? step.files.map((f) => f.to) : [] })),
      ...(filed ? { note: 'A newly filed scan has no real-scan baseline yet: the next `npm run gate:real` lists it until it is updated on purpose.' } : {}) });
    });
  }

  function saveRequest(request, response) {
    readBody(request, (ask) => {
      const draft = ask?.draft;
      if (!draft || typeof draft !== 'object' || typeof draft.id !== 'string') { sendJson(response, 400, { error: 'send the whole type file to save' }); return; }
      pendingSave = { code: String(randomInt(100000, 1000000)), ask: { draft, openedStamp: ask.openedStamp ?? null }, at: new Date().toISOString() };
      sendJson(response, 200, { ok: true, waiting: 'The lab page now shows a six-digit code. Ask the owner to read it to you, then send it to /save-confirm - or the owner approves on the page.' });
    });
  }
  function saveConfirm(request, response) {
    readBody(request, async (ask) => {
      if (!pendingSave) { sendJson(response, 409, { error: 'nothing is waiting to be saved - ask again' }); return; }
      if (String(ask?.code ?? '') !== pendingSave.code) {
        pendingSave = null; // one wrong code ends the ask: a guess never gets a second try
        sendJson(response, 403, { error: 'that is not the code the page showed - the ask is dropped; ask again' });
        return;
      }
      const { ask: saveAsk } = pendingSave;
      pendingSave = null;
      const { code, payload } = await saveType(saveAsk);
      sendJson(response, code, { ...payload, ...(code === 200 && !payload.same ? { note: 'The app loads it after its next reload or build (types are bundled). Saves are not committed: commit types/ to keep it.' } : {}) });
    });
  }

  function samplesList(response) {
    const { types, byType } = samplesIndex(samplesRoot);
    sendJson(response, 200, { root: samplesRoot, types: [...types].sort(), samples: byType });
  }

  /** @returns {boolean} true when this module answered the request */
  function handle(request, response, path) {
    const { method } = request;
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (method === 'GET' && path === '/health') { sendJson(response, 200, { app: 'mixodental-type-lab', port: port() }); return true; }
    if (method === 'GET' && path === '/category-steps') { sendJson(response, 200, CATEGORY_STEPS); return true; }
    if (method === 'GET' && path === '/focus') { sendJson(response, 200, focus); return true; }
    if (method === 'GET' && path === '/save-request') {
      // The code goes to the lab PAGE only: a browser marks its own same-origin request `Sec-Fetch-Site: same-origin`, a
      // header page scripts cannot set. TRAP: not Origin - a browser leaves Origin off a same-origin GET, and the page
      // then lost its own code (seen 2026-12-06).
      // LIMIT, said plainly: this stops an AI that works through the MCP tools. A program on this machine can send any
      // header it likes - an AI with its own shell could equally write types/ by hand - so the code is the owner's
      // yes for the tools, not a lock against the machine's own user.
      const forPage = request.headers['sec-fetch-site'] === 'same-origin';
      sendJson(response, 200, { pending: pendingSave ? { ...(forPage ? { code: pendingSave.code } : {}), id: pendingSave.ask.draft.id, category: pendingSave.ask.draft.category, name: pendingSave.ask.draft.profile?.name?.en ?? pendingSave.ask.draft.id, at: pendingSave.at } : null });
      return true;
    }
    if (method === 'POST' && path === '/save-request') { saveRequest(request, response); return true; }
    if (method === 'POST' && path === '/save-confirm') { saveConfirm(request, response); return true; }
    if (method === 'POST' && path === '/save-decline') { pendingSave = null; sendJson(response, 200, { ok: true }); return true; }
    if (method === 'GET' && path === '/pairs') { sendJson(response, 200, pairing.status()); return true; }
    if (method === 'POST' && path === '/pairs-stop') { sendJson(response, 200, pairing.stop()); return true; }
    const touchesFiles = ['/stage', '/staged', '/staged-ids', '/stage-clear', '/propose', '/pairs', '/intake', '/samples', '/focus'];
    if (!touchesFiles.includes(path) || !['GET', 'POST'].includes(method)) return false;
    if (lan) return offline(response);
    if (method === 'GET' && path === '/staged') { sendJson(response, 200, listStaged(stagingDir)); return true; }
    if (method === 'GET' && path === '/staged-ids') {
      // For the MCP server: each held file with its content id, which is all it passes on to the AI.
      const staged = listStaged(stagingDir);
      sendJson(response, 200, Object.fromEntries(Object.entries(staged).map(([side, paths]) => [side, paths.map((p) => ({ id: contentId(hashFile(p)), path: p }))])));
      return true;
    }
    if (method === 'GET' && path === '/samples') { samplesList(response); return true; }
    if (method === 'POST' && path === '/stage-clear') { clearStaged(stagingDir); sendJson(response, 200, listStaged(stagingDir)); return true; }
    if (method === 'POST' && path === '/stage') {
      stageUpload(request, { dir: stagingDir, side: url.searchParams.get('side'), name: url.searchParams.get('name'), declaredBytes: Number(request.headers['content-length']) })
        .then((kept) => sendJson(response, kept.code ?? 200, kept));
      return true;
    }
    if (method === 'POST' && path === '/propose') {
      readBody(request, (ask) => sendJson(response, 200, proposePairs((ask?.scans ?? []).filter(isFile), (ask?.results ?? []).filter(isFile))));
      return true;
    }
    if (method === 'POST' && path === '/pairs') {
      readBody(request, (ask) => {
        const pairs = Array.isArray(ask?.pairs) ? ask.pairs : [];
        const missing = pairs.flatMap((p) => [p?.scan, p?.result]).filter((p) => !isFile(p));
        if (missing.length > 0) { sendJson(response, 400, { error: `${missing.length} file(s) are not on this machine any more` }); return; }
        const started = pairing.start(pairs.map((p) => ({ scan: resolve(p.scan), result: resolve(p.result) })));
        sendJson(response, started.error ? 409 : 200, started);
      });
      return true;
    }
    if (method === 'POST' && path === '/intake') { intake(request, response); return true; }
    if (method === 'POST' && path === '/focus') {
      readBody(request, (ask) => {
        const paths = (Array.isArray(ask?.paths) ? ask.paths : []).filter((p) => typeof p === 'string' && existsSync(p));
        if (paths.length === 0) { sendJson(response, 400, { error: 'nothing to show: no path is on this machine' }); return; }
        focus = { seq: focus.seq + 1, paths, category: ask.category === 'denture' ? 'denture' : 'aligner' };
        sendJson(response, 200, { ok: true, shown: 'The lab page opens these scans in a new session within a few seconds.' });
      });
      return true;
    }
    return false;
  }

  return { handle, stagingDir };
}
