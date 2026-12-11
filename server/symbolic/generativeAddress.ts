import crypto from 'node:crypto';
import {
  BLACK_BOOK_DIMENSIONS,
  type BlackBookDimension,
  computeWheelProvenance,
  type WheelProvenanceCode,
} from './dimensional.ts';

/**
 * Adapted with provenance from justappgrabbin/Generative-address-system
 * (Synthia-Generative-Address-Morphology-Integrated-v0.2.1-RUNNABLE):
 *   - canonical-address.mjs
 *   - fine-index.mjs
 *   - execution-address-resolver.mjs
 */

export const CANONICAL_ADDRESS_FIELDS = [
  'planetary',
  'dimension',
  'gate',
  'line',
  'color',
  'tone',
  'base',
  'degree',
  'minute',
  'second',
  'arcAxis',
  'zodiac',
  'house',
] as const;

export const CANONICAL_AXES = ['Vertical', 'Horizontal', 'Diagonal'] as const;
export type CanonicalAxis = (typeof CANONICAL_AXES)[number];

export const PLANETARY_BODIES = [
  'Sun',
  'Earth',
  'North Node',
  'South Node',
  'Moon',
  'Mercury',
  'Venus',
  'Mars',
  'Jupiter',
  'Saturn',
  'Uranus',
  'Neptune',
  'Pluto',
] as const;

export const CANONICAL_CARDINALITIES = {
  planetary: 13,
  dimension: 5,
  gate: 64,
  line: 6,
  color: 6,
  tone: 6,
  base: 5,
  degree: {
    kind: '5-of-29',
    bands: 5,
    subdivisions: 29,
    gateSpan: { degrees: 5, minutes: 37, seconds: 30 },
  },
  minute: 60,
  second: 60,
  arcUnit: 99,
  zodiac: 12,
  house: 12,
} as const;

export const TOTAL_FINE_UNITS = 64 * 6 * 6 * 6 * 5 * 99; // 6,842,880

export interface CanonicalDegree {
  band: number; // 1..5
  subdivision: number; // 1..29
  structure: string;
}

export interface CanonicalArcAxis {
  arcUnit: number; // 1..99
  axis: CanonicalAxis;
}

export interface CanonicalGasAddress {
  planetary: number; // 1..13
  dimension: BlackBookDimension;
  gate: number; // 1..64
  line: number; // 1..6
  color: number; // 1..6
  tone: number; // 1..6
  base: number; // 1..5
  degree: CanonicalDegree;
  minute: number; // 0..59
  second: number; // 0..59
  arcAxis: CanonicalArcAxis;
  zodiac: number; // 1..12
  house: number; // 1..12
}

export interface ResolvedGasEnvelope {
  authorityMode: 'computational-coordinate' | 'creator-authoritative';
  intrinsicSemanticClaim: boolean;
  canonicalKey: string;
  fineIndex: number;
  fineProjectionNote: string;
  contentSha256: string;
  address: CanonicalGasAddress;
}

