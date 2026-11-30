# src/anyModel - "Any model": lay it flat, support it anywhere

Owner, 2026-11-30: *"any model should be a generic model without a type, but detect largest face as bottom rim, and
support without predefined support zone."* Fable and Codex (round 23, `docs/design.md`) chose **no type**: "Any model"
stays a purpose with no type picker, and nothing in the dental steps changes.

| file | job |
|---|---|
| `layFlat.ts` | pure: the engine's flat-base Orient graph (`FLAT_BASE_GRAPH`), the answer's shape (`FlatBase`), and the model rotation a pose becomes (`rotationFromPose`) |
| `flatBaseJob.ts` | the engine call, run in the analysis worker: set the graph, read the pose, PUT THE GRAPH SLOT BACK |
| `useLayFlat.ts` | the "Lay flat" key's act: show the face first, run the job (one answer per mesh, shared by the preview and the click), turn the model, say what happened |

**Where it shows:** a **Lay flat** key under Move / Rotate in the plain editor's Transform panel (`App.tsx`,
`data-ui="transform-lay-flat"`). Supports "without a predefined zone" are that editor's existing **Generate supports** -
overhang placement over the whole model; zones only ever subtract.

**What "largest flat face" means here** - the engine's, not ours (geocore `surface/flat_regions.rs`,
`dental/denture/orient_graph.rs`): near-flat regions ranked by TOTAL AREA in mm2, each face within 5° of the region's
own mean normal; `setBottom` refuses a region something protrudes past by more than 0.5 mm (the floor inside a cup).
It runs through the denture engine's graph runner only because that is where the runner lives.

**The trap, named by both reviewers:** "largest" is literal - a slender part can lie on its side, an irregular one can
pick a face nobody would print on. So the turn is always said (the status names the face's area), always one Undo, and a
refusal leaves the model untouched and says to turn it by hand. Walk checks `a12` (a slab on its edge laid on its
800 mm2 face) and `a13` (the knot refused, unturned) hold both; `flatBaseJob.test.ts` runs the real engine.

**The face is shown before the turn** (round 33, A: Fable BUILD over Codex LEAVE). Pointing at the key, or reaching it
with the keyboard, tints the face it will put down - see-through red, a preview under the pointer - on the model, through
the viewport's existing face tint (`unitTint`, the denture add-ons' layer). The engine's region node already carried the
face's triangles; `flatBase` now passes them on (`FlatBase.faces`). The face does not depend on how the model is turned,
so the hover's answer is cached per mesh and the click reuses it - no second job. Walk `a12p` hovers, reads the tint
from the viewport's own prop (the preview pane sees no pointer moves), and leaves.

## On the file list (milestone 1b)

"Any model" is offered on **every card** - an answer about one file, with no type. There is no "Set all to" (owner,
2026-11-30: "pick one by one"). The entry screen's "Any model", pressed before any file exists, opens the EMPTY editor -
the editor's only door, which the walk's sections `a`, `s`, `u` and `x` use.

- **Where the answer lives:** `PrintUnit.anyModel` (`'any'`, or `'flat'` once laid flat), saved with the project. NOT in
  the deck's per-card answers: those are type ids every dental consumer reads, and `purposesOf` (`items/rowPurpose.ts`)
  leaves an Any model card out of that one map - which is what keeps the orientation batch, the dental Auto-gen queue
  and Start off it, by construction rather than by a guard at each.
- **Its marks** (`items/stageMarks.ts`): **Angle** = laid flat, **Supports**; no Area mark - there is no zone.
- **Its keys** (`items/ItemRow.tsx`): **Auto-gen** = Lay flat, then the editor's Generate for that one model, only if it
  lay flat; **Adjust this model** = the plain editor on it; **Export STL** once it has supports. Every mark opens the
  editor too. It is never faded: it has no dental "finished" step.
- **Leaving it:** choosing a dental type on the card clears the marker and the whole-model supports (`App.tsx`
  `applyPurpose`); if it has supports, the same "Change type" question as a typed row asks first, and the toast offers
  Undo.
- **Entering it on a worked card** (`App.tsx` `applyAnyModel`): a card with dental work leaves it the way a type change
  does - the same question, the same Undo - so no dental policy or support rides under "Any model".
- Its Auto-gen generates only if the card is still Any model when Lay flat returns (a type picked meanwhile wins).
- Walk `m13` covers it end to end, `m13c` the question before its supports go.

**Its run on the card** (round 29: Fable B over Codex N - on a split, Fable's vote decides, owner 2026-12-01): while
its Auto-gen runs the card locks like a dental card's and shows **Generating supports… 0%** laying flat, **50%** placing,
with **Cancel** (`App.tsx` `anyRuns` / `cancelAnyRun`, `layFlat.ts` `ANY_RUN_STEPS`). Neither job reports a fraction,
so the percentage counts steps, as the dental card's does. Cancel stops the step it is on (the lay-flat job, or the
placement - dropped by `invalidatePlacements`); a turn already made stays, one Undo, as a dental cancel keeps its turns.
A second press while it runs is ignored. Its Generate runs from an effect after the render that shows the turn
(`generateAfter`): called straight from Lay flat's answer it read the scene a render behind, placed on the old pose and
placed again. A lay-flat that fails says "could not run" instead of leaving "Looking for…".

**Aligner Support Production is off on an Any model unit** (round 32: Fable D over Codex E). Run from the plain editor
it left dental work under the Any model marker, which the card could not reopen; its hint now says to choose a type on
the card, whose question and Undo are the one way into dental work (`dental/editingMode.ts`).
