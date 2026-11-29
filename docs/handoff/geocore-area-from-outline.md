# geocore: a support area from an edited outline (a drawn rim gives a detected aligner an empty area)

STATUS: agreed by Fable and Codex 2026-11-28 under the owner's delegation (mixodental docs/EDIT-WORKFLOW-PLAN.md,
round 2, R5); sent to mixo-geocore docs/requests/area-from-outline.md.
MEASURED, not traced in the engine: `src/dental/rim/seedFromContour.real.test.ts` in mixodental.

**As the operator meets it.** The owner asked for one Edit rim mode where the rim can be detected again, adjusted, or
drawn by hand. On an aligner whose support area was DETECTED, the line the operator sees as the rim is the area's
outer outline (`DentalSupportRegion.outerEdges`). They expect to drag that line a little and keep the area. Today the
only way to change it is a hand-drawn rim, and that replaces the detected area with an EMPTY one: on the public
reference aligner the detected area permits 14,141 faces; the same outline, traced as a drawn rim
(`dental_rim_from_points`) and turned into the manual-area policy, permits 0 - a drawn rim's area is only what is
painted. So the app now shows the detected outline read-only and offers "Draw the rim by hand" only with that cost
said on the key.

**Also measured.** The reference aligner's detected `DentalRim` is a `projection-fallback` boundary whose 158 points
lie within about 2 mm at the front of the arch; its outer outline is one closed loop of 2665 segments, 217 mm, every
endpoint shared by exactly two segments. Seeding an editable rim from the fallback boundary stacked every handle in
one spot, which is how the owner found this.

**Why the host cannot close it.** Turning an outline into a permitted-face area is the region detector's job (the
two-contour policy, `dental_policy`), and geometry belongs in the engine (docs/GEOCORE-BOUNDARY.md rule 1).

**The ask (generic).** Given a mesh, a profile and ONE closed outline (points on the surface, ordered), return a
support region of the same kind detection returns - the permitted faces bounded by that outline, with the same
opening handling - or a reason code when the outline cannot bound one ("not a closed loop on this mesh", "encloses
no faces", ...). The app would then seed Edit rim's points from the detected outline, and Done would keep a
detected-style area that follows the edited edge instead of emptying it.

**Evidence to attach when picked up.** The test above (public fixture `docs/dental-reference/reference-aligner.stl`)
and `scripts/test-support/contourLoop.ts`, which orders the outline segments into the loop.

**Amended 2026-11-29 (mixodental docs/EDIT-WORKFLOW-PLAN.md section 7a, step 4; Fable's vote, Codex agreeing on the
order).** The outline may be SEVERAL closed loops - an outer one and holes inside it (the two-contour region's `outer_edges` and `opening_edges` already are one such pair) -
and the region is what the outer loop bounds minus what each hole bounds. Open lines are not part of this ask: the
app refuses Done on them in words until the engine can validate one. When this lands, the app drops its explicit
"Draw the rim by hand" choice and opens a detected rim editable.
