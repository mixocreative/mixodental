// Copyright (c) Mixo Creative.

import { orientNodes, setOrientGraph } from '@mixo-geocore/host/dental/orientGraph';
import { defaultProfileId } from '@mixo-geocore/host/dental/dentalKind';
import { FLAT_BASE_GRAPH, type FlatBase } from './layFlat';

/**
 * "Any model" Step 1: the engine's flat-base Orient graph on `mesh` (`src/anyModel/layFlat.ts`).
 *
 * THE GRAPH SLOT IS THE ENGINE'S ONE, and it is put back to the default whatever happens. It runs through the denture
 * engine's graph runner (that is where it lives), with the default denture profile only as the runner's required
 * argument; this worker runs no denture job, but a graph left set would be the next one's silent default.
 */
export function flatBase(mesh: Parameters<typeof orientNodes>[0]): FlatBase {
  setOrientGraph(FLAT_BASE_GRAPH);
  try {
    const read = orientNodes(mesh, defaultProfileId('denture'));
    if ('refused' in read) return { kind: 'refused', code: read.refused };
    const pose = read.nodes[read.outputs.pose];
    const base = read.nodes.FLAT;
    if (pose?.type !== 'pose') return { kind: 'refused', code: 'no-pose' };
    return {
      kind: 'flat', up: pose.up, lean: pose.lean, across: pose.across,
      areaMm2: base?.type === 'region' ? base.areaMm2 : 0, protrusionMm: base?.type === 'region' ? base.protrusionMm : 0,
      faces: base?.type === 'region' ? base.faces : [],
    };
  } finally {
    setOrientGraph(null);
  }
}
