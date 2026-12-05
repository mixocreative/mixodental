# Denture steps (`src/denture/steps`)

## Overview
The denture job's three screens, one folder each. This directory has no source files of its own; it only groups them.

## Interface
- Subdirectories: [orient](./orient/EGM.md) (Step 1, print angle), [start](./start/EGM.md) (file step words), [supports](./supports/EGM.md) (Step 2).
- Order of use: start, orient, supports. Next from Step 1 skips the aligner's `area` stage (`../state/dentureStages.ts:11`).

## Invariants
- A step folder never calls the engine directly; it goes through `../engine/dentureClient.ts` ([engine](../engine/EGM.md)).
- Step 1 and Step 2 hooks are wired only in `../useDentureJob.ts:33-35` ([root](../EGM.md)).

## Side Effects
- None here; see the three child contracts.

## Cross-Module Interactions
- Depends on: [engine](../engine/EGM.md), [settings](../settings/EGM.md), [state](../state/EGM.md), [parts](../parts/EGM.md).
- Used by: [root](../EGM.md).
- Shared state / events: see children.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| A denture has no support-area step | IMPLEMENTED | `../state/dentureStages.ts:11,14` |

## Open Questions
- None specific to the grouping.

## Verification
- Run: `npx vitest run src/denture/steps`
