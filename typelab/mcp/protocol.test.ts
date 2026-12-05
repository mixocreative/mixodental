import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileIds } from './fileIds.mjs';
import { createLabClient, NOT_RUNNING } from './labClient.mjs';
import { createProtocol, PROTOCOL_VERSIONS } from './protocol.mjs';
import { labTools } from './tools.mjs';

/** The tools against a lab that answers what the test says, recording what was asked. */
function setup(answers: Record<string, object> = {}, { running = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'lab-mcp-'));
  const outputDir = join(base, 'output');
  mkdirSync(outputDir);
  if (running) writeFileSync(join(outputDir, 'lab-session.json'), JSON.stringify({ port: 6705, token: 't0k', pid: 1 }));
  const asked: { method: string; path: string; body: unknown; token: string | null; origin: string | null }[] = [];
  const fetchImpl = (async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    const path = new URL(url).pathname;
    asked.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : null, token: init.headers['x-lab-token'] ?? null, origin: init.headers.origin ?? null });
    return { status: 200, text: async () => JSON.stringify(answers[`${init.method} ${path}`] ?? { ok: true }) };
  }) as unknown as typeof fetch;
  const files = createFileIds({ resultsDir: join(outputDir, 'review-cache') });
  const tools = labTools({ lab: createLabClient({ outputDir, fetchImpl }), files, outputDir });
  const protocol = createProtocol({ tools, name: 'lab', version: '1', instructions: 'x' });
  const call = async (name: string, args: object = {}) => {
    const reply = await protocol.handle({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } }) as { result: { content: { text: string }[]; isError: boolean } };
    return { out: JSON.parse(reply.result.content[0]!.text), isError: reply.result.isError };
  };
  const scan = join(base, 'Jane Doe.stl');
  writeFileSync(scan, 'solid');
  return { protocol, call, asked, scan };
}

describe('the lab\'s MCP server speaks the protocol (protocol.mjs)', () => {
  it('initializes on the client\'s version when it knows it, else on its newest', async () => {
    const { protocol } = setup();
    const init = (v: string) => protocol.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: v } }) as Promise<{ result: { protocolVersion: string; capabilities: object } }>;
    expect((await init('2025-06-18')).result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} } });
    expect((await init('1999-01-01')).result.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
  });

  it('answers no notification, refuses an unknown method, and lists every tool with a schema', async () => {
    const { protocol } = setup();
    expect(await protocol.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(await protocol.handle({ jsonrpc: '2.0', id: 2, result: {} })).toBeNull();
    expect(await protocol.handle({ jsonrpc: '2.0', id: 3, method: 'resources/list' })).toMatchObject({ error: { code: -32601 } });
    const listed = await protocol.handle({ jsonrpc: '2.0', id: 4, method: 'tools/list' }) as { result: { tools: { name: string; inputSchema: { type: string } }[] } };
    expect(listed.result.tools.length).toBeGreaterThan(15);
    for (const tool of listed.result.tools) expect(tool.inputSchema.type).toBe('object');
  });
});

describe('the lab\'s tools (tools.mjs)', () => {
  it('say the lab is not running, as an error the AI can read, when there is no session', async () => {
    const { call } = setup({}, { running: false });
    expect(await call('pairs_status')).toEqual({ out: { status: 0, error: NOT_RUNNING }, isError: true });
  });

  it('send the session token and no Origin, and turn ids back into paths only on the way in', async () => {
    const { call, asked, scan } = setup({ 'POST /propose': { pairs: [], scansLeft: [] } });
    const { out } = await call('add_files', { paths: [scan] });
    const id = out.files[0].id as string;
    expect(JSON.stringify(out)).not.toContain('Jane');
    await call('propose_pairs', { scans: [id], results: [] });
    expect(asked.at(-1)).toMatchObject({ method: 'POST', path: '/propose', token: 't0k', origin: null, body: { scans: [scan], results: [] } });
  });

  it('refuse an id the session never added, without calling the lab', async () => {
    const { call, asked } = setup();
    expect((await call('match_pairs', { pairs: [{ scan: '#0000000000', result: '#1111111111' }] })).isError).toBe(true);
    expect(asked).toEqual([]);
  });

  it('scrub every answer: a lab answer naming a file reaches the AI as its id', async () => {
    const { call, scan } = setup();
    const { out } = await call('add_files', { paths: [scan] });
    const s = setup({ 'GET /pairs': { running: false, rows: [{ scan: { path: scan }, state: 'matched' }] } });
    // A second session has not been given the file: the path goes as "a file on this machine".
    expect((await s.call('pairs_status')).out.rows[0].scan.path).toBe('(a file on this machine)');
    expect(out.files[0].id).toMatch(/^#/);
  });

  it('run a scan as a job: answered at once, the result read from the run\'s own summary', async () => {
    const { call, scan } = setup({
      'GET /types': { types: [{ category: 'aligner', id: 'g', builtIn: true, stamp: '', type: { category: 'aligner', id: 'g' } }] },
      'POST /run': { ok: true, key: 'k1' },
      'GET /cache/k1/summary.json': { cases: [{ result: 'built', source: 'C:\\scans\\Jane Doe.stl', tipsPlaced: 40, printStl: 'case-001-print.stl' }] },
    });
    const { out: added } = await call('add_files', { paths: [scan] });
    const { out } = await call('run_scan', { scan: added.files[0].id, category: 'aligner', typeId: 'g', print: true });
    let status = (await call('job_status', { job: out.job })).out;
    while (status.state === 'running') status = (await call('job_status', { job: out.job })).out;
    expect(status).toMatchObject({ state: 'done', result: 'built', tipsPlaced: 40, printFile: expect.stringMatching(/case-001-print\.stl$/) });
    expect(JSON.stringify(status)).not.toContain('Jane');
  });
});
