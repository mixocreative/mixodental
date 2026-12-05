# `src/supports/` — what a support edit MEANS

Twenty files, and fifteen of them are tests. That ratio is the point of the folder: **this is where
the rules that need no renderer live, so they can be proved without one.** The engine builds supports
in Rust and the viewports draw them; what is decided here is what an operator's edit does to the
scene.

| file | its one job |
|---|---|
| `tipMove.ts` | re-exports geocore `editing/tipDrag` (may this press begin a move - any support under Select since round 42 -, what the release meant, the two frames) to both viewports, and maps its `tipMoveIntents` to this app's commands |
| `selection.ts` | geocore's neutral edit intents into this app's scene commands, one for one (`intentCommands`); `deleteCommands` = geocore `removalIntents` mapped |
| `useSupportEdits.ts` | the pointer's effect on supports (add, remove, pick, move), lifted out of `App.tsx` as one hook |
| `buriedCache.ts` | a runtime-only record, per unit, of the contacts the overlap rule dropped, kept in the unit frame |
| `heldEdits.ts` | which hand edits (Add or Move) still wait for a build, and the one status line the settled ones earn; a move is matched by id AND position, because a moved tip keeps its id (cia MD-07/MD-08) |

**The rules moved to geocore on 2026-12-05** (batch A of the shared support-editing plan,
`mixo-geocore/docs/plans/2026-12-05-support-editing-shared.md`; owner: support editing is "same and shared" with
mixomesh). `editing/tipDrag.ts` holds the tip-drag rules, `editing/editIntents.ts` the removal and move sequences in no
app's vocabulary, and `editing/addOutcome.ts` what a clicked support came to once its build landed (waiting, built,
left out with the build's reason, failed, gone; `leftOutSentence`, `notBuiltByHand`), which `App.tsx` imports directly.
What stays here is only the mapping to this app's commands. **The trap:** a rule added to `tipMove.ts` or
`selection.ts` is a rule mixomesh does not get; put it in geocore.

**`tipMove.ts` and `selection.ts` are what both viewports ask.** That is not tidiness: the
owner's requirement is that the two renderers behave identically, and the way to get that is to share
the decision rather than to match behaviour. `src/components/viewport/UnitObject.tsx` and
`src/components/viewport/babylon/tipMove.ts` are both adapters over `tipMove.ts`, and the day a rule
moves into one of them the two views start to drift — which happened, and is written up at
`movePress`'s `nearest` field.

**`useSupportEdits.ts` is the stateful one**, and it is a hook rather than a module because it needs
the scene, the dispatcher, the selection and the status line. It converts world coordinates into the
unit's own frame (`inverseTransformPoint`) in exactly one place, so a viewport that handed over a
local point would be converted twice and land somewhere else entirely — a fixture at the origin
cannot tell those two frames apart, which is why the types are kept apart by NAME (`TipTarget` is
unit-local, `TipDrop` is world) rather than by structure.

## What the tests hold to account

The heavy ones are parity and export, and they are here because a support that is wrong on disk is
the only defect in this app that reaches a printer:

| file | what it refuses |
|---|---|
| `rustSupports.test.ts` · `safetyParity.test.ts` | the Rust build drifting from the recorded results of the TS builder it replaced, permit / build / body-check / repair included |
| `exportBytes.test.ts` | an STL that only our own writer can read — it is read back by something else, so the codec cannot agree with itself |
| `export.test.ts` | the Z-up / Y-up conversion changing anything on the round trip, and the wrong things being exported |
| `liftPlate.test.ts` | a lift as a plate offset differing from a fresh generate at that lift |
| `jobRunner.test.ts` · `jobRunnerDentalAlternates.test.ts` | zones read in the wrong frame, landings cast in the wrong one, and gap alternates becoming extra primary tips |
| `knotIslands.test.ts` | an island verdict turning confident on a non-manifold mesh, where it must stay inconclusive |
| `landing.test.ts` | objects regenerated together landing as separate steps |
| `tipMove.test.ts` · `selection.test.ts` · `zones.test.ts` · `unitSupports.test.ts` | the four pure rules above, each without a viewport; the first two left unedited when the rules moved to geocore, so they prove the mapping keeps the old commands |

`src/components/README.md` maps the hooks that call these; `src/deck/README.md` maps the deck's own
build queue, which asks the same rules for a card nobody has opened.

## More files in this folder

| File | Job |
|---|---|
| `unresolved/` | `unresolvedText.ts` and its test: the plain-language tooltip of an unresolved-point bubble |
| `exportCommands.test.ts` | the Export STL commands are named for the export kinds the planner knows |
