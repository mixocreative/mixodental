import type { SupportProblem } from '@mixo-geocore/host/core/analysis/supportCheck';
import type { PlacementResult } from '@mixo-geocore/host/core/analysis/types';
import type { CheckJob, DentalPlacementJob, PlacementJob } from '@mixo-geocore/host/core/jobs';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import type { DentalRegionProposal } from '@mixo-geocore/host/dental/dentalRegion';
import type { DentalTuning } from '@mixo-geocore/host/dental/dentalTuning';
import type { DentalOrientation } from '@mixo-geocore/host/dental/dentalOrient';
import type { TiltScan, TiltScanSettings } from '@mixo-geocore/host/dental/dentalTilt';
import type { DentalBuildInput } from '../dental/confirmTilt';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { AreaRisk, AreaRiskJob } from '../dental/areaRisk';
import type { FlatBase } from '../anyModel/layFlat';
import type { ImportDiagnosis } from '../state/diagnosis';

/** One analysis job: automatic placement or a support check (the mesh arrives as a transferred copy). */
export type AnalysisTask =
  | { kind: 'place'; job: PlacementJob }
  | { kind: 'dental-place'; job: DentalPlacementJob }
  | { kind: 'dental-orient'; job: { mesh: TriangleMesh; profile: string } }
  | { kind: 'dental-region'; job: { mesh: TriangleMesh; profile: string } }
  /** Step 2/3 tuning: the strip retuned and the contacts placed on it, in one job (one worker round trip). */
  | { kind: 'dental-retune-place'; job: DentalPlacementJob & { tuning: DentalTuning } }
  /** Step 1: the print-angle search, once per file (progress: tilts done / total). */
  | { kind: 'dental-tilt-scan'; job: { mesh: TriangleMesh; profile: string; settings: TiltScanSettings } }
  /** Step 1 Next: the automatic pick's confirm builds, the pick then the next tilts in pick order. */
  | { kind: 'dental-confirm-tilt'; job: DentalBuildInput & { rotations: Vector[] } }
  /** Step 2: the overhang low points outside the permitted area (PD.1). */
  | { kind: 'dental-risk'; job: AreaRiskJob }
  /** "Any model": the largest flat face, to lay the model on (`src/anyModel/layFlat.ts`). */
  | { kind: 'flat-base'; job: { mesh: TriangleMesh } }
  /** An aligner refused as an unsound mesh: take out its collapsed triangles (round 33, `useBatchDetect.ts`). */
  | { kind: 'drop-collapsed'; job: { mesh: TriangleMesh } }
  | { kind: 'check'; job: CheckJob };

export type AnalysisResult =
  | { kind: 'placed'; result: PlacementResult }
  | { kind: 'dental-placed'; result: PlacementResult }
  | { kind: 'dental-orient-result'; orientation: DentalOrientation }
  | { kind: 'dental-region-result'; region: DentalRegionProposal }
  /** `placement` is the placement on the retuned region (absent when the retune found none). */
  | { kind: 'dental-retuned'; region: DentalRegionProposal; placement?: PlacementResult }
  | { kind: 'dental-tilt-scanned'; scan: TiltScan }
  | { kind: 'dental-tilt-confirmed'; confirmed: number | undefined; tried: number }
  | { kind: 'dental-risks'; risks: AreaRisk[] }
  | { kind: 'flat-base-result'; base: FlatBase }
  /** The triangles kept (positions are unchanged, so only indices come back), how many went, and the new health. */
  | { kind: 'collapsed-dropped'; indices: Uint32Array; removed: number; diagnosis: ImportDiagnosis }
  | { kind: 'checked'; problems: SupportProblem[] };
