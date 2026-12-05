// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the Type Lab's tools for an AI, any AI that speaks MCP (owner, 2026-12-05: "AI and MCP agnostic"). Each tool
 * is one call to the running lab (labClient.mjs) - the lab does the work and keeps its own rules; nothing here
 * writes a file. Every answer passes through fileIds.scrub, so the AI names scans by content id only.
 *
 * The order an AI follows (docs/LAB-COMPARE-MCP-PLAN.md, "The AI's path"):
 *   add_files -> propose_pairs -> match_pairs -> pairs_status -> (ask the owner each pair's category and type) ->
 *   file_pairs -> fit_start / fit_status -> run_scan / job_status -> show_in_lab -> keep_draft or request_save ->
 *   (the owner reads the code on the lab page) -> confirm_save.
 *
 * WHAT AN AI CANNOT DO HERE, by design: save a type without the code the lab page shows (compareRoutes.mjs); add a
 * category (a code change - category_steps says what it takes); delete or overwrite anything (the lab only adds).
 * Runs are review results, not print files to trust blind: a print file comes back with that said beside it.
 */
import { join } from 'node:path';

const ids = { type: 'array', items: { type: 'string' }, description: 'content ids from add_files or list_staged' };
const typeFile = { type: 'object', description: 'a whole type file, as get_type or fit_status gives it' };

/** Long runs (a build is up to 15 minutes) are answered at once with a job number; job_status says how they went. */
function createJobs() {
  const jobs = new Map();
  let next = 1;
  return {
    start(promise) {
      const job = next++;
      jobs.set(job, { state: 'running' });
      promise.then((value) => jobs.set(job, { state: 'done', ...value }), (error) => jobs.set(job, { state: 'failed', error: error.message }));
      return job;
    },
    get: (job) => jobs.get(Number(job)),
  };
}

/**
 * @param {{ lab: ReturnType<import('./labClient.mjs').createLabClient>, files: ReturnType<import('./fileIds.mjs').createFileIds>, outputDir: string }} deps
 * @returns {{ name: string, description: string, inputSchema: object, run: (args: any) => Promise<object> }[]}
 */
export function labTools({ lab, files, outputDir }) {
  const jobs = createJobs();
  const pathsOf = (list) => {
    const paths = (Array.isArray(list) ? list : []).map((id) => files.pathOf(id));
    const unknown = (Array.isArray(list) ? list : []).filter((_, k) => !paths[k]);
    return unknown.length ? { error: `not added in this session: ${unknown.join(', ')} - add_files or list_staged first` } : { paths };
  };
  /** The catalog entry of a saved or built-in type. */
  async function typeEntry(category, id) {
    const read = await lab.call('GET', '/types');
    if (read.error) return { error: read.error };
    return read.types?.find((t) => t.category === category && t.id === id) ?? { error: `no ${category} type "${id}" - list_types shows them` };
  }
  /** What a finished run left: the summary's case row, its page link, and the print file when one was asked for. */
  async function runResult(key) {
    const summary = await lab.call('GET', `/cache/${key}/summary.json`);
    const row = summary.cases?.[0];
    if (!row) return { error: 'the run finished but its summary could not be read' };
    const { result, reason, explanation, verdict, crossings, uncertain, islandsUnresolved, tipsPlaced, tipsLeftOut, tipsLeftOutReasons,
      printAngleDeg, targetState, ownerAreaCoveredPct, outsideOwnerAreaPct, printStl, printReason } = row;
    return { result, reason, explanation, verdict, crossings, uncertain, islandsUnresolved, tipsPlaced, tipsLeftOut, tipsLeftOutReasons,
      printAngleDeg, targetState, ownerAreaCoveredPct, outsideOwnerAreaPct,
      view: lab.url(`/cache/${key}/`),
      ...(printStl ? { printFile: join(outputDir, 'review-cache', key, printStl), printNote: 'A review result: the owner checks it before printing.' } : {}),
      ...(printReason ? { printRefused: printReason } : {}) };
  }

  const tools = [
    {
      name: 'lab_status', description: 'Is the Type Lab running; what is it doing (runs, the pairing, a save waiting for the owner).',
      inputSchema: { type: 'object', properties: {} },
      run: async () => {
        const health = await lab.call('GET', '/health');
        if (health.error || health.app !== 'mixodental-type-lab') return { running: false, error: health.error ?? 'something else answers on the lab\'s port' };
        const [jobsNow, pairs, save] = await Promise.all([lab.call('GET', '/jobs'), lab.call('GET', '/pairs'), lab.call('GET', '/save-request')]);
        return { running: true, page: lab.url('/'), runs: jobsNow.jobs ?? [], pairing: pairs.none ? 'none' : { running: pairs.running, rows: pairs.rows?.length ?? 0 }, saveWaiting: save.pending ?? null };
      },
    },
    {
      name: 'add_files', description: 'Hand in scan files by their full paths on this machine (STL, GLB, glTF). Answers a content id for each; every other tool takes ids. A file whose name ends in -sup is a supported result.',
      inputSchema: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } } }, required: ['paths'] },
      run: async ({ paths }) => ({ files: (Array.isArray(paths) ? paths : []).map((path, k) => ({ given: k + 1, ...files.add(path) })) }),
    },
    {
      name: 'list_staged', description: 'The files the owner dropped on the lab page\'s compare pane, by side (scan = bare, result = supported), as content ids.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => {
        const staged = await lab.call('GET', '/staged-ids');
        if (staged.error) return staged;
        for (const side of ['scan', 'result']) for (const f of staged[side] ?? []) files.remember(f.id, f.path);
        return { scan: (staged.scan ?? []).map((f) => f.id), result: (staged.result ?? []).map((f) => f.id) };
      },
    },
    {
      name: 'list_samples', description: 'Every filed sample by category/type folder: content id, and whether its supported target is filed beside it.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => lab.call('GET', '/samples'),
    },
    {
      name: 'propose_pairs', description: 'Pair bare scans with supported results by name (scan "x" with "x" or "x-sup"). A proposal only: show it to the owner, who confirms or corrects it.',
      inputSchema: { type: 'object', properties: { scans: ids, results: ids }, required: ['scans', 'results'] },
      run: async ({ scans, results }) => {
        const a = pathsOf(scans); const b = pathsOf(results);
        if (a.error || b.error) return { error: a.error ?? b.error };
        return lab.call('POST', '/propose', { scans: a.paths, results: b.paths });
      },
    },
    {
      name: 'match_pairs', description: 'Line up confirmed pairs in the background: each supported result is turned onto its bare scan and its support tips are found. One pairing at a time; pairs_status follows it.',
      inputSchema: { type: 'object', properties: { pairs: { type: 'array', items: { type: 'object', properties: { scan: { type: 'string' }, result: { type: 'string' } }, required: ['scan', 'result'] } } }, required: ['pairs'] },
      run: async ({ pairs }) => {
        const list = Array.isArray(pairs) ? pairs : [];
        const both = pathsOf(list.flatMap((p) => [p.scan, p.result]));
        if (both.error) return { error: both.error };
        return lab.call('POST', '/pairs', { pairs: list.map((_, k) => ({ scan: both.paths[k * 2], result: both.paths[k * 2 + 1] })) });
      },
    },
    {
      name: 'pairs_status', description: 'How each pair went: matched (gap in mm, tips found), refused (why, and what usually causes it), failed, or still waiting.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => lab.call('GET', '/pairs'),
    },
    {
      name: 'file_pairs', description: 'File matched pairs into samples/<category>/<type>/ as <scan name>.stl and <scan name>-sup.stl, moving them there (copied, checked, then the originals removed). Ask the owner each pair\'s category and type first; newType: true creates the type folder.',
      inputSchema: { type: 'object', properties: { rows: { type: 'array', items: { type: 'object', properties: { scan: { type: 'string' }, result: { type: 'string' }, category: { type: 'string', enum: ['aligner', 'retainer', 'denture'] }, type: { type: 'string' }, newType: { type: 'boolean' } }, required: ['scan', 'result', 'category', 'type'] } } }, required: ['rows'] },
      run: async ({ rows }) => {
        const list = Array.isArray(rows) ? rows : [];
        const both = pathsOf(list.flatMap((r) => [r.scan, r.result]));
        if (both.error) return { error: both.error };
        return lab.call('POST', '/intake', { rows: list.map((r, k) => ({ ...r, scan: both.paths[k * 2], result: both.paths[k * 2 + 1] })) });
      },
    },
    {
      name: 'list_types', description: 'Every type the lab knows (built-in and saved), by category: id, name, whether built-in, and when it was saved.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => {
        const read = await lab.call('GET', '/types');
        if (read.error) return { error: read.error };
        return { types: (read.types ?? []).map(({ category, id, name, builtIn, stamp }) => ({ category, id, name, builtIn, stamp })), refused: read.refused ?? [] };
      },
    },
    {
      name: 'get_type', description: 'One type\'s whole type file, to edit and run, fit from, or save under a new id.',
      inputSchema: { type: 'object', properties: { category: { type: 'string' }, id: { type: 'string' } }, required: ['category', 'id'] },
      run: async ({ category, id }) => {
        const entry = await typeEntry(category, id);
        return entry.error ? entry : { builtIn: entry.builtIn, stamp: entry.stamp, type: entry.type };
      },
    },
    {
      name: 'run_scan', description: 'Build supports on one scan with a type (a saved one by id, or a whole edited type file). Answers a job number at once; job_status gives the result. print: true also writes the printable STL (model + supports on the plate) for the owner.',
      inputSchema: { type: 'object', properties: { scan: { type: 'string' }, category: { type: 'string', enum: ['aligner', 'denture'] }, typeId: { type: 'string' }, type: typeFile, print: { type: 'boolean' } }, required: ['scan', 'category'] },
      run: async ({ scan, category, typeId, type, print }) => {
        const source = files.pathOf(scan);
        if (!source) return { error: `not added in this session: ${scan}` };
        let body;
        if (type) body = { kind: category, source, type, print: print === true };
        else {
          const entry = await typeEntry(category, typeId);
          if (entry.error) return entry;
          body = { kind: category, source, type: entry.type, builtIn: entry.builtIn, print: print === true };
        }
        const job = jobs.start(lab.call('POST', '/run', body).then(async (ran) => (ran.ok ? runResult(ran.key) : { error: ran.error ?? 'the run did not finish' })));
        return { job, note: 'A build takes from seconds to a few minutes. Ask job_status.' };
      },
    },
    {
      name: 'job_status', description: 'The state of a run started with run_scan: running, done (with its result), or failed (with why).',
      inputSchema: { type: 'object', properties: { job: { type: 'number' } }, required: ['job'] },
      run: async ({ job }) => jobs.get(job) ?? { error: `no job ${job} in this session` },
    },
    {
      name: 'fit_start', description: 'Search for the node settings that come closest to the supported targets: starts from a type and tries variations on the given scans (each must have its -sup target filed beside it). Never saves. One fit at a time.',
      inputSchema: { type: 'object', properties: { category: { type: 'string', enum: ['aligner', 'denture'] }, typeId: { type: 'string' }, type: typeFile, scans: ids }, required: ['category', 'scans'] },
      run: async ({ category, typeId, type, scans }) => {
        const listed = pathsOf(scans);
        if (listed.error) return listed;
        const start = type ?? (await typeEntry(category, typeId)).type;
        if (!start) return { error: `give a type file or a ${category} type id` };
        return lab.call('POST', '/fit', { kind: category, type: start, scans: listed.paths });
      },
    },
    {
      name: 'fit_status', description: 'The fit\'s progress lines and, when it is done, its scores and the winning type file.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => {
        const read = await lab.call('GET', '/fit');
        return read.none ? read : { running: read.running, error: read.error, lines: (read.lines ?? []).slice(-20), result: read.result, winner: read.winner };
      },
    },
    {
      name: 'fit_stop', description: 'Stop the running fit.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => lab.call('POST', '/fit-stop'),
    },
    {
      name: 'show_in_lab', description: 'Open these scans on the owner\'s lab page, in a new session, so the owner sees what you are talking about.',
      inputSchema: { type: 'object', properties: { scans: ids, category: { type: 'string', enum: ['aligner', 'denture'] } }, required: ['scans', 'category'] },
      run: async ({ scans, category }) => {
        const listed = pathsOf(scans);
        return listed.error ? listed : lab.call('POST', '/focus', { paths: listed.paths, category });
      },
    },
    {
      name: 'keep_draft', description: 'Keep a type file as an unsaved draft the owner opens on the lab page (it replaces any draft of that id).',
      inputSchema: { type: 'object', properties: { type: typeFile }, required: ['type'] },
      run: async ({ type }) => lab.call('POST', '/draft', { key: `${type?.category}-${type?.id}`, draft: type }),
    },
    {
      name: 'request_save', description: 'Ask to save a type file into types/ (a new type, or a new save of one). The lab page then shows the owner a six-digit code; the owner reads it to you, or approves on the page. It must have run on at least one scan as it stands.',
      inputSchema: { type: 'object', properties: { type: typeFile, openedStamp: { type: 'string', description: 'the stamp get_type gave, when this revises a saved type' } }, required: ['type'] },
      run: async ({ type, openedStamp }) => lab.call('POST', '/save-request', { draft: type, openedStamp }),
    },
    {
      name: 'confirm_save', description: 'Save the waiting type with the code the owner read from the lab page. A wrong code drops the request.',
      inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
      run: async ({ code }) => lab.call('POST', '/save-confirm', { code }),
    },
    {
      name: 'category_steps', description: 'What adding a new category takes (it is a code change), and where its placeholder icon goes.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => lab.call('GET', '/category-steps'),
    },
  ];
  // Every answer, whatever the tool, leaves without a file name the AI was not given as an id.
  return tools.map((tool) => ({ ...tool, run: async (args) => files.scrub(await tool.run(args ?? {})) }));
}
