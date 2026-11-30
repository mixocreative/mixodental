# src/anyModel - "Any model": lay it flat, support it anywhere

Owner, 2026-11-30: *"any model should be a generic model without a type, but detect largest face as bottom rim, and
support without predefined support zone."* Fable and Codex (round 23, `docs/design.md`) chose **no type**: "Any model"
stays a purpose with no type picker, and nothing in the dental steps changes.

| file | job |
|---|---|
| `layFlat.ts` | pure: the engine's flat-base Orient graph (`FLAT_BASE_GRAPH`), the answer's shape (`FlatBase`), and the model rotation a pose becomes (`rotationFromPose`) |
| `flatBaseJob.ts` | the engine call, run in the analysis worker: set the graph, read the pose, PUT THE GRAPH SLOT BACK |
| `useLayFlat.ts` | the "Lay flat" key's act: run the job, turn the model, say what happened |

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

**Not built yet (milestone 1b):** "Any model" cards staying on the file list, with Auto-gen doing lay flat + supports.
