# Type Lab: compare intake and an AI connection (MCP)

Status: BUILT, revision 2 (2026-12-06). Revision 1 was drafted and approved section by section with the owner,
2026-12-05 (EGM draft). Decisions on the twelve open gaps were made by Fable (the owner's delegated decider); Codex was
not asked, by the owner's instruction to keep the consult economical. One decision was corrected against the code:
Fable's "the detector suggests a category" assumed a detector the lab does not have (it takes `--kind`).

## Revision 2: what was built, and where it differs from revision 1

The owner's brainstorm answers (2026-12-05, `docs/egm/lab-compare-concepts-brief.md`) changed six decisions; then the
owner said "decide for me and finish them all". **Where this list and the text below disagree, this list is what the
code does.**

1. **Filing MOVES, guarded** (owner: "move to the project's designated location"). Revision 1 said copy. Now intake
   copies each file with "fail if it exists", hashes the copy, and only when both files of the pair are in place and
   checked removes the originals - last, one by one; a delete that fails keeps the original and the row says so. A
   DROPPED file was never the owner's original (a browser gives bytes, no path): the lab's holding copy is what moves,
   and the original stays where it was. Files chosen with the pane's **Choose** (the system dialog, real paths) are
   moved. `typelab/intake.mjs` is the only writer under `samples/`.
2. **An AI may save a type, with the owner's yes** (owner: "AI or human can save"). Revision 1's Goal 8 and Non-Goal 5
   said drafts only. Now `request_save` makes the lab page show a six-digit code; the AI saves only with that code read
   back to it (`confirm_save`), or the owner presses Approve on the page. One wrong code drops the ask. The code is the
   owner's yes for the tools, not a lock against the machine's own user (`typelab/compareRoutes.mjs` says why).
3. **No geometry pairing.** Pairs are proposed by name only (`<stem>` with `<stem>` or `<stem>-sup`, case and folder
   ignored); the owner pairs the rest in the pane's table. Revision 1's step 3 (size candidates confirmed by the
   matcher) is not built: the owner said they tell which file pairs with which, so the table is the answer to unlike
   names; geometry pairing waits for a batch that shows it is needed.
4. **A print file can be exported** (owner: "give exported result back if needed"). `run_scan` with `print: true`
   writes `<case>-print.stl` beside the run - the model and the supports the lab built, on the plate, through the
   engine's own encoder (`typelab/printExport.ts`). A file whose lowest point is not on the plate is refused with the
   reason, not written. It is a review result: the owner checks it before printing.
5. **A new category is a code change, and the lab says so.** `category_steps` (GET `/category-steps`) lists the steps
   and where the placeholder icon goes: copy `src/ui/assets/art/generic.svg` to `src/ui/assets/art/<category>.svg`
   (`purposes.test.ts` fails without one), then replace it with the real icon.
6. **The MCP server is hand-written, no SDK.** Tools only - four JSON-RPC methods - so no dependency
   (`typelab/mcp/protocol.mjs` says when to take the SDK). It is a thin client of the lab server: the lab does every
   write, under its own rules. No `npm run lab:mcp` either (Step 7 below): npm prints its banner to stdout, which is
   the protocol, so clients start `node typelab/mcp/server.mjs` (`.mcp.json`). The scrub is `fileIds.mjs`, not
   `scrub.mjs`.

What was built, by file: `typelab/requestGuard.mjs` (Host, Origin, session token), `stagedFiles.mjs` (the holding
folder for drops), `pairProposal.mjs`, `pairJob.mjs` (lines pairs up in the background with the non-blocking matcher),
`intake.mjs`, `compareRoutes.mjs` (the new routes), `printExport.ts`, `compare/` (the pane, its rows, its CSS),
`mcp/` (the MCP server; its README says how any client connects), and `scripts/samples.mjs` `samplesIndex`.

Not built from revision 1, with the reason: the app's `data-ui` control list and its guard test (Goal 9) - the walk
already fails when a name it uses disappears, which is the guard that exists; a list nobody reads would be a second
copy of it. A static "only intake writes under samples/" test - a text scan cannot tell where a write lands; the three
files that mention `samples/` and write were checked by hand on 2026-12-06 and write elsewhere (gate baselines, a
measurement file, the walk's own test files).

Retainer types still cannot run or fit in the lab (Open Question 1 stands): retainer pairs can be filed and lined up.

## Overview

The Type Lab learns how the app should support a kind of dental model by comparing the app's result against models the
owner already supported by hand in professional software (the `-sup` targets). Today a target only enters the lab when
the owner files two files by hand into `samples/<category>/<type>/` under matching names, and the comparison, the fit
and the type drafts are reached through a page and a command line that an AI can only drive by running scripts.

This design adds two things:

1. **A compare intake on the lab page.** Two drop areas: on one side the bare scans as they came (no supports, any
   orientation), on the other the supported results (oriented, with supports). The page pairs them, lines each pair up,
   shows the support points it found and how well the pair matched, lets the owner confirm the category and type of
   each pair, and then copies the pair into the samples folder under the naming rule the lab already reads. From there
   the existing fit can be started for that category from the same page.
2. **A local MCP server for the lab.** A thin wrapper over the lab's existing local server and command line, so an AI
   assistant can do the same work end to end: list and pair scans, match a pair, file it, run the app's engine on a
   scan, start and watch a fit, read the gap report, and keep a type draft for the owner to save. It sees hash ids and
   numbers, never patient file names or geometry.

Most of the hard work already exists and is reused unchanged: the line-up and support-point extraction
(`typelab/targetMatch.mjs`), the content-keyed result store (`typelab/output/targets`), the fit
(`typelab/fit.mjs` and its search, scoring and gap report) and the draft/save rules (`/draft`, `/save-draft`). The new
work is the intake, the page around it, the MCP wrapper, and the guards that keep patient data and the samples folder
safe.

## The Problem

1. **Getting a target into the lab is manual and error-prone.** The owner receives many models at once. Each bare scan
   and its supported result must be renamed by hand to `<name>.stl` and `<name>-sup.stl` and put in the right
   `<category>/<type>/` folder. A misspelled suffix silently drops a pair (no target is found); a pair filed under the
   wrong category silently weakens that category's fit, because the fit scores against every target in the category.
2. **Pairs may arrive without matching names.** The owner asked for "a list to match the pair"; how often a supported
   result comes back under a name unlike its scan's is not measured. When it does, the owner cannot pair the two by
   eye without opening both. Today only the `-sup` name suffix pairs files, and there is no way to say "these two
   belong together" except renaming. Pairing by geometry (Technical Plan section 2, step 3) is built as a step that can
   be dropped on its own if real batches always keep their names.
3. **The owner cannot see a match before committing to it.** Whether a supported result lines up with its scan (and
   why not, when it is refused above 0.5 mm) is only visible after filing it and running the lab.
4. **Dragging files onto the lab page does nothing useful.** A file dropped in a browser carries no path on disk, so the
   lab server cannot run it; today scans enter only through a folder or file picker.
5. **An AI can only reach the lab through shell scripts.** Every step (match, run, fit, read the gap report, keep a
   draft) is reachable, but only as commands an AI must compose and parse by hand. There is no stable, narrow interface
   that also enforces the lab's rules (never save a type, never send patient names out).
6. **Patient names travel with file names.** Scan file names may contain a patient's name. Any interface that lists
   files to a cloud model would send those names off this machine.
7. **The owner's ask reaches the app too, not only the lab** ("connect and do everything ... in the lab or app"). The
   app is a browser page with no server, so an AI can reach it today only by driving the page - and nothing says which
   names on the page an AI may rely on.
8. **Two standing rules stand in the way and must change on purpose, not by accident.** `samples/README.md` says
   nothing in the tooling copies, moves or changes the samples, and `typelab/serve.mjs` says scans are read where they
   are and never copied (patient data). An intake that files pairs, and a drop that hands bytes to the server, both
   break those rules; the new rules must say exactly what may now be written, where, and by which one module.

## Goals

1. **Drop, pair, check, file - in one place.** The owner drops a batch of bare scans and a batch of supported results;
   the page proposes pairs (by name suffix first, then by geometry), lines each pair up with the existing matcher and
   shows the result per row: matched with its gap and number of support points found, or refused with its reason.
2. **Pairs without matching names are found.** Pairing falls back to geometry: candidates are proposed by size and
   confirmed by the matcher's measured line-up gap. Ambiguous or unmatched files stay unpaired for the owner to pair by
   hand in the list.
3. **Filing is a copy, done by one module, that only adds.** Confirmed pairs are copied into
   `samples/<category>/<type>/` as `<original stem>.stl` and `<original stem>-sup.<ext>`. Nothing is moved, renamed in
   place or overwritten. A file whose content is already in the samples is skipped and the row says so; a name already
   taken by different content is refused with a reason.
4. **The owner decides where each pair goes.** The lab has no category detector (the app asks the owner which kind a
   model is, and the lab is told `--kind`), so the owner picks the category (aligner, denture, retainer) and type for
   each row, with one bulk-set for a whole batch and the last choice remembered. Nothing is filed without a chosen
   folder, and a new type folder is created only by the owner's choice.
5. **From filed pairs to a fit in one press.** After filing, the page offers the existing category fit and shows its
   progress and gap report, so "find the node setup closest to these results" is the fit the lab already has, not a
   new per-pair search.
6. **An AI can do all of it through MCP.** A local MCP server exposes the lab's work as tools: list samples, propose
   pairs, match a pair, file a pair, list types, run a scan, read and stop jobs, start/read/stop a fit, read the gap
   report, keep a draft. Long work (runs, fits) is started and then polled; one fit at a time.
7. **Nothing identifying leaves the machine through MCP.** Tool results carry hash ids, category and type names,
   numbers, refusal reasons and gap metrics. No file names, paths, meshes or images by default; a guard test fails if a
   sample's file stem appears in any MCP response.
8. **The owner stays the one who saves a type.** Through the page or MCP, an AI can keep drafts; only the owner's Save
   writes a type the app uses, with today's clash and newer-save refusals unchanged.
9. **An AI can also drive the app, without a new bridge.** The app runs on its local dev server, and an AI reaches it
   with the browser tools it already has (the in-app browser, Chrome, or the Playwright walk). This design names the
   contract it may rely on: the stable `data-ui` names the walk already uses, listed in one place, with a guard test that
   fails when a listed name disappears from the page.
10. **The lab server stops answering other web pages.** Every request that writes (intake, draft, save, run, fit) is
   refused unless it comes from the lab's own page or the MCP server; `--lan` mode keeps refusing every intake, as it
   already refuses import and picking.

## Non-Goals

1. **No AI on the matching path.** Line-up and support-point extraction stay the existing deterministic matcher. The
   AI explains refusals and steers fits; it does not align models or mark points. A manual three-point line-up is not
   built until a refused pair shows it is needed.
2. **No JSON written beside the samples.** The content-keyed store in `typelab/output/targets` stays the one truth (the
   beside-the-scan files were retired on 2026-11-27 because they went stale). An explicit export of a match result to a
   chosen place is allowed; a second copy kept in `samples/` is not.
3. **No per-pair fit.** Tuning to one pair overfits it; the fit stays category-wide with its leave-one-out guard.
4. **No new MCP server or command port inside the app (`src/`).** The app is reached by browser automation over its
   named controls (Goal 9). A command port in the page would be a second way to change the app that must be secured
   and tested, for nothing browser automation cannot already do; it is a later design only if a need appears that
   browser automation cannot meet (for example, speed on a batch of hundreds of models).
5. **No AI-saved types.** MCP can keep drafts only.
6. **No header rewrite on intake.** Files are copied byte for byte, so their content hashes (which key every stored
   result) do not change; the first-80-bytes header neutralisation stays where it is, at export
   (`scripts/prepare-dental-reference.mjs`).
7. **No change to the app's UI or engine.** This is lab tooling; `src/` and `vendor/` are untouched.
8. **No images of patient geometry to the AI by default.** A later owner-enabled switch may allow renders; it is out of
   scope here.

## Open Questions

1. **Retainers cannot be tuned yet.** `samples/retainer/` exists, but the fit and `cli.mjs` accept only `aligner` and
   `denture`. Retainer pairs can be filed and matched; "Tune" stays off for them with that reason until the engine
   has a retainer kind. Is that the right order, or should retainer support in the lab come first?
2. **Size of a dropped batch.** A drop uploads bytes to the local server. One full-arch scan is 20-80 MB; the plan caps
   a single file at 300 MB and a staging folder at 5 GB. Real batch sizes from the owner would confirm the caps.

## Critical User Journeys

1. **File a batch whose names match.** Given 12 bare scans and 12 supported results named `<name>` and `<name>-sup`,
   when the owner drops each set on its side and picks "denture / g" for the batch, then 12 rows show "matched" with
   gap and support-point count, and Add to samples copies 24 files into `samples/denture/g/` and says how many were
   added and skipped.
2. **File a batch whose names do not match.** Given supported results exported as `export_01.stl` ... with no `-sup`,
   when they are dropped, then each is proposed against the bare scan of closest size and confirmed by the matcher's
   gap; one that lines up with none stays in "unpaired" with the closest refusal reason, and the owner pairs or drops
   it by hand.
3. **A pair is refused.** Given a supported result made from a re-trimmed scan, when it is matched, then its row says
   "refused: gap 1.8 mm above 0.5 mm" and it cannot be filed until the owner replaces or removes it.
4. **A pair is already in the samples.** Given a pair whose bytes are already filed under another name, when it is
   added, then it is skipped with "already in samples (#ec460f9b92)", and nothing is written.
5. **From filing to a fit.** Given pairs just filed in `samples/aligner/g/`, when the owner presses Tune on that
   type, then the existing fit runs on every sample with a target in `samples/aligner/g/`, and its progress, winner and gap report
   show on the page; nothing is saved until the owner presses Save on the draft.
6. **An AI does the same through MCP.** Given the owner's prompt "file what is in staging as aligner / g and tune",
   when an AI calls the lab's MCP tools, then it sees only hash ids and numbers, files the pairs, starts the fit, polls
   it, reads the gap report and keeps a draft; the owner sees the draft in the lab page and decides on Save.
7. **An AI drives the app.** Given the app on its dev server, when an AI opens it with a browser tool, then it can find
   every control named in the app's control list by its `data-ui` name.

## Technical Plan

### Shape

```
  lab page (viewer.html)                     MCP client (an AI assistant)
  + compare pane (typelab/compare/)                    |
        |  HTTP, same origin                           | stdio (JSON-RPC)
        v                                              v
  typelab/serve.mjs  <------ HTTP, no Origin ---  typelab/mcp/server.mjs
   | origin + host check on every request          (thin: ids <-> paths table,
   | POST /stage      bytes -> staging folder        no file names out)
   | POST /pairs      propose + match pairs
   | POST /intake     file confirmed pairs
   | existing: /run /jobs /run-stop /fit /fit-stop /types /draft /drafts /save-draft
        |
        +-- typelab/stagedFiles.mjs   staging folder: write, list, clear (one job)
        +-- typelab/pairProposal.mjs  pure: name pairs, then size-ranked candidates
        +-- typelab/targetMatch.mjs   existing matcher (content-keyed store)
        +-- typelab/intake.mjs        the ONLY writer under samples/: plan (pure) + apply (copy, no overwrite)
        +-- scripts/samples.mjs       existing: the samples layout, content lookup
```

### 1. Staging: how a drop reaches the server

A browser drop gives the page the file's bytes, not its path. The page sends each dropped file to `POST /stage` as a
raw body with its name in a header and the side (`scan` or `result`) in the query. `serve.mjs` streams the body
straight to `typelab/output/intake-staging/<session>/<side>/<name>` (git-ignored, under the lab's own output folder),
refuses a file over 300 MB or a staging folder over 5 GB, and refuses everything under `--lan`. The existing 2 MB JSON
body limit is not raised: `/stage` never parses JSON, it streams to disk.

Files chosen with the existing system file dialog (`/pick-files`) are not copied to staging: their paths are already on
this machine, so the compare pane reads them where they are, as the lab does today. Staging exists only because a drop
has no path.

The staging folder is a holding area, not a library: it is cleared when the owner presses Clear, after a successful
intake of everything in it, and when the server starts (a crash never leaves patient files lying in a second place
longer than one session). `serve.mjs`'s rule "scans are read where they are, never copied" becomes: "never copied,
except a dropped file, which is held in the staging folder until it is filed or cleared".

### 2. Pairing: deterministic, name first

`POST /pairs` takes the two lists (staged and/or picked paths) and starts a pairing job; `GET /pairs` reports its rows
as they fill. Choosing candidates is `typelab/pairProposal.mjs`, pure; running the matcher is the server's job:

1. **STL only.** The matcher reads STL only (the trap named in `targetPairs.mjs`), so a GLB or glTF on either side is
   listed at once as "cannot be matched: the matcher reads STL only", never silently dropped.
2. **By name.** A result whose stem is a scan's stem plus `-sup` pairs with it (the existing rule in
   `targetPairs.mjs`, reused, ignoring the folder because the two sides come from different places).
3. **By size, confirmed by geometry.** For each scan still unpaired, the unpaired results are ranked by how close their
   surface area and bounding-box diagonal are to the scan's. Both are unchanged by turning the model, and area
   survives the re-meshing professional software often applies (a triangle count does not); a supported result is
   larger in both because the supports add surface and reach. The matcher runs on the top three candidates in that
   order and takes the first that lines up.
4. **Left over.** Scans and results with no confirmed partner are listed unpaired with the closest refusal reason. The
   owner can pair any two rows by hand; a hand pair is still run through the matcher and shows its gap.

No AI takes part. The matcher's measured gap is the yes/no.

**TRAP: the matcher must not run inside the server's thread.** Today's `matchTarget` uses a blocking child process
call; called from `serve.mjs` it would freeze every page request for up to a minute per pair. The pairing job uses a
non-blocking twin, `matchTargetAsync`, in `targetMatch.mjs`, which writes the same file to the same content-keyed place
in the same format (so the fit and the command line read what the page matched), with at most two matcher processes at
once. Worst case for a batch with no usable names: three matcher runs per scan, so 20 unpaired scans of about a minute
each take about 30 minutes at two at a time; rows show progress, and a pair already matched before costs nothing.

### 3. The compare pane

A new pane in the lab page, its code in its own folder `typelab/compare/` (the page is already 4,089 lines; this pane
does not add to that file beyond one mount line and one tab). Two drop areas ("As scanned" and "Supported result"),
each also taking the system file dialog. Below them, one row per proposed pair:

| column | content |
|---|---|
| pair | the two file names (shown on this machine only) and how they were paired (name / size + geometry / by hand) |
| match | waiting / matching / matched (gap mm, support points found, how the result was turned) / refused (reason) |
| file into | category and type pickers; a batch bulk-set above the table; the last choice remembered |
| state | will add / already in samples (#id) / name taken by other content (refused) / added |

Before filing, a row shows numbers only (gap, points found, how the result was turned); the existing "Compare with
target" view (teal/blue/orange coverage) needs a run, so it is reached after filing by running the scan in the lab as
today. A picture of the found points before filing is a future improvement, not part of this plan.

Add to samples files every matched row with a chosen folder; Tune starts the existing fit for one category and type
(§5).

### 4. Intake: the only writer under `samples/`

`typelab/intake.mjs` has two parts.

- **`planIntake` (pure).** Given confirmed rows, each with scan path, result path, the two content hashes, the chosen
  `category/type`, and a content index of the samples (from `scripts/samples.mjs`; hashing every sample on each intake
  costs seconds per gigabyte, so the server keeps the index in memory keyed by path, size and modified time), it
  answers one action per file:
  `copy` to `samples/<category>/<type>/<stem>.stl` and `<stem>-sup.<ext>`; `skip` (content already in samples, with
  the id); or `refuse` (a different file already has that name; the scan's own name already ends in `-sup`; the folder
  is not one the owner chose; the result is not matched).
- **`applyIntake`.** Copies byte for byte with "fail if the file exists" (never overwrites, even if a file appeared
  between plan and apply), creates the type folder only when the row says the owner chose a new type, and appends one
  line per pair to `typelab/output/intake.jsonl`: date, both content hashes, `category/type`, and the action. No source
  path, no name.

`samples/README.md`'s rule becomes: "Only `typelab/intake.mjs` writes here, and it only adds files; nothing copies over,
moves, renames or deletes them." A guard test fails if any other module under `typelab/` or `scripts/` writes to the
samples path.

### 5. Fit from the page

Unchanged engine and fit. The compare pane's Tune calls the existing `POST /fit` with the kind, the current draft of the
chosen type, and every sample scan in that type's own folder `samples/<category>/<type>/` that has a target
(`scripts/samples.mjs` lists them; the fit finds each target beside its scan by the `-sup` rule, which is why intake
names them that way). The type's folder, not the whole category: scans filed under another type of the same category
were supported for that type's rules, and scoring one type against them would pull it toward the other. Progress, stop, winner
and gap report use the existing `GET /fit` and `/fit-stop`. One fit at a time is already enforced (409).

### 6. The lab's MCP server

`typelab/mcp/server.mjs`, run by the MCP client over stdio (`node typelab/mcp/server.mjs`). It is a client of
`serve.mjs`: if nothing answers a new `GET /health` on port 6705 with the lab's own name, it starts the server with
`--no-open` and reads the port the server prints (the server falls back to a free port when 6705 is taken, and a 200
from some other program on that port is not the lab - it is checked by name).
It holds a table from short content ids (first 12 hex of the file's SHA-256) to paths for the session; tools take and
return ids, never paths or names.

| tool | does | answers (no names, no paths) |
|---|---|---|
| `list_samples` | samples by category/type | ids, category/type, has-target, triangle counts |
| `list_staged` | what is in staging | ids per side |
| `propose_pairs` | `POST /pairs` on staged or given ids | rows: ids, paired-by, match status, gap, points, reason |
| `pair_by_hand` | match two ids | one row |
| `file_pairs` | `POST /intake` for rows + category/type | per row: added / skipped (id) / refused (reason) |
| `list_types` | `GET /types` | type ids, category, built-in or saved |
| `run_scan` | `POST /run` one sample id with one type | job id |
| `job_status` / `job_stop` | `/jobs`, `/run-stop` | state, result summary numbers |
| `fit_start` / `fit_status` / `fit_stop` | `/fit` | state, last lines, winner summary, gap report numbers |
| `keep_draft` | `POST /draft` | ok / refused (reason) |

There is no `save_type` tool: the owner saves from the lab page. Long work is start-then-poll: `run_scan` and
`fit_start` return at once; `job_status` and `fit_status` report progress.

**TRAP: names leak through text, not through fields.** The fit's log lines, gap report and error reasons are free text
and can carry a path or a file name. So the scrub is not per tool: every answer passes one function, `scrubAnswer`,
that walks every string in it and replaces any known path, file name or stem (from the session's id table and the
samples index) with its id before it is sent. The guard test runs every tool on a fixture folder whose files are named
like a patient and fails if that name appears anywhere in any answer.

The SDK is `@modelcontextprotocol/sdk` as a dev dependency (the protocol's own reference implementation; the lab is
dev tooling, so the shipped app does not carry it).

### 7. Who may call the lab server

Every request to `serve.mjs` must pass two checks before routing:

- the `Host` header is `127.0.0.1:<port>` or `localhost:<port>` (stops a web page that renames its own address to
  this machine);
- an `Origin` header, when present, is the lab's own origin. Browsers always send `Origin` on a cross-site POST, so
  another web page is refused; the MCP server, a Node client, sends none and passes.

Under `--lan` the server is meant to be opened from another device (a phone on the same network), whose `Host` is this
machine's network address, so the `Host` check also accepts that address in `--lan` mode only. That is safe because in
`--lan` mode every route that reads or writes files outside the lab's output is refused: the existing refusals stay
(import, picking) and the new routes (`/stage`, `/pairs`, `/intake`) are refused the same way.

### 8. The app, for an AI

No new code in `src/`. A new page `docs/ai-driving.md` says how an AI drives the app: start the dev server, open it in
a browser tool, and the list of `data-ui` names it may rely on (the ones `scripts/walk.mjs` already uses, by screen). A
guard test reads that list and fails if a listed name no longer appears in `src/`.

### Privacy, in one place

| what | stays on this machine | may reach an AI through MCP |
|---|---|---|
| file names, stems, paths | yes | never (ids instead; guard test) |
| meshes, renders | yes | never in this design |
| content ids, category/type, counts, gaps, reasons, fit numbers | - | yes |
| staging folder, intake log | git-ignored under `typelab/output/` | no |

## Alternatives Considered

1. **An AI lines the models up and marks the support points (the owner's first idea).** Rejected. The deterministic
   matcher already does both for any start pose and for models in several pieces, and refuses with a measured reason.
   An AI doing it would be a second line-up that gives different points on each try, so a fit scored against it could
   not be repeated. The AI's work moves to where judgment is needed: reading refusals, steering fits, writing engine
   requests.
2. **Move or rename the dropped files into `samples/`.** Rejected. A move that fails half way loses the owner's
   original, and a rename changes files the owner keeps elsewhere. A copy that never overwrites costs disk space only.
3. **Neutral hash file names in `samples/` (no patient names on disk).** Rejected. The samples are local and
   git-ignored; the leak risk is what leaves the machine, which the MCP scrub closes. Hash names would make the owner's
   own folder unreadable to the owner while adding no protection the scrub does not already give. The counter-argument -
   a copy of `samples/` sent to someone by hand would carry the names - is real, but it is a human act outside this
   tooling, and the export path already neutralises names in what the app writes.
4. **Rewrite the STL header (first 80 bytes) on intake.** Rejected. It would change every file's content hash, and every
   stored match result and cached run is keyed by that hash. The header is neutralised where it matters, at export.
5. **Write the match JSON beside the samples (`<name>-sup.contacts.json`).** Rejected. It was the rule until 2026-11-27
   and was retired because the file went stale when a scan was replaced. The content-keyed store cannot go stale.
6. **Fit each pair on its own to find "its" node setup.** Rejected. A setup tuned to one scan fits that scan and
   nothing else; the category fit keeps a change only if no scan gets worse and checks each scan with it left out.
7. **Keep drops working without staging, by asking the owner to paste a path.** Rejected. The owner's ask is to drag
   files in; the system dialog remains for files that should be read where they are, and staging is cleared after
   filing.
8. **An MCP server that imports the lab modules directly instead of calling `serve.mjs`.** Rejected. It would run its
   own matcher and fit beside the page's, so the one-fit-at-a-time and two-builds-at-once limits would no longer hold,
   and the page would not see jobs the AI started.
9. **A hand-written MCP protocol instead of the SDK.** Rejected, with a real counter-argument. The tools-only part of
   the protocol over stdio (initialize, list tools, call a tool) is about 150 lines of JSON-RPC, and this repo prefers
   no new dependency for a few lines. But the protocol has versions, capability negotiation and error shapes that
   clients check, and it is published in dated versions that clients negotiate; a hand-written copy breaks silently when
   a client moves to a newer version. One
   dev dependency, kept out of the shipped app, is the smaller long-term cost.
10. **An MCP server or command port inside the app.** Rejected for now (Non-Goal 4). Browser tools already reach every
    named control; a port would be a second way to change the app, to secure and to test. Revisit if browser
    automation is too slow for batches of hundreds.
11. **Allow the AI to save types through MCP.** Rejected (Goal 8). A saved type changes what the shipped app decides;
    the owner presses Save, with the existing clash and newer-save refusals.
12. **Pair by size alone, without running the matcher.** Rejected. Area and size cannot tell apart two arches of one
    patient, or two near-identical aligner steps of one treatment; only the matcher's measured gap can. Size only
    orders the candidates so the matcher runs on the likely ones first.
13. **Let an AI pair the files (by name or by looking at pictures).** Rejected. Names carry patient data and are
    arbitrary (`samples/README.md`: only `-sup` means anything); pictures would send patient geometry off the machine.
    The deterministic order plus the owner's hand pairing covers what is left.
14. **Run the MCP server over the network (HTTP transport) instead of stdio.** Rejected. A network listener is one more
    door into a process that can write into the samples; stdio is started by the client and ends with it, and needs no
    port, no address check and no sign-in.
15. **Build the compare intake into the app instead of the lab.** Rejected. The samples, the matcher (Python) and the
    fit are lab-only tools on the owner's machine; the app ships to users who have no samples folder and must never be
    able to write one.

## Non-Functional Requirements

| need | requirement | how it is checked |
|---|---|---|
| privacy | no file name, stem or path of a sample or staged file in any MCP answer | guard test with patient-like fixture names (step 7) |
| sample safety | nothing under `samples/` is ever overwritten, moved, renamed or deleted | `applyIntake` copies with fail-if-exists; boundary test that no other module writes there (step 4) |
| server stays responsive | no request waits on a running match | matching is asynchronous; a test starts a pairing job and gets `/types` back while it runs (step 3) |
| resource limits | at most 2 matcher processes, 2 builds, 1 fit at once; staging at most 300 MB a file, 5 GB in all | limits in code with refusals that say so; a test for each refusal |
| nothing dies silently | every row ends in a named state (matched, refused with reason, unpaired with reason, added, skipped, refused to file with reason); a stopped job says "stopped" | `pairProposal` and `planIntake` tests cover each state; the page shows each |
| shipped app untouched | no change under `src/` or `vendor/` | `git diff --stat` per commit; the full gate stays green |

## Detailed Implementation Plan

Ten commits, each reviewable alone, each pure module before the code that uses it (the repo's code principle, rule 9).
Paths are relative to the repo root. No commit touches `src/` or `vendor/`.

### Step 1 - pure pairing order

The size order (area and diagonal ranking, and their measurement in step 2) is the separable part: if real batches
always keep their names, it is dropped and step 2 measures only the content hash. Everything else stands without it.

- **create `typelab/pairProposal.mjs`.** ONE JOB: order candidate pairs; never runs the matcher. Input: two lists of
  `{ id, name, ext, area, diagonal }` (scans, results). Output: `{ byName: [{scan, result}], candidates: [{scan,
  results: [id, id, id]}], cannotMatch: [{id, reason}] }`. Rules: STL-only refusal with the reason text; the name rule
  from `targetPairs.mjs` (stem + `-sup`, folder ignored); size order = smallest combined relative difference of area
  and diagonal, results smaller than the scan in either measure ranked last; top three per scan; ties broken by id.
- **edit `typelab/targetPairs.mjs`.** Export the existing `stemOf` and the `-sup` test as one small function both
  modules use, so the name rule lives in one place.
- **create `typelab/pairProposal.test.ts`.** Name pairs across folders; GLB on each side refused with reason; size order
  with a re-meshed result (area close, triangle count far); a result smaller than the scan ranked last; the order never
  depends on input order.

### Step 2 - measuring a staged or picked file

- **create `typelab/meshMeasure.mjs`.** ONE JOB: surface area, bounding-box diagonal and SHA-256 of an STL (binary and
  ASCII) in one streamed read. Used by pairing and by the MCP id table. The lab is plain Node and does not import app
  TypeScript at runtime, so the two STL layout numbers (80-byte header, 50-byte facet) are written here with a comment
  naming their source, `src/core/import/`.
- **create `typelab/meshMeasure.test.ts`.** A unit cube STL in binary and ASCII: area 6, diagonal sqrt(3); a truncated
  file answers an error, not a number.

### Step 3 - matching without blocking, the pairing job

- **edit `typelab/targetMatch.mjs`.** Add `matchTargetAsync(scan, target, options)`: same `matchPath`, same `.part`
  then rename, same format check, a non-blocking child process; returns a promise of the same answer shape.
  `matchTarget` stays for the command line and the fit. A comment names the trap: the server calls only the async one.
- **create `typelab/pairJob.mjs`.** ONE JOB: run one pairing job - measure both lists, ask `pairProposal` for the order,
  run `matchTargetAsync` (two at once) on name pairs and then on candidates in order, stop a scan's candidates at its
  first match, record each row's state. `start(lists)`, `status()`, `stop()`. One job at a time; a second start while
  one runs is refused with a reason.
- **create `typelab/pairJob.test.ts`.** With a fake matcher: rows reach every end state; a stopped job says "stopped";
  never more than two matcher calls in flight; a candidate list stops at the first match.
- **edit `typelab/targetMatch.test.ts`.** The async and blocking forms write the same file for the same pair, and the
  async form refuses a wrong format the same way.

### Step 4 - intake, the only writer under `samples/`

- **create `typelab/intake.mjs`.** `planIntake(rows, samplesIndex)` (pure) and `applyIntake(plan)` as in Technical Plan
  section 4: actions `copy`, `skip`, `refuse`; copy with fail-if-exists; a new type folder only on the row's explicit
  choice; one line per pair appended to `typelab/output/intake.jsonl` (date, both hashes, category/type, action; no
  path, no name).
- **edit `scripts/samples.mjs`.** Add `samplesIndex(root)`: content hash of every sample, kept in memory keyed by path,
  size and modified time; the one module that knows the layout keeps that job.
- **create `typelab/intake.test.ts`.** In a temporary samples folder: copy; skip when the content is already there under
  another name; refuse when the name is taken by other content; refuse a scan whose name ends in `-sup`; refuse an
  unmatched row; a file that appears between plan and apply is not overwritten; the log line has no name or path.
- **create `typelab/samplesBoundary.test.ts`.** Reads every `.mjs`/`.ts` file under `typelab/` and `scripts/` and fails
  if a file other than `typelab/intake.mjs` both refers to the samples path and calls a file-writing function. An
  allowlist with reasons, so a new writer must be argued in the test, not slipped in.
- **edit `samples/README.md`.** Replace "Nothing in the tooling copies, moves or changes them" with the intake rule;
  describe the compare intake as the way pairs arrive; keep the naming rule.

### Step 5 - the server: who may call it, staging, pairs, intake

- **create `typelab/requestGuard.mjs`.** ONE JOB: decide whether a request may be served, from its `Host`, `Origin`, the
  server's port and `--lan`. Pure.
- **create `typelab/requestGuard.test.ts`.** Own origin passes; another origin is refused; no origin (a Node client)
  passes; a foreign `Host` is refused; the network address passes only under `--lan`.
- **create `typelab/stagedFiles.mjs`.** ONE JOB: the staging folder - write one streamed upload under the size caps,
  list by side, clear; cleared at server start.
- **create `typelab/stagedFiles.test.ts`.** The caps per file and in total refuse with reasons and leave no partial
  file; clear removes everything; a name with path parts cannot write outside the folder.
- **edit `typelab/serve.mjs`.** Call `requestGuard` before routing; add `GET /health` (the lab's name and port),
  `POST /stage`, `GET /staged`, `POST /stage-clear`, `POST /pairs`, `GET /pairs`, `POST /pairs-stop`, `POST /intake`;
  refuse the new write routes under `--lan`; change the import comment's rule to "read where they are, except a dropped
  file, held in staging until filed or cleared". The file is past 500 lines: the new routes stay thin and call the
  modules above.
- **edit `docs/size-debt.md`.** `serve.mjs`'s new line count and its next cut (the route table into its own module, when
  a second consumer of the routes appears - the MCP server reaches them over HTTP, so it is not one).

### Step 6 - the compare pane

- **create `typelab/compare/comparePane.js`.** The pane's view: two drop areas that also open the system dialog, the bulk
  category/type picker, the row table, Add to samples, Tune, Clear. Calls only the routes above.
- **create `typelab/compare/compareRows.mjs`.** Pure: server rows to table rows (state words, which buttons are on and
  why - e.g. Tune off for retainers with the reason).
- **create `typelab/compare/compareRows.test.ts`.** Every row state gives its words; Add is off for a row without a
  chosen folder; Tune is off for retainer with its reason.
- **create `typelab/compare/README.md`.** The pane's map: files, the routes it calls, the states.
- **edit `typelab/viewer.html`.** One tab and one mount call for the pane; the existing Compare with target view is
  unchanged.
- **edit `typelab/base.css`.** The pane's styles from the lab's existing tokens (`typelab/tokens.css`), following the Mixo
  app style for spacing and states.

### Step 7 - the MCP server

- **edit `package.json`.** Add `@modelcontextprotocol/sdk` to `devDependencies`; add the script
  `"lab:mcp": "node typelab/mcp/server.mjs"`.
- **create `typelab/mcp/scrub.mjs`.** ONE JOB: `scrubAnswer(value, known)` walks every string in an answer and replaces
  any known path, file name or stem with its id. Pure.
- **create `typelab/mcp/labClient.mjs`.** ONE JOB: reach the lab server - check `GET /health` by name, start
  `serve.mjs --no-open` when absent and read its printed port, send requests.
- **create `typelab/mcp/server.mjs`.** The tools of Technical Plan section 6, each a call through `labClient`, each
  answer through `scrubAnswer`; the session's id table (12-hex content ids to paths).
- **create `typelab/mcp/scrub.test.ts`.** Nested values, names inside sentences, Windows and POSIX paths, a stem that is
  also a common word replaced only as a whole word.
- **create `typelab/mcp/server.test.ts`.** Every tool on a fixture folder whose files are named like a patient: the name
  appears in no answer; `keep_draft` works and no tool can save a type; a second `fit_start` is refused with the
  server's reason.
- **create `typelab/mcp/README.md`.** How to add the server to an MCP client, the tools, what the AI can and cannot see,
  and that the owner saves types.
- **create `.mcp.json`.** Registers `lab` (`node typelab/mcp/server.mjs`) for MCP clients opened in this repo.

### Step 8 - the app, for an AI

- **create `docs/ai-driving.md`.** How an AI drives the app: start the dev server, open it in a browser tool, the
  `data-ui` names it may rely on by screen (taken from those `scripts/walk.mjs` uses), and what it must not do (no Save
  or Export on the owner's behalf without the owner's word).
- **create `scripts/aiDrivingNames.test.ts`.** Reads the name list in `docs/ai-driving.md` and fails if a listed name no
  longer appears as a `data-ui` value under `src/`.

### Step 9 - docs that describe the lab

- **edit `typelab/README.md`.** The compare pane and the MCP server in the map; the rule change on copying.
- **edit `typelab/CLI.md`.** The intake and pairing routes, and that the fit is reached from the compare pane and MCP.
- **edit `.claude/skills/typelab/SKILL.md`.** An AI working the lab uses the MCP tools first, never saves a type, and
  never names a sample file in chat.
- **edit `docs/design.md`.** A round entry: what was built, the decisions (Fable's and the two corrections), what was
  left out and why.
- **edit `docs/HANDOFF.md`** and the session handoff memory: state and next step.

### Step 10 - graph and gate

- Run `graphify update .` and commit `graphify-out/`.
- Run the full local gate (Verification Plan, item 5) before the push, then `npm run commits:check`.

## Verification Plan

1. **Unit and boundary tests** (steps 1-8): every new test listed above, each seen failing once with its rule broken
   (the repo's guard-test rule).
2. **The real scans:** with the owner's existing pairs in `samples/`, drop each pair's two files into the compare pane
   from a copy elsewhere: every pair is found by name, matched with the same gap the command line gives
   (`node typelab/targetMatch.mjs samples`), and skipped as "already in samples". Then remove `-sup` from the copies'
   result names and drop again: every pair is found by size and geometry.
3. **A browser check** of the pane: drop, row states, a refusal, Add, Tune off for retainer, Clear empties staging, with
   a screenshot.
4. **An MCP session** from a real MCP client: list, propose, file into a temporary samples copy, start a fit, poll it,
   keep a draft; read the full transcript for any file name.
5. **The full local gate** as `CLAUDE.md` lists it (vendor check, tests, screens, build, perf check, walk), each step's
   output to its own log, then `npm run commits:check` last before the push.

## Future Improvements

1. A picture of the found support points on the scan before filing.
2. An owner-enabled switch that lets the MCP server send renders, off by default.
3. A retainer kind in the engine, so retainer pairs can be tuned.
4. A command port in the app, only if browser automation proves too slow for large batches.
