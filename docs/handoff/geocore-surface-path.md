# geocore: a path between two surface points that stays on the surface and prefers the edge

STATUS: the plan step agreed by Fable and Codex 2026-11-29 under the owner's delegation (mixodental
docs/EDIT-WORKFLOW-PLAN.md section 7a, step 3); drafted from that plan, not voted on separately. Sent to mixo-geocore
docs/requests/surface-path.md. Placement: docs/GEOCORE-BOUNDARY.md rule 1 - generic (mixomesh's trim and cut tools
could want it), so geocore core, not the dental crate.

**As the operator meets it.** Drawing a rim by hand, the owner wants the line between two placed points to follow the
surface - and to stick to the nearest edge in between - so no part of it lifts off the model; and one press near a
detected edge loop to take the whole loop.

**Why the host cannot do it well (read, mixodental `src/core/surfacePath/resample.ts:49`, `src/dental/rim/drawnRim.ts:77`).**
The host joins points with a centripetal Catmull-Rom curve and projects each sample by a ray along its normal; a miss
KEEPS the straight-line position, so a segment can leave the surface, and the line is drawn as chords that can cut
through the model. A path on the mesh is geometry and belongs in the engine (rule 1).

**The ask (generic).**
1. `surface_path(mesh, a, b, preference)`: a chain of mesh vertices (or edge crossings) from surface point `a` to
   `b`, never off the surface, whose cost is lowered along sharp-crease and open-boundary edges so it hugs an edge when
   one runs between them. It REFUSES with a reason code ("no connection on this body", "longer than the cap") rather
   than return a lifted or shortcut path.
2. `edge_loop_near(mesh, point, reach)`: the closed sharp-crease or boundary loop within `reach` of a point, as an
   ordered vertex chain, or none - the "snap to the whole rim" press.

**Acceptance.** On the public reference aligner, every vertex of a path between two points on its trim edge lies on
that edge; between two points on a smooth area the path's length is within a few percent of the geodesic; a request
across two separate bodies returns the reason code.

**What the app does with it.** The drawn rim becomes a list of paths (closed loops and open lines) whose segments are
these chains, drawn on the surface; Snap takes a whole loop (docs/EDIT-WORKFLOW-PLAN.md section 7a).
