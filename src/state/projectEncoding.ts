/**
 * The project file's JSON encoding: typed arrays as base64 bytes, read back in either the old `values` shape or the
 * current `b64` one. One job - text in, scene out - with validation delegated to `sceneNormalize.ts`.
 */
import type { PrintScene } from './project';
import { normalizeScene } from './sceneNormalize';

export function serializeScene(scene: PrintScene): string {
  return JSON.stringify(normalizeScene(scene), sceneJsonReplacer);
}

export function deserializeScene(serialized: string): PrintScene {
  return normalizeScene(JSON.parse(serialized, sceneJsonReviver) as PrintScene);
}

/*
 * A MESH IS WRITTEN AS BYTES, NOT AS A LIST OF NUMBERS, AND THAT WAS A CRASH.
 *
 * This used to be `values: Array.from(value)`, which turns every vertex into decimal TEXT:
 * `JSON.stringify` then writes about 10-18 characters per float where the float is 4 bytes. One
 * 374k-triangle aligner came to roughly 18.5 MB of string, so a case reached V8's ~512 MB maximum
 * string length at about **29 models** - and the failure is the worst kind this app has. The
 * operator saves at the end of a long session, the tab dies with a string-length error nobody can
 * act on, and every hand edit goes with it.
 *
 * Base64 of the raw bytes is 4 characters per 3 bytes: about 5.3 characters per float against 10-18,
 * so the same aligner is ~9 MB and the ceiling moves to about **57 models**. It is also far faster
 * to read back - one decode instead of a million `parseFloat`s.
 *
 * DEBT, WRITTEN DOWN RATHER THAN LEFT SILENT: this doubles the headroom, it does not remove the
 * ceiling. A project file is still ONE JSON string, so a 60-model case of heavy scans can still
 * reach it. The real fix is a container - JSON for the structure, mesh bytes as separate binary
 * parts - which is a format change with a migration, and is the next step when cases outgrow this.
 *
 * BYTE ORDER: the bytes are written in the platform's order. Every platform this ships to is
 * little-endian, and a project file moving between architectures is not a case this app has; if it
 * ever is, the container above is where that gets fixed too.
 */

/**
 * `btoa` takes a string, so the bytes are handed over in chunks: `String.fromCharCode(...bytes)`
 * on a real mesh is a million arguments in one call and overflows the stack.
 */
const BASE64_CHUNK = 0x8000;

function toBase64(view: Float32Array | Uint32Array | Uint8Array): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = '';
  for (let at = 0; at < bytes.length; at += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_CHUNK));
  }
  return btoa(binary);
}

/** The bytes back, in a buffer of their own so a Float32Array over it is always aligned. */
function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

export function sceneJsonReplacer(_key: string, value: unknown): unknown {
  if (value instanceof Float32Array) return { $printSceneType: 'Float32Array', b64: toBase64(value) };
  if (value instanceof Uint32Array) return { $printSceneType: 'Uint32Array', b64: toBase64(value) };
  if (value instanceof Uint8Array) return { $printSceneType: 'Uint8Array', b64: toBase64(value) };
  return value;
}

export function sceneJsonReviver(_key: string, value: unknown): unknown {
  if (!isTypedArrayEncoding(value)) return value;
  /*
   * BOTH FORMATS ARE READ, and the old one is not a fallback to be removed later: every project
   * file already on a customer's disk holds `values`, and a saved case is the work of a day.
   */
  if (value.values !== undefined) {
    if (value.$printSceneType === 'Float32Array') return new Float32Array(value.values);
    return value.$printSceneType === 'Uint32Array' ? new Uint32Array(value.values) : new Uint8Array(value.values);
  }
  /*
   * NO FALLBACK HERE, AND THE `?? ''` THAT WAS HERE WAS A SILENT DATA LOSS.
   *
   * A node that claims to be a Float32Array and carries no payload - truncated, hand-edited, written
   * by a build that spelled it differently - became an EMPTY array. Nothing downstream caught it:
   * `assertSoundMeshes` checks `instanceof` and `length % 3`, and zero passes both. The project
   * opened with no error at all, the card was a blank frame for ever, and the budget line counted
   * the unit as nothing. A refusal the operator can act on beats a case that opens empty.
   */
  if (typeof value.b64 !== 'string') throw new TypeError(`${value.$printSceneType} entry has no data`);
  const bytes = fromBase64(value.b64);
  if (value.$printSceneType === 'Uint8Array') return bytes;
  return value.$printSceneType === 'Float32Array'
    ? new Float32Array(bytes.buffer, 0, bytes.byteLength / Float32Array.BYTES_PER_ELEMENT)
    : new Uint32Array(bytes.buffer, 0, bytes.byteLength / Uint32Array.BYTES_PER_ELEMENT);
}

/** Either shape: `b64` as written since the string-limit fix, `values` as every older file holds. */
function isTypedArrayEncoding(value: unknown): value is { $printSceneType: 'Float32Array' | 'Uint32Array' | 'Uint8Array'; values?: number[]; b64?: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const encoded = value as Record<string, unknown>;
  if (encoded.$printSceneType !== 'Float32Array' && encoded.$printSceneType !== 'Uint32Array' && encoded.$printSceneType !== 'Uint8Array') return false;
  // EITHER SHAPE, and the checks stay as strict as they were: `b64` as written since the
  // string-limit fix, `values` as every older file holds. Nothing else is a typed array - a file
  // claiming the type with neither payload must fall through and be refused by `normalizeScene`,
  // not revived as an empty array that passes validation and prints nothing.
  if (typeof encoded.b64 === 'string') return true;
  return Array.isArray(encoded.values) && encoded.values.every((entry) => typeof entry === 'number');
}
