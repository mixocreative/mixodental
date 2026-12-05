#!/usr/bin/env node
// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the Type Lab's MCP server on stdio - what an AI client starts (`node typelab/mcp/server.mjs`; `.mcp.json`
 * at the repo root). It reaches the lab the owner has open (`npm run review`); start the lab first. README.md beside
 * this file says how to connect any client.
 *
 * TRAP: stdout is the protocol. Anything else printed there breaks the client's connection - log to stderr only. That
 * is also why there is no `npm run` script for it: npm prints its own banner lines to stdout before the server starts.
 */
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFileIds } from './fileIds.mjs';
import { createLabClient } from './labClient.mjs';
import { createProtocol } from './protocol.mjs';
import { labTools } from './tools.mjs';

const outputDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'output');
const files = createFileIds({ resultsDir: join(outputDir, 'review-cache') });
const protocol = createProtocol({
  name: 'mixodental-type-lab',
  version: '1',
  tools: labTools({ lab: createLabClient({ outputDir }), files, outputDir }),
  instructions: [
    'The mixoDental Type Lab: compare bare dental scans with supported results, file them as samples, fit node settings to them, run builds, and save types.',
    'Scans are patient data: you name them by content id (add_files gives ids), never by file name.',
    'Ask the owner each pair\'s category and type before file_pairs. A type is saved only with the code the lab page shows the owner.',
    'Start with lab_status. If the lab is not running, ask the owner to start it (npm run review).',
  ].join(' '),
});

const lines = createInterface({ input: process.stdin });
// The client closing stdin ends the server - but only once every answer still being worked out is written.
let pending = 0;
let closed = false;
const maybeExit = () => { if (closed && pending === 0) process.exit(0); };
lines.on('line', async (line) => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not JSON' } })}\n`);
    return;
  }
  pending += 1;
  const reply = await protocol.handle(message);
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
  pending -= 1;
  maybeExit();
});
lines.on('close', () => { closed = true; maybeExit(); });
