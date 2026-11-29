import type { ArcRotateCamera } from '@babylonjs/core';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import { insertAnchor, moveAnchor, type SurfacePath } from '../../../core/surfacePath/path';
import { rimTapAt, rimTargetAt } from '../../../dental/rim/rimTarget';
import type { SpanSampler } from '../../../core/surfacePath/spanSampler';
import { beginDrag } from '../dragSession';
import { attachOrbit } from './orbit';
import type { SurfacePointer } from './surfacePointer';

/*
 * Rim define mode: placing anchors, picking one up, inserting one into the drawn line and dragging
 * it. Ports the rim half of `UnitObject`'s pointer handling.
 *
 * THE HOUSE RULE, and everything here follows from it: THE TARGET UNDER THE PRESS DECIDES, not an
 * armed tool. A handle is picked up. Bare line takes a NEW handle and picks that up, so inserting
 * and dragging are one gesture. Anything else picks up nothing and is left alone, so it reaches
 * the camera and the view orbits -- where the drag starts decides.
 *
 * THE DECISIONS ARE `rimTapAt` AND `rimTargetAt`, both renderer-free, so this view and the three.js
 * one place and grab anchors in exactly the same places.
 *
 * A CLICK THAT ENDS A DRAG IS NOT A TAP. The browser fires a click on release after every drag, so
 * the tap path is guarded by how far the pointer travelled -- `rimTapAt` takes that distance and
 * decides. Without it, dragging a handle would drop a fresh anchor wherever it was released.
 *
 * ONE DRAG IS ONE STEP ON THE HISTORY. `onRimPath` fires once, on release. An inserted anchor is
 * the exception and gets its own step BEFORE the drag moves it, because it is an edit in its own
 * right.
 *
 * THE ENDINGS ARE `../dragSession.ts`'s, shared with the three.js view: the release is heard on the
 * WINDOW rather than the canvas, because a drag ending off the canvas would otherwise leave the
 * anchor glued to a pointer with no button held - and so are pointercancel, the window losing focus
 * and Escape, two of which this file never heard at all.
 */

/** A rim with nothing in it: an OPEN path with no anchors, so the first press appends. */
const EMPTY_RIM: SurfacePath = { anchors: [], closed: false };

export interface RimDrawInput {
  canvas: HTMLCanvasElement;
  camera: ArcRotateCamera;
  pointer: SurfacePointer;
  /** True only while rim define mode has the pointer. */
  drawing: () => boolean;
  /** The unit being drawn on, and its draft, or undefined when neither applies. */
  draft: () => { unitId: string; path: SurfacePath | undefined; spans?: SpanSampler | undefined; snap?: boolean } | undefined;
  onRimPoint: (unitId: string, point: Vector, normal: Vector) => void;
  onRimPath: (unitId: string, path: SurfacePath) => void;
  onRimSelect: (at: number | undefined) => void;
  /** The path to draw while a drag is carrying an anchor, so the line follows the pointer. */
  onDragPath: (path: SurfacePath | undefined) => void;
  /**
   * Whether the pointer is on the model this drawing belongs to - for the CURSOR, nothing else.
   *
   * Rim define mode showed the camera's grab hand over the model until 2026-11-17, because the
   * viewport decided "is the pointer holding a tool" from whether a BRUSH was armed, and this mode
   * has none (`viewport/toolSurface.ts`). The pick that answers it was already being made here on
   * every move and thrown away unless a drag was running.
   */
  onHover: (over: boolean) => void;
}

