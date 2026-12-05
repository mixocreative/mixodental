// Copyright (c) Mixo Creative.

/*
 * ONE JOB: reach the running Type Lab from the MCP server. The lab writes typelab/output/lab-session.json
 * ({ port, token, pid }) when it starts listening; this reads it for every call, so a lab restarted on another port
 * is found without restarting the AI's tools.
 *
 * Requests carry the session token (`x-lab-token`) and no Origin: that is what the lab's guard asks of a program that
 * is not its own page (typelab/requestGuard.mjs). The lab is the only thing that changes files - this client and the
 * MCP server never write anywhere themselves.
 *
 * TRAP: a session file can outlive its lab (a crash, a killed window). A call that cannot connect says the lab is not
 * running and how to start it, never "the request failed".
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const NOT_RUNNING = 'The Type Lab is not running. Start it with `npm run review` in the mixodental folder (it opens the lab page), then try again.';

/** @param {{ outputDir: string, fetchImpl?: typeof fetch }} options */
export function createLabClient({ outputDir, fetchImpl = fetch }) {
  const sessionFile = join(outputDir, 'lab-session.json');

  function session() {
    if (!existsSync(sessionFile)) return null;
    try { return JSON.parse(readFileSync(sessionFile, 'utf8')); } catch { return null; }
  }

  /**
   * One request to the lab. Answers the lab's JSON with `status`, or { error } when the lab cannot be reached.
   * @param {'GET' | 'POST'} method @param {string} path @param {unknown} [body]
   */
  async function call(method, path, body) {
    const lab = session();
    if (!lab?.port || !lab?.token) return { status: 0, error: NOT_RUNNING };
    let response;
    try {
      response = await fetchImpl(`http://127.0.0.1:${lab.port}${path}`, {
        method, headers: { 'content-type': 'application/json', 'x-lab-token': lab.token },
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      });
    } catch {
      return { status: 0, error: NOT_RUNNING };
    }
    const text = await response.text();
    try { return { status: response.status, ...JSON.parse(text) }; } catch { return { status: response.status, error: `the lab answered something that is not JSON (${response.status})` }; }
  }

  /** The lab's address for links the AI can hand to the owner. */
  const url = (path = '/') => { const lab = session(); return lab?.port ? `http://127.0.0.1:${lab.port}${path}` : null; };

  return { call, url };
}
