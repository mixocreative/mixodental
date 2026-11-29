import type * as THREE from 'three';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { sharedSession } from '@mixo-geocore/host/workers/geometryClient';
import { chainSpans, type SpanSampler } from '../../core/surfacePath/spanSampler';
import { meshChain, type ChainSession } from '../../dental/rim/meshChain';
import { sessionHandle } from './sessionMesh';
import { handleFor } from './babylon/sessionHandles';

/*
 * One job: the drawn rim's on-mesh span sampler for a renderer's mesh (`spanSampler.chainSpans` over
 * `GeometrySession.surface_path`), or undefined before the engine is ready - the callers then keep the
 * spline. ONE sampler per mesh, handed to BOTH the line and the pick, so they cannot disagree.
 */

const session = (): ChainSession | undefined => {
  const live = sharedSession() as unknown as Partial<ChainSession> | undefined;
  return live && typeof live.surface_path === 'function' ? live as ChainSession : undefined;
};

/** For the three.js view: keyed by the geometry the rim is drawn on. */
export function rimSpansForGeometry(geometry: THREE.BufferGeometry | undefined): SpanSampler | undefined {
  const engine = session();
  const handle = geometry && sessionHandle(geometry);
  const positions = geometry?.getAttribute('position')?.array;
  return engine && handle !== undefined && positions ? chainSpans(meshChain(engine, handle, positions)) : undefined;
}

// One sampler per mesh, kept: Babylon asks on every pointer event, and a fresh sampler would lose its span memo.
const byMesh = new WeakMap<TriangleMesh, SpanSampler>();

/** For the Babylon view: keyed by the core mesh, as its picks are (`sessionHandles.handleFor`). */
export function rimSpansForMesh(mesh: TriangleMesh | undefined): SpanSampler | undefined {
  if (!mesh) return undefined;
  const kept = byMesh.get(mesh);
  if (kept) return kept;
  const engine = session();
  const handle = handleFor(mesh);
  if (!engine || handle === undefined) return undefined;
  const spans = chainSpans(meshChain(engine, handle, mesh.positions));
  byMesh.set(mesh, spans);
  return spans;
}
