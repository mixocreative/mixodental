// Copyright (c) Mixo Creative.

/*
 * ONE JOB: answer MCP messages (JSON-RPC 2.0) for a fixed list of tools. Pure of any transport: server.mjs feeds it
 * lines from stdin and writes its answers to stdout; the test feeds it objects.
 *
 * WHY NOT THE SDK: the lab offers tools only - no resources, prompts, sampling or sessions - and that part of MCP is
 * four methods: initialize, tools/list, tools/call, ping. The SDK would be a dependency for about forty lines. If the
 * lab ever needs more of MCP, take the SDK then (@modelcontextprotocol/sdk).
 *
 * VERSIONS: MCP is published in dated versions. A client that asks for one we list gets it back; any other gets our
 * newest, and the client decides whether it can talk to us (that is the spec's own rule for initialize). The tools
 * part reads the same in every version listed.
 *
 * A tool that fails answers a RESULT with isError: true and the reason as text - the spec's way to let the AI read
 * what went wrong. A protocol error (an unknown method or tool, a broken message) answers a JSON-RPC error.
 */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/**
 * @param {{ tools: { name: string, description: string, inputSchema: object, run: (args: object) => Promise<object> }[],
 *   name: string, version: string, instructions: string }} server
 */
export function createProtocol({ tools, name, version, instructions }) {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const answer = (id, result) => ({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  /** One message in; its answer, or null for a notification (no id) which is never answered. */
  async function handle(message) {
    // A client's answer to a request: this server sends none, so there is nothing to match it to.
    if (message && typeof message === 'object' && !('method' in message) && ('result' in message || 'error' in message)) return null;
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return fail(message?.id ?? null, -32600, 'not a JSON-RPC 2.0 request');
    }
    const { id, method, params } = message;
    if (id === undefined) return null;
    if (method === 'initialize') {
      const asked = params?.protocolVersion;
      return answer(id, { protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} }, serverInfo: { name, version }, instructions });
    }
    if (method === 'ping') return answer(id, {});
    if (method === 'tools/list') return answer(id, { tools: tools.map(({ name: n, description, inputSchema }) => ({ name: n, description, inputSchema })) });
    if (method === 'tools/call') {
      const tool = byName.get(params?.name);
      if (!tool) return fail(id, -32602, `no tool named ${params?.name}`);
      try {
        const out = await tool.run(params.arguments ?? {});
        const isError = Boolean(out && typeof out === 'object' && 'error' in out && out.error);
        return answer(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError });
      } catch (error) {
        return answer(id, { content: [{ type: 'text', text: `the tool stopped: ${error.message}` }], isError: true });
      }
    }
    return fail(id, -32601, `no method ${method}`);
  }

  return { handle };
}