function assertIntRange(name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} out of range: expected integer ${min}..${max}, got ${String(value)}`);
  }
}

export function validateCanonicalGasAddress(address: CanonicalGasAddress): true {
  assertIntRange('planetary', address.planetary, 1, 13);
  if (!BLACK_BOOK_DIMENSIONS.some((d) => d.name === address.dimension)) {
    throw new RangeError(`dimension out of range: ${String(address.dimension)}`);
  }
  assertIntRange('gate', address.gate, 1, 64);
  assertIntRange('line', address.line, 1, 6);
  assertIntRange('color', address.color, 1, 6);
  assertIntRange('tone', address.tone, 1, 6);
  assertIntRange('base', address.base, 1, 5);
  assertIntRange('degree.band', address.degree.band, 1, 5);
  assertIntRange('degree.subdivision', address.degree.subdivision, 1, 29);
  assertIntRange('minute', address.minute, 0, 59);
  assertIntRange('second', address.second, 0, 59);
  assertIntRange('arcAxis.arcUnit', address.arcAxis.arcUnit, 1, 99);
  if (!CANONICAL_AXES.includes(address.arcAxis.axis)) {
    throw new RangeError(`arcAxis.axis must be one of ${CANONICAL_AXES.join(', ')}`);
  }
  assertIntRange('zodiac', address.zodiac, 1, 12);
  assertIntRange('house', address.house, 1, 12);
  return true;
}

export function formatCanonicalGasKey(address: CanonicalGasAddress): string {
  validateCanonicalGasAddress(address);
  return [
    `P${String(address.planetary).padStart(2, '0')}`,
    `D:${address.dimension}`,
    `G${String(address.gate).padStart(2, '0')}.${address.line}.${address.color}.${address.tone}.${address.base}`,
    `Deg${address.degree.band}-${String(address.degree.subdivision).padStart(2, '0')}`,
    `${String(address.minute).padStart(2, '0')}m${String(address.second).padStart(2, '0')}s`,
    `Arc${String(address.arcAxis.arcUnit).padStart(2, '0')}:${address.arcAxis.axis}`,
    `Z${String(address.zodiac).padStart(2, '0')}`,
    `H${String(address.house).padStart(2, '0')}`,
  ].join('/');
}

/**
 * Exact 6-field fine-index encoding (Gate x Line x Color x Tone x Base x ArcUnit = 6,842,880).
 * Intentionally does NOT replace the full 13-part canonical spine.
 */
export function fineIndexForAddress(addr: {
  gate: number;
  line: number;
  color: number;
  tone: number;
  base: number;
  arcUnit: number;
}): number {
  assertIntRange('gate', addr.gate, 1, 64);
  assertIntRange('line', addr.line, 1, 6);
  assertIntRange('color', addr.color, 1, 6);
  assertIntRange('tone', addr.tone, 1, 6);
  assertIntRange('base', addr.base, 1, 5);
  assertIntRange('arcUnit', addr.arcUnit, 1, 99);
  let n = addr.gate - 1;
  n = n * 6 + (addr.line - 1);
  n = n * 6 + (addr.color - 1);
  n = n * 6 + (addr.tone - 1);
  n = n * 5 + (addr.base - 1);
  n = n * 99 + (addr.arcUnit - 1);
  return n;
}

export function addressSliceForFineIndex(index: number): {
  gate: number;
  line: number;
  color: number;
  tone: number;
  base: number;
  arcUnit: number;
} {
  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_FINE_UNITS) {
    throw new RangeError(`fine index out of range: expected 0..${TOTAL_FINE_UNITS - 1}, got ${index}`);
  }
  let n = index;
  const arcUnit = (n % 99) + 1; n = Math.floor(n / 99);
  const base = (n % 5) + 1; n = Math.floor(n / 5);
  const tone = (n % 6) + 1; n = Math.floor(n / 6);
  const color = (n % 6) + 1; n = Math.floor(n / 6);
  const line = (n % 6) + 1; n = Math.floor(n / 6);
  const gate = n + 1;
  return { gate, line, color, tone, base, arcUnit };
}

function fnv1a32(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function takeBig(n: bigint, radix: number): { digit: number; rest: bigint } {
  const r = BigInt(radix);
  return { digit: Number(n % r), rest: n / r };
}

/**
 * Deterministically resolves a computational 13-part coordinate from artifact/payload + execution evidence.
 * Preserves contentSha256 separately as provenance ONLY, and explicitly marks intrinsicSemanticClaim=false.
 */
export function resolveComputationalGasAddress(input: {
  name: string;
  content: string;
  executionSummary?: string;
  authoritativeOverride?: Partial<CanonicalGasAddress>;
}): ResolvedGasEnvelope {
  const contentSha256 = crypto.createHash('sha256').update(input.content).digest('hex');
  const seedPayload = JSON.stringify({
    name: input.name,
    contentLen: input.content.length,
    executionSummary: input.executionSummary ?? null,
    contentSha256,
  });

  const hA = BigInt(fnv1a32(`A:${seedPayload}`));
  const hB = BigInt(fnv1a32(`B:${seedPayload}`));
  const hC = BigInt(fnv1a32(`C:${seedPayload}`));
  const hD = BigInt(fnv1a32(`D:${seedPayload}`));
  let n = (hA << 96n) | (hB << 64n) | (hC << 32n) | hD;

  let x = takeBig(n, 12); const house = x.digit + 1; n = x.rest;
  x = takeBig(n, 12); const zodiac = x.digit + 1; n = x.rest;
  x = takeBig(n, 99); const arcUnit = x.digit + 1; n = x.rest;
  x = takeBig(n, 60); const second = x.digit; n = x.rest;
  x = takeBig(n, 60); const minute = x.digit; n = x.rest;
  x = takeBig(n, 29); const degreeSub = x.digit + 1; n = x.rest;
  x = takeBig(n, 5); const degreeBand = x.digit + 1; n = x.rest;
  x = takeBig(n, 5); const base = x.digit + 1; n = x.rest;
  x = takeBig(n, 6); const tone = x.digit + 1; n = x.rest;
  x = takeBig(n, 6); const color = x.digit + 1; n = x.rest;
  x = takeBig(n, 6); const line = x.digit + 1; n = x.rest;
  x = takeBig(n, 64); const gate = x.digit + 1; n = x.rest;
  x = takeBig(n, 5); const dimIdx = x.digit; n = x.rest;
  x = takeBig(n, 13); const planetary = x.digit + 1;

  const computed: CanonicalGasAddress = {
    planetary,
    dimension: BLACK_BOOK_DIMENSIONS[dimIdx].name,
    gate,
    line,
    color,
    tone,
    base,
    degree: {
      band: degreeBand,
      subdivision: degreeSub,
      structure: '5-of-29 (5°37′30″ gate-span)',
    },
    minute,
    second,
    arcAxis: {
      arcUnit,
      axis: CANONICAL_AXES[(arcUnit - 1) % 3],
    },
    zodiac,
    house,
  };

  const hasOverride = Boolean(input.authoritativeOverride && Object.keys(input.authoritativeOverride).length > 0);
  const address: CanonicalGasAddress = hasOverride
    ? {
        ...computed,
        ...input.authoritativeOverride,
        degree: input.authoritativeOverride?.degree ?? computed.degree,
        arcAxis: input.authoritativeOverride?.arcAxis ?? computed.arcAxis,
      }
    : computed;

  validateCanonicalGasAddress(address);
  const fineIndex = fineIndexForAddress({
    gate: address.gate,
    line: address.line,
    color: address.color,
    tone: address.tone,
    base: address.base,
    arcUnit: address.arcAxis.arcUnit,
  });

  return {
    authorityMode: hasOverride ? 'creator-authoritative' : 'computational-coordinate',
    intrinsicSemanticClaim: false,
    canonicalKey: formatCanonicalGasKey(address),
    fineIndex,
    fineProjectionNote: `6-field projection (${fineIndex} / ${TOTAL_FINE_UNITS - 1}); does not replace full 13-part spine.`,
    contentSha256,
    address,
  };
}

/**
 * 26-Position Per-Chart Activation Mesh (13 Design + 13 Personality)
 * retaining per-gate wheel provenance d + 2*p instead of collapsing to binary active state.
 */
export interface ChartGateActivation {
  planetaryIndex: number; // 1..13
  body: string;
  designGate: number;
  designLine: number;
  personalityGate: number;
  personalityLine: number;
}

export interface ChartPositionMesh {
  creatorId: string;
  positions26Count: 26;
  activations: ChartGateActivation[];
  gateProvenanceMap: Record<number, WheelProvenanceCode>;
  designOnlyGates: number[];
  personalityOnlyGates: number[];
  bothWheelGates: number[];
}

export function buildDeterministic26PositionMesh(creatorId: string, seedPhrase?: string): ChartPositionMesh {
  const seed = `${creatorId}:${seedPhrase ?? 'birth-calibration'}`;
  const activations: ChartGateActivation[] = [];
  const designSet = new Set<number>();
  const personalitySet = new Set<number>();

  for (let i = 0; i < 13; i++) {
    const hD = fnv1a32(`D:${i}:${seed}`);
    const hP = fnv1a32(`P:${i}:${seed}`);
    const designGate = (hD % 64) + 1;
    const designLine = ((hD >>> 6) % 6) + 1;
    const personalityGate = (hP % 64) + 1;
    const personalityLine = ((hP >>> 6) % 6) + 1;
    designSet.add(designGate);
    personalitySet.add(personalityGate);
    activations.push({
      planetaryIndex: i + 1,
      body: PLANETARY_BODIES[i],
      designGate,
      designLine,
      personalityGate,
      personalityLine,
    });
  }

  const gateProvenanceMap: Record<number, WheelProvenanceCode> = {};
  const designOnlyGates: number[] = [];
  const personalityOnlyGates: number[] = [];
  const bothWheelGates: number[] = [];

  for (let gate = 1; gate <= 64; gate++) {
    const prov = computeWheelProvenance(designSet.has(gate), personalitySet.has(gate));
    if (prov.code !== 0) {
      gateProvenanceMap[gate] = prov.code;
      if (prov.code === 1) designOnlyGates.push(gate);
      else if (prov.code === 2) personalityOnlyGates.push(gate);
      else if (prov.code === 3) bothWheelGates.push(gate);
    }
  }

  return {
    creatorId,
    positions26Count: 26,
    activations,
    gateProvenanceMap,
    designOnlyGates,
    personalityOnlyGates,
    bothWheelGates,
  };
}

export function compareChartPositionMeshes(meshA: ChartPositionMesh, meshB: ChartPositionMesh): {
  sharedBothWheelGates: number[];
  electromagneticPairs: Array<{ gateA: number; provA: WheelProvenanceCode; gateB: number; provB: WheelProvenanceCode; relation: string }>;
  positionCouplingScore: number;
} {
  const sharedBothWheelGates: number[] = [];
  const electromagneticPairs: Array<{ gateA: number; provA: WheelProvenanceCode; gateB: number; provB: WheelProvenanceCode; relation: string }> = [];

  for (let g = 1; g <= 64; g++) {
    const a = meshA.gateProvenanceMap[g] ?? 0;
    const b = meshB.gateProvenanceMap[g] ?? 0;
    if (a > 0 && b > 0) {
      if (a === 3 && b === 3) sharedBothWheelGates.push(g);
      if (a !== b) {
        electromagneticPairs.push({
          gateA: g,
          provA: a,
          gateB: g,
          provB: b,
          relation: `Wheel-asymmetric resonance on Gate ${g} (A:${a} vs B:${b})`,
        });
      }
    }
  }

  const unionCount = new Set([
    ...Object.keys(meshA.gateProvenanceMap),
    ...Object.keys(meshB.gateProvenanceMap),
  ]).size;
  const overlapCount = Object.keys(meshA.gateProvenanceMap).filter((g) => Boolean(meshB.gateProvenanceMap[Number(g)])).length;
  const positionCouplingScore = unionCount > 0 ? Number((overlapCount / unionCount).toFixed(4)) : 0;

  return {
    sharedBothWheelGates,
    electromagneticPairs: electromagneticPairs.slice(0, 12),
    positionCouplingScore,
  };
}