/** Attaches rim drawing and returns its detacher. */
export function attachRimDraw(input: RimDrawInput): () => void {
  const { canvas, camera, pointer } = input;
  let drag: { unitId: string; at: number; path: SurfacePath } | undefined;
  let press: { x: number; y: number } | undefined;

  const releaseCamera = () => {
    attachOrbit(camera, canvas);
  };

  /** The session in flight, so a teardown mid-drag ends it. */
  let endDrag: (() => void) | undefined;

  /*
   * HOW THE DRAG ENDED. The camera is `dragSession`'s business now and comes back however it ends,
   * including a teardown mid-drag, so this is only what the anchor does.
   *
   * RELEASE COMMITS THE LAST VALID POINT and cancel abandons. The split matters because Escape
   * arrives as a cancel: committing there would make the key mean the opposite of what it means
   * everywhere else. Abandoning drops the local path and leaves the scene's own drawing - which the
   * drag never touched - as the one on screen. An inserted anchor stays, because inserting it was a
   * step of its own before the drag began, and one Undo removes it.
   */
  const finish = (commit: boolean) => () => {
    if (!drag) return;
    const { unitId, path } = drag;
    drag = undefined;
    endDrag = undefined;
    input.onDragPath(undefined);
    if (commit) input.onRimPath(unitId, path);
  };

  const onDown = (event: PointerEvent) => {
    press = { x: event.clientX, y: event.clientY };
    if (!input.drawing() || event.button !== 0) return;
    const draft = input.draft();
    // An armed Snap rim picks nothing up: the click that follows replaces the drawing whole.
    if (!draft?.path || draft.snap) return;
    const hit = pointer.hitAt(event.offsetX, event.offsetY);
    if (!hit || hit.unitId !== draft.unitId) return;
    const target = rimTargetAt(draft.path, hit.point, draft.spans ? { spans: draft.spans } : {});
    // Append and close are TAPS, not drags; the click handler does those.
    if (target.kind !== 'handle' && target.kind !== 'insert') return;
    const held = target.kind === 'insert'
      ? insertAnchor(draft.path, target.at, { position: target.position, normal: hit.normal })
      : draft.path;
    if (!held) return;
    // A new handle is a scene edit of its own, so it is on the undo stack before the drag moves it.
    if (target.kind === 'insert') input.onRimPath(draft.unitId, held);
    drag = { unitId: draft.unitId, at: target.at, path: held };
    input.onDragPath(held);
    endDrag = beginDrag({
      lock: () => camera.detachControl(),
      unlock: releaseCamera,
      release: finish(true),
      cancel: finish(false),
    });
    // The same press picks the anchor out, so Delete point has a subject without a third tool.
    input.onRimSelect(target.at);
  };

  const onMove = (event: PointerEvent) => {
    if (!drag) {
      // Not dragging: the same pick still answers the cursor's question, so it is not wasted.
      if (!input.drawing()) return input.onHover(false);
      const draft = input.draft();
      const at = pointer.hitAt(event.offsetX, event.offsetY);
      return input.onHover(Boolean(draft && at && at.unitId === draft.unitId));
    }
    const hit = pointer.hitAt(event.offsetX, event.offsetY);
    if (!hit || hit.unitId !== drag.unitId) return;
    const moved = moveAnchor(drag.path, drag.at, { position: hit.point, normal: hit.normal });
    if (!moved) return;
    drag = { ...drag, path: moved };
    input.onDragPath(moved);
  };

  const onClick = (event: PointerEvent) => {
    const start = press;
    press = undefined;
    if (drag || !input.drawing() || event.button !== 0) return;
    const draft = input.draft();
    if (!draft) return;
    const hit = pointer.hitAt(event.offsetX, event.offsetY);
    if (!hit || hit.unitId !== draft.unitId) return;
    const travel = start ? Math.hypot(event.clientX - start.x, event.clientY - start.y) : 0;
    const tapped = rimTapAt(draft.path ?? EMPTY_RIM, hit.point, travel, draft.spans, draft.snap).kind;
    // `onRimPoint` tells extending an open line, closing it and an armed snap apart.
    if (tapped === 'append' || tapped === 'close' || tapped === 'snap') {
      input.onRimPoint(draft.unitId, hit.world.point, hit.world.normal);
    }
  };

  // The pointer leaving the canvas must clear the hover, or the tool cursor outlives the pointer.
  const onLeave = () => input.onHover(false);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerup', onClick);
  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerleave', onLeave);
    input.onHover(false);
    canvas.removeEventListener('pointerup', onClick);
    // Silent: a teardown is not the operator deciding what the drag meant, and it hands the camera back.
    endDrag?.();
  };
}
