// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the printable STL of one lab result - the model and the supports the lab built, placed on the plate - made
 * by the engine's own encoder (`encodeStl`, the same the app's Export uses). Opt-in per run (MIXO_EXPORT_STL, set by the
 * lab server's /export), so ordinary review runs and the files the real-scan gate compares are unchanged.
 *
 * The parts are the model and its support mesh, both in the model's own frame, moved by the run's job transform -
 * the frame the engine built the supports in. A file whose lowest point is not on the plate (y = 0 within
 * PLATE_TOLERANCE_MM) is refused with the reason instead of written: a print file that floats or sinks is worse than
 * none, and that is the one check that says the frame was the right one.
 *
 * Review only, like everything the lab makes: the lab says so beside the file, and the owner checks it before printing.
 */
import { encodeStl } from '@mixo-geocore/host/supports/export';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';

export const PLATE_TOLERANCE_MM = 0.05;

type Frame = { position: readonly number[]; rotation: readonly number[] };

/** The lowest Z of a binary STL (Z up: the plate is z = 0). */
export function lowestZ(stl: ArrayBuffer): number {
  const view = new DataView(stl);
  const triangles = view.getUint32(80, true);
  let lowest = Infinity;
  for (let t = 0; t < triangles; t += 1) {
    const at = 84 + t * 50 + 12;
    for (let v = 0; v < 3; v += 1) lowest = Math.min(lowest, view.getFloat32(at + v * 12 + 8, true));
  }
  return lowest;
}

/** The printable STL, or why it was not made. */
export function printStl(model: TriangleMesh, supports: TriangleMesh, frame: Frame): { bytes: ArrayBuffer; triangles: number } | { error: string } {
  if (supports.indices.length === 0) return { error: 'the run built no supports, so there is nothing to print' };
  const transform = { position: [...frame.position] as [number, number, number], rotation: [...frame.rotation] as [number, number, number] };
  const bytes = encodeStl([{ mesh: model, transform }, { mesh: supports, transform }]);
  const low = lowestZ(bytes);
  if (Math.abs(low) > PLATE_TOLERANCE_MM) return { error: `the print would not sit on the plate (lowest point ${low.toFixed(2)} mm) - not written` };
  return { bytes, triangles: (model.indices.length + supports.indices.length) / 3 };
}
