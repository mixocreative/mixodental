// Copyright (c) Mixo Creative.

/*
 * WHICH TRIM THRESHOLD DO THE 2 'no-trim' ALIGNERS MISS, AND BY HOW MUCH? Round 30 (Fable D2, Codex D2), evidence only.
 *
 * `orientFailProbe.ts` showed b65c27bb25 and c41699153a fail `no-trim` on the aligner part itself. geocore exposes no
 * trim-chain diagnostic for aligners to TS (only denture reviews return chains), but every trim threshold is a profile
 * field. So this registers throw-away copies of the Generic aligner type with ONE threshold scaled (x0.5, x0.75, x1.25,
 * x1.5), orients every aligner scan under each, and prints the variants that change either failing scan - with how many
 * of the scans that orient today it would lose. Nothing is saved; the copies live only in this process.
 * Scans are named by content hash only (file names mean nothing here).
 *
 * Run: npx vite-node --script scripts/perf/trimThresholdProbe.ts
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { parseStl, useNodeEngine } from '../node-engine';
import { orientDentalAligner } from '@mixo-geocore/host/dental/dentalOrient';
import { registerAlignerProfile } from '@mixo-geocore/host/dental/registerProfile';
// @ts-expect-error - a plain .mjs module with no type declarations
import { sampleScans } from '../samples.mjs';

useNodeEngine();
const TARGETS = new Set(['b65c27bb25', 'c41699153a']);
const TRIM_KEYS = ['sharpAngleDeg', 'loopMinPerimeterMm', 'loopBandFraction', 'loopBandMinMm', 'loopRadiusRatioMin', 'loopExtentMin',
  'ridgeFirstMinMm', 'ridgeSecondMinMm', 'ridgeExtentMin', 'connectorAngleDeg'];
const FACTORS = [0.5, 0.75, 1.25, 1.5];

const typeFile = JSON.parse(readFileSync(resolve('types/aligner/aligner-generic.20261130-095551.type.json'), 'utf8'));
const base = typeFile.profile as { thresholds: Record<string, number> } & Record<string, unknown>;
const scans = (sampleScans('aligner') as string[]).map((path) => {
  const bytes = readFileSync(path);
  const print = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  return { print, mesh: parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`) };
});
const outcome = (profile: string, mesh: (typeof scans)[number]['mesh']): string => {
  const answer = orientDentalAligner(mesh, profile);
  return answer.kind === 'oriented' ? 'oriented' : answer.reason;
};

registerAlignerProfile(JSON.stringify({ ...base, id: 'probe-base', name: { en: 'probe base', ja: 'probe base', 'zh-Hant': 'probe base' } }));
const baseline = new Map(scans.map((s) => [s.print, outcome('probe-base', s.mesh)]));
console.log(`baseline: ${[...baseline].filter(([, o]) => o === 'oriented').length}/${scans.length} oriented; targets ${
  [...TARGETS].map((t) => `${t}=${baseline.get(t)}`).join(', ')}`);

const hits: { key: string; from: number; to: number }[] = [];
for (const key of TRIM_KEYS) {
  const value = base.thresholds[key];
  if (typeof value !== 'number') { console.log(`${key}: not in the profile`); continue; }
  for (const factor of FACTORS) {
    const id = `probe-${key}-${factor}`;
    const scaled = Math.round(value * factor * 1000) / 1000;
    try {
      registerAlignerProfile(JSON.stringify({ ...base, id, name: { en: id, ja: id, 'zh-Hant': id },
        thresholds: { ...base.thresholds, [key]: scaled } }));
    } catch (error) {
      console.log(`${key} ${value} -> ${scaled}: refused (${(error as Error).message})`);
      continue;
    }
    const targets = [...TARGETS].map((t) => `${t}=${outcome(id, scans.find((s) => s.print === t)!.mesh)}`);
    if (targets.every((line, i) => line.endsWith(`=${baseline.get([...TARGETS][i]!)}`))) continue;
    const lost = scans.filter((s) => baseline.get(s.print) === 'oriented' && outcome(id, s.mesh) !== 'oriented').map((s) => s.print);
    console.log(`${key} ${value} -> ${scaled}: ${targets.join(', ')}; loses ${lost.length} that orient today${lost.length ? ` (${lost.join(' ')})` : ''}`);
    hits.push({ key, from: value, to: scaled });
  }
}

// A coarse step that changed a target: walk 10 even steps from today's value to it, to find where each target flips and
// where the first scan that orients today is lost - the window, if any, between the two.
for (const hit of hits) {
  for (let step = 1; step <= 10; step += 1) {
    const scaled = Math.round((hit.from + ((hit.to - hit.from) * step) / 10) * 1000) / 1000;
    const id = `probe-fine-${hit.key}-${scaled}`;
    registerAlignerProfile(JSON.stringify({ ...base, id, name: { en: id, ja: id, 'zh-Hant': id },
      thresholds: { ...base.thresholds, [hit.key]: scaled } }));
    const targets = [...TARGETS].map((t) => `${t}=${outcome(id, scans.find((s) => s.print === t)!.mesh)}`);
    const lost = scans.filter((s) => baseline.get(s.print) === 'oriented' && outcome(id, s.mesh) !== 'oriented').length;
    console.log(`fine ${hit.key} ${scaled}: ${targets.join(', ')}; loses ${lost}`);
  }
}
console.log('DONE');
