# WITHDRAWN - geocore: detection returns every rim loop, classified (a palatal hole hides the aligner's outer rim)

STATUS: the plan step agreed by Fable and Codex 2026-11-29 under the owner's delegation (mixodental
docs/EDIT-WORKFLOW-PLAN.md section 7a, step 2); this document is drafted from that plan and not voted on separately.
Sent to mixo-geocore docs/requests/every-rim-loop.md. Placement: docs/GEOCORE-BOUNDARY.md rule 2 (it knows "rim",
so it is the dental crate).
READ in the engine source, NOT measured on the owner's scan: the scan is a patient file and stays out of both repos.

**As the operator meets it.** The owner opened Edit rim on an aligner that covers the palate and has a hole in it.
The rim outlined on the model was the hole's edge; the aligner's outer trim edge - the rim they meant - was not.
A shape with holes has several rims, and the owner expects every one of them found.

**Where it is lost (read, `crates/geometry-core/src/dental/rim.rs`).** `trace_rim` (:24) calls `lower_feature_loop`
(:217), which builds every closed sharp-crease loop, keeps those whose mean depth is within the lowest band, requires
a pair (:296, `if terminal.len() < 2 { return None; }`), sorts by mean radius and returns ONLY `terminal[0]`, the
smaller one. On a palate-covering shape the hole's crease pair can be the lowest band, so the hole wins and the outer
trim is dropped. `DentalRim.points` (host `dental.ts:7-27`) is one closed loop, so the host could not carry more
even if the engine found it.

**The ask.** Detection returns every rim loop it accepts, each classified - `outer` (the trim line) or `hole` (an
opening inside the outer one) - with the existing frame, opening direction and visibility mask computed from the
outer loop as today. A shape where no outer loop can be told apart returns a reason code, not the smaller loop.
The one-loop field can stay for older callers as "the outer loop".

**Acceptance.** On the public reference aligner (`docs/dental-reference/reference-aligner.stl`) the outer loop is
unchanged. On a palate-covering fixture with one hole (a synthetic one is enough - no patient scan), two loops come
back, outer and hole, and the outer is the one the frame is built from.

**What the app does with it.** Edit rim outlines every loop (docs/EDIT-WORKFLOW-PLAN.md section 7a), and Detect again
on a saved project shows "Detection found a different rim" when this update finds more than it did.

**WITHDRAWN 2026-11-29, the same day - the diagnosis above was wrong.** What Edit rim draws on a detected area is
the two-contour REGION (`dental/region.rs` `detect_region`: `outer_contour` + `central_opening`), not `trace_rim`'s
loop, and the region already returns both the outer trim and the hole. The host drew the outer one in ink and only
the hole in the rim colour; mixodental fixed that display. `trace_rim` keeping one loop of its pair is real but did
not cause what the owner saw, so nothing is asked of the engine here.
