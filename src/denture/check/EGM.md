# Denture spot rules (`src/denture/check`)

## Overview
The denture's side of "Check for unsupported spots". The shared check lists every down-facing patch far from a tip; a denture deliberately leaves some faces unsupported (outside the allowed area, a no-support side, the rim). `ruleSpots` computes in the worker which spots those are and why, using the same engine review masks as the build. `dentureSpots` asks the worker from the app thread, `acceptedSpots` groups the answer, `ruleText` words each reason.

## Interface
- `RuleReason` `'no-support' | 'outside-allowed' | 'rim'` (`ruleSpots.ts:15`).
- `ruleReasons(mesh, profileId, points, rules?)` -> `(RuleReason|null)[]`, one per point (`ruleSpots.ts:50`); `reasonOfFace(masks)` (`:39`).
- `splitByRule(spots, reasons)` -> `{real, accepted: AcceptedGroup[]}` (`acceptedSpots.ts:20`); `AcceptedGroup` (`:10`).
- `splitDentureSpots(client, unit, spots, label)` -> `SpotSplit` (`dentureSpots.ts:21`).
- `ruleReasonText(reason)`, `RULE_REASON_KEYS` (`ruleText.ts:11,14`).

## Invariants
- A spot the check could not judge stays a real problem: a failed or cancelled worker call returns every spot as real (`dentureSpots.ts:23-24`, `.catch(() => undefined)`); a mesh the review cannot judge returns all `null` (`ruleSpots.ts:53`).
- A unit without `denture`, or no spots, yields no accepted spots and does not call the worker (`dentureSpots.ts:22`).
- Reason precedence: allowed or hole band gives `null`; else no-support; else rim band gives `rim`; else `outside-allowed` (`ruleSpots.ts:39-43`).
- The masks do not depend on print tilt, so `reviewDenture(..., 0, rules)` serves every pose (`ruleSpots.ts:47-52`).
- Accepted rows keep a fixed order `outside-allowed, no-support, rim`; each reason appears at most once (`acceptedSpots.ts:17,28`).
- `reasons[k]` pairs with `spots[k]`; a short `reasons` array reads missing entries as `null` (`acceptedSpots.ts:24`).
- `ruleSpots.ts` imports no UI and no worker; it runs under Node (header `ruleSpots.ts:6-12`).

## Side Effects
- `splitDentureSpots` queues one worker job keyed `classify:<unit>` via `DentureClient.classifySpots` (`dentureSpots.ts:23`).
- `ruleReasons` calls the engine's `reviewDenture` (wasm) and reads the engine's case slots; the worker sets them first (`engine/dentureWorker.ts:95`).
- `ruleReasonText` calls `t()` (i18n).

## Cross-Module Interactions
- Depends on: [engine](../engine/EGM.md) (`DentureClient.classifySpots`), [settings](../settings/EGM.md) (`dentureRulesOf`), [state](../state/EGM.md) (`engineDrawnRim`, `engineCaseFlip`), `@mixo-geocore/host/dental/dentureReview`, `src/i18n`.
- Used by: `components/useSupportChecks.ts` (calls `splitDentureSpots`); `components/ProblemList.tsx` and `components/DentalReviewBlocks.tsx` (`RuleReason`, `ruleReasonText`); the [engine](../engine/EGM.md) worker (`ruleReasons`).
- Shared state / events: worker task `classify-spots` and result `spot-reasons`; engine drawn-rim and flip slots.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Check and build report never disagree (same masks) | INTENDED | comment `ruleSpots.ts:9-11`; masks come from `reviewDenture`, the build's own use is in geocore, not verified here |
| A spot is matched to the nearest face centroid | IMPLEMENTED | `ruleSpots.ts:18-36` (faces x points scan, no spatial index) |
| Real-scan behaviour is covered | IMPLEMENTED | `ruleSpots.real.test.ts` exists (not run here) |
| `ruleReasons` receives rules that include the unit's options | IMPLEMENTED | `dentureSpots.ts:23` passes `dentureRulesOf(unit)` |
| Nearest centroid always picks the face the check meant | ASSUMED | no distance bound in `nearestFaces` |

## Open Questions
- Cost on a large mesh with many spots is faces x spots on the worker; no cap is stated.
- Spot positions are "unit-local" by comment only (`dentureSpots.ts:20`); nothing checks the frame.

## Verification
- Run: `npx vitest run src/denture/check`
