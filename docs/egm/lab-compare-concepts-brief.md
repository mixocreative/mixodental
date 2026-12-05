# Type Lab: pair, file, fit and save - for the owner and for any AI

* **Author:** mixocreative (owner), drafted with Claude
* **Date:** 2026-12-05

## Overview

The Type Lab learns how the app should support a kind of dental model from the owner's own supported models (`-sup`
targets). This concept makes that loop one place, usable by the owner on the lab page and by any AI through a local MCP
server:

1. The owner gives bare scans and their supported results and says which goes with which. The existing matcher lines
   each pair up and finds the support tips; the pair is renamed `<stem>.stl` / `<stem>-sup.stl` and filed into
   `samples/<category>/<type>/`.
2. The existing fit tunes a type to the filed pairs; a human or an AI saves the result as a new type, a replacement (a
   newer dated save), or a revision of an existing type with new pairs.
3. An AI can also run and check a generation on a file the owner gives it, ask the owner its category and type, show
   the owner the result in the lab page, and hand back a printable export made by the engine's own export code.
4. A new category stays a code change on the aligner or denture pipeline, shipped with a placeholder icon whose path
   the owner is told.

Most of the machinery exists (matcher, content-keyed store, fit, append-only type saves, the engine's export). The new
work is the pairing intake, a request guard on the lab server, the MCP surface, an export route, and the rule changes.

## Analysis

Six review lenses (design, codebase, simplicity, comprehension, implementation readiness, structure) ran on the
anchored hypothesis. Three claims were checked by hand against the source afterwards and hold:
`typelab/serve.mjs:501` decodes the URL with no guard, so a bad `%` in a request crashes the lab server today;
`serve.mjs:414-419` answers a same-second save collision with a 500, not a refusal; `src/components/purposes.test.ts:30`
fails when any category's icon file is missing, so a new category cannot be committed without one.

### What would sink it

1. **Move-and-delete has no crash story.** Deleting the owner's original after copying turns every failure into a
   possible loss: a delete refused because a viewer or antivirus holds the file (common on Windows), a copy across
   drives, a crash between copy and delete, a rerun after a half-done batch. Samples cannot be made again
   (`samples/README.md`). It also reverses the approved plan's "copy, never move".
2. **A dropped file cannot be moved.** A browser drop carries bytes, not a path, so there is no original to delete;
   only files chosen with the system picker (or already on disk by path) can be moved.
3. **The lab server answers any web page.** No Origin or Host check (`serve.mjs:500`), and `/save-draft` already writes
   into `types/`. Adding move, save-by-AI and export routes without a guard lets any open web page drive them. A Node
   MCP client sends no Origin, so the guard needs a per-session token for it.
4. **"Save once the owner says yes in chat" cannot be checked by the server.** The server cannot see the chat; any AI
   (or a prompt injected into it) can claim a yes.
5. **"Show the owner the result in the lab page" has no mechanism.** No tool focuses a case on the page, and the AI only
   knows hash ids while the page shows file names, so the two cannot name the same thing to the owner.

### Major

6. **Patient names can still reach the AI through the owner's own chat** (a typed path), which the answer scrub does
   not cover; and scrubbing free text is weaker than sending only allowed fields.
7. **The matcher blocks the server and has no timeout** (`targetMatch.mjs:51`, blocking child process; its `.part` name
   uses only the process id, so two jobs on one pair collide). MCP clients time out near 60 s, so every long tool must
   be start-then-poll.
8. **Export is not a straight reuse.** The test pipeline feeds export a placed print unit from the app's import step,
   while the lab produces review files; and export names files after the unit's name, which is the patient file name.
   It needs a spike before it is promised.
9. **Filing moves samples between gates.** A new category has no real-scan baseline, and retainer scans already sit in
   two folders; filing must define what a duplicate across categories means.
10. **Silent failure.** An AI-started job that stalls or fails must be visible to the owner on the page, with a reason
    and a next step, not only in the AI's chat.
11. **One core, two doors.** Pairing, filing and saving must live once (intake module, existing `saveDraft`) and be
    called by both the page and the MCP, or the two will drift.
12. **A refused pair leaves the owner stuck** unless the refusal names the likely cause (re-trimmed scan, debris, wrong
    partner) and what to do.

### Simplicity counter-argument (zoom-out lens)

Phase 1 could be command-line verbs of the lab that print JSON with hash ids, plus the lab skill page; an MCP server
wraps the same JSON later. Drop staging uploads, geometry pairing and size caps, because the owner names the pairs.
The opposing view: one MCP server as a client of the lab server keeps one source of truth and is what the owner asked
for ("any AI can connect"). Both agree the order is: matcher fix, guard, intake, page, then AI surface.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  1. Owner-named pairing on the lab page; the matcher lines up and finds tips; refusals name a cause and a next step.
  2. Filing renames to `<stem>.stl` / `<stem>-sup.stl` into `samples/<category>/<type>/`, never overwriting.
  3. Tune a type to its folder's pairs; save as new, as a newer save of an existing type, or revise with new pairs.
  4. A client-agnostic local MCP server over the lab server's routes: list, pair, file, run, check, tune, show on the
     page, save (with a confirmation the server can verify), export.
  5. A printable export from the lab through the engine's export code, named by hash id.
  6. A request guard on the lab server before any new write route.
  7. A new category as a reviewed code change with a placeholder icon at `src/ui/assets/art/<name>.svg`.
* **Out-of-Scope Non-Goals:**
  1. No AI on the line-up or tip marking (the matcher does it).
  2. No geometry pairing in phase 1 (the owner names pairs).
  3. No runtime type import into the built app (types are committed and reviewed, owner ruling 2).
  4. No new engine pipeline; a category that prints differently from both aligner and denture is a geocore request.
  5. No mesh or render sent to the AI.

## Key Decisions & Staging for Next Steps

Decided, to carry into the plan revision:

1. **Matching never runs on the server's thread** (async matcher, random `.part` suffix, timeout, cancel).
2. **The request guard comes first**: Host check, Origin check, a per-session token for the MCP client; the URL decode
   crash fixed with it.
3. **The AI sees allowed fields only**: hash ids (one length, a prefix of the same SHA-256), numbers, reasons. The lab
   skill tells the AI never to repeat a path the owner types.
4. **Saving by AI needs a code shown on the lab page** that the owner reads back in chat; the server checks it, once.
   Saves stay dated and append-only; a save answer says the app sees it after a reload.
5. **`show_in_lab`**: the server holds which case to show; the page follows it and labels it the way the owner sees it.
6. **A same-second save collision becomes a refusal**, not a 500.
7. **A new category ships with a placeholder SVG** (a copy of `generic.svg`) so `purposes.test.ts` passes; the change
   names that path for the owner to replace.
8. **Export is spiked before it is planned** (one run through the engine's export from the lab, files named by id).

Open for the owner:

A. **Move or copy.** The owner asked to move. The lens view is copy plus a record, or a move with a per-file journal
   (copy to a temporary name, verify the hash, rename, delete the source last, keep the source and report "half
   moved" if the delete fails). Dropped files can only ever be copied.
B. **Phase 1 shape.** MCP server first (the owner's ask), or command-line verbs first with MCP wrapping them later.
