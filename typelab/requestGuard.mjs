// Copyright (c) Mixo Creative.

/*
 * ONE JOB: may the lab server answer this request? Pure: headers and the server's own facts in, a refusal reason or
 * null out. serve.mjs asks it before routing anything.
 *
 * WHY (docs/LAB-COMPARE-MCP-PLAN.md, "Who may call the lab server"): the server listens on 127.0.0.1, but any web page
 * open in the same browser can send it requests - and its routes save types, move scans into samples/ and run builds.
 * - `Host` must name this machine and port (a page that points its own name at 127.0.0.1 - DNS rebinding - sends its
 *   own name here). Under --lan any host is allowed, because a phone on the network uses this machine's address; the
 *   routes that touch files outside the lab's output are refused under --lan by their own handlers.
 * - `Origin`, when a browser sends one, must be the lab's own page. A browser always sends it on a POST from another
 *   site, so another page is refused.
 * - A request with NO Origin is not a browser page (the MCP server, a script). It may READ (GET), but a WRITE (POST)
 *   needs the session token the server wrote at start (`typelab/output/lab-session.json`, git-ignored), so a program must be
 *   on this machine and able to read the lab's own folder.
 *
 * TRAP: the page's own POSTs carry `Origin` and no token - do not demand the token from them, or every Save fails.
 */

const LOCAL_NAMES = ['127.0.0.1', 'localhost', '[::1]'];

/**
 * @param {{ method?: string, host?: string, origin?: string, token?: string }} request the request's method and headers
 * @param {{ port: number, lan: boolean, token: string }} server
 * @returns {string | null} why it is refused, or null to serve it
 */
export function refuseRequest({ method = 'GET', host = '', origin, token }, { port, lan, token: sessionToken }) {
  const ownHosts = LOCAL_NAMES.map((name) => `${name}:${port}`);
  if (!lan && !ownHosts.includes(host.toLowerCase())) return `this lab answers only on ${ownHosts[0]} (the request named ${host || 'no host'})`;
  if (origin !== undefined && origin !== '') {
    // A sandboxed frame sends the text "null"; a malformed origin must refuse, never throw inside the server.
    let originPort = null;
    try { originPort = new URL(origin).port; } catch { return 'only the lab\'s own page may call it from a browser'; }
    const ownOrigins = ownHosts.map((h) => `http://${h}`);
    if (lan ? originPort !== String(port) : !ownOrigins.includes(origin.toLowerCase())) return 'only the lab\'s own page may call it from a browser';
    return null;
  }
  if (method !== 'GET' && method !== 'HEAD' && (!sessionToken || token !== sessionToken)) {
    return 'a program that is not the lab page must send the session token (typelab/output/lab-session.json) to change anything';
  }
  return null;
}
