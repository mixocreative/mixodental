# The Type Lab's MCP server

Lets any AI client that speaks MCP (Claude Code, Codex, Claude Desktop, Cursor, ...) work the Type Lab: compare bare
scans with supported results, file them as samples, fit node settings to them, run builds, export a print file, and
save types - with the owner's yes. Design: [docs/LAB-COMPARE-MCP-PLAN.md](../../docs/LAB-COMPARE-MCP-PLAN.md).

## Connect

1. Start the lab: `npm run review` (it opens the lab page; keep it open). Never start the MCP server through `npm run`:
   npm prints its own lines to stdout, which is the protocol.
2. Point the client at the server. It runs on stdio:

   ```json
   { "mcpServers": { "mixodental-type-lab": { "command": "node", "args": ["typelab/mcp/server.mjs"], "cwd": "<this repo>" } } }
   ```

   Claude Code reads `.mcp.json` at the repo root, which already has this entry. Codex: `codex mcp add
   mixodental-type-lab -- node typelab/mcp/server.mjs` from the repo folder. Any other client: the same command.
3. Ask the AI to call `lab_status` first.

The server finds the lab through `typelab/output/lab-session.json` (port and session token, written by the lab when it
starts; git-ignored). A lab restarted on another port is found on the next call.

## What it can and cannot do

| | |
|---|---|
| **Can** | add files by path, list dropped files and samples, propose and line up pairs, file pairs into `samples/`, list and read types, run a scan (optionally writing the printable STL), fit settings to targets, open scans on the owner's page, keep a draft, ask to save a type, say what a new category takes |
| **Cannot** | save a type without the six-digit code the lab page shows the owner (or the owner's Approve there); add a category (a code change - `category_steps`); delete or overwrite anything (the lab only adds); see scan file names |

Scans are patient data. The AI hands paths in once and gets content ids (`#` + 10 hex) back; every answer is scrubbed
of file names and paths it was not given (`fileIds.mjs`). That is a seat belt for the lab's own answers, not a vault:
an AI with its own shell can list folders.

## Files

| File | Job |
|---|---|
| `server.mjs` | stdio transport: lines in, answers out. Logs go to stderr - stdout is the protocol. |
| `protocol.mjs` | MCP (JSON-RPC 2.0) for tools: initialize, tools/list, tools/call, ping. No SDK: four methods. |
| `tools.mjs` | the tools, each one call to the lab; long runs answered as jobs. |
| `labClient.mjs` | finds the running lab and calls it with the session token. |
| `fileIds.mjs` | content ids for files, and the scrub every answer passes through. |

Tests: `protocol.test.ts` (protocol and tools against a fake lab), `fileIds.test.ts`.
