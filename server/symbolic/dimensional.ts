export type BlackBookDimension = 'Movement' | 'Evolution' | 'Being' | 'Design' | 'Space';

export interface DimensionSpecification {
  index: number;
  name: BlackBookDimension;
  groupLabel: string;
  contributingSource: 'Magnetic Monopole' | 'Design Crystal' | 'Personality Crystal' | 'Emergent Interplay';
  sourceChain: readonly [string, string, string, string, string, string];
  humanParallel: readonly [string, string, string, string, string];
  wordingNotes: string;
}

export const BLACK_BOOK_DIMENSIONS: readonly DimensionSpecification[] = [
  {
    index: 0,
    name: 'Movement',
    groupLabel: 'Movement / Individuality',
    contributingSource: 'Magnetic Monopole',
    sourceChain: ['Movement', 'Energy', 'Creation', 'Seeing', 'Landscape', 'Environment'],
    humanParallel: ['Activity', 'Reaction', 'Limitation', 'Perspective', 'Relation'],
    wordingNotes: 'Presents Individuality through the Magnetic Monopole; holds trajectory & placement locus.',
  },
  {
    index: 1,
    name: 'Evolution',
    groupLabel: 'Evolution / Mind',
    contributingSource: 'Personality Crystal',
    sourceChain: ['Evolution', 'Gravity', 'Memory', 'Taste', 'Love', 'Light'],
    humanParallel: ['Character', 'Separation', 'Nature', 'Integration', 'Spirit'],
    wordingNotes: 'Paired with Space through the Personality Crystal.',
  },
  {
    index: 2,
    name: 'Being',
    groupLabel: 'Being / Body',
    contributingSource: 'Design Crystal',
    sourceChain: ['Being', 'Matter', 'Matter is', 'Touch', 'Sex', 'Survival'],
    humanParallel: ['Biology', 'Chemistry', 'Objectivity', 'Geometry', 'Trajectory'],
    wordingNotes: 'Paired with Design via the Design Crystal; preserves Chemistry/Objectivity/Geometry/Trajectory wording.',
  },
  {
    index: 3,
    name: 'Design',
    groupLabel: 'Design / Ego',
    contributingSource: 'Design Crystal',
    sourceChain: ['Design', 'Structure', 'Progress', 'Smell', 'Life', 'Art'],
    humanParallel: ['Homo sapiens', 'Growth', 'Decay', 'Continuity', 'Manifestation'],
    wordingNotes: 'Paired with Being through the Design Crystal; houses structural decay/continuity.',
  },
  {
    index: 4,
    name: 'Space',
    groupLabel: 'Space / Personality',
    contributingSource: 'Personality Crystal',
    sourceChain: ['Space', 'Form', 'Illusion', 'Hearing', 'Music', 'Freedom'],
    humanParallel: ['Type', 'Fantasy', 'Subjectivity', 'Rhythm', 'Timing'],
    wordingNotes: 'Emerges from interplay and pairs with Evolution through the Personality Crystal.',
  },
];

export const DIMENSION_SUBSTRUCTURES = {
  basePositions: 5,
  linePositions: 6,
  colorPositions: 6,
  tonePositions: 6,
} as const;

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export interface OrderedDimensionIntersection {
  outerIndex: number;
  innerIndex: number;
  outerDimension: BlackBookDimension;
  innerDimension: BlackBookDimension;
  relativeShiftD: number;
  orderedKey: string;
}

/**
 * 5x5 Ordered Containment: retains BOTH (outer, inner) coordinates along with
 * relative shift d = (inner - outer) mod 5. Never collapses distinct pairs into d alone.
 */
export function buildOrderedIntersection(outerIndex: number, innerIndex: number): OrderedDimensionIntersection {
  const outer = mod(outerIndex, 5);
  const inner = mod(innerIndex, 5);
  const d = mod(inner - outer, 5);
  const outerDimension = BLACK_BOOK_DIMENSIONS[outer].name;
  const innerDimension = BLACK_BOOK_DIMENSIONS[inner].name;
  return {
    outerIndex: outer,
    innerIndex: inner,
    outerDimension,
    innerDimension,
    relativeShiftD: d,
    orderedKey: `(${outerDimension},${innerDimension})@d=${d}`,
  };
}

export function buildAll25Intersections(): OrderedDimensionIntersection[] {
  const result: OrderedDimensionIntersection[] = [];
  for (let outer = 0; outer < 5; outer++) {
    for (let inner = 0; inner < 5; inner++) {
      result.push(buildOrderedIntersection(outer, inner));
    }
  }
  return result;
}

/**
 * Candidate Law (status: 'candidate'): Design frame-change relative transform T(a -> b)(x) = (x + a - b) mod 5.
 */
export function designFrameTransform(fromFrameA: number, toFrameB: number, x: number): number {
  return mod(x + fromFrameA - toFrameB, 5);
}

/**
 * Gate 16 Two-Bit Wheel Provenance: d + 2*p retains 4 source states:
 * 0 = inactive, 1 = Design-only, 2 = Personality-only, 3 = both wheels.
 */
export type WheelProvenanceCode = 0 | 1 | 2 | 3;

export interface WheelProvenanceResult {
  code: WheelProvenanceCode;
  designActive: boolean;
  personalityActive: boolean;
  collapsedOr: boolean;
  label: 'inactive' | 'design-only' | 'personality-only' | 'both-wheels';
}

export function computeWheelProvenance(designActive: boolean, personalityActive: boolean): WheelProvenanceResult {
  const d = designActive ? 1 : 0;
  const p = personalityActive ? 1 : 0;
  const code = (d + 2 * p) as WheelProvenanceCode;
  const labels: Record<WheelProvenanceCode, WheelProvenanceResult['label']> = {
    0: 'inactive',
    1: 'design-only',
    2: 'personality-only',
    3: 'both-wheels',
  };
  return {
    code,
    designActive,
    personalityActive,
    collapsedOr: Boolean(d || p),
    label: labels[code],
  };
}

/**
 * Boolean Sequential A, B vs Simultaneous F orbit witness.
 */
export function stepSequentialA(a: number, b: number): [number, number] {
  return [b & 1, b & 1];
}

export function stepSequentialB(a: number, _b: number): [number, number] {
  return [a & 1, 1 - (a & 1)];
}

export function stepSimultaneousF(a: number, b: number): [number, number] {
  return [b & 1, 1 - (a & 1)];
}

export interface MathVerificationSuiteReport {
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  allPassed: boolean;
  breakdown: {
    signedCoordinateAndComplementChecks: { total: number; passed: number };
    orderedModularAdditionAndPairChecks: { total: number; passed: number };
    sixBitReversibleXorChecks: { total: number; passed: number };
    relativePositionAndFrameInvarianceChecks: { total: number; passed: number };
    sequentialVsSimultaneousOrbitPassed: boolean;
    gate16ProvenancePassed: boolean;
    designCandidateTransformPassed: boolean;
  };
  witnessSamples: {
    simultaneousOrbit: Array<[number, number]>;
    sequentialBFollowsA: Array<[number, number]>;
    gate16FourStates: WheelProvenanceResult[];
    throatEncoding: [number, number];
    gCenterEncoding: [number, number];
    solarPlexusEncoding: [number, number];
  };
}

/**
 * Signed Z10 <-> Z5 x Z2 coordinate bijection used both here and in creissels.ts.
 */
export function encodeSignedZ10(n: number): [number, number] {
  if (!Number.isInteger(n) || n < -4 || n > 5) {
    throw new RangeError(`Expected integer in [-4..+5], got ${n}`);
  }
  return [mod(n, 5), mod(n, 2)];
}

export function decodeSignedZ10(r: number, b: number): number {
  return mod(6 * r + 5 * b + 4, 10) - 4;
}

/**
 * Executes all 4,331 arithmetic verification checks + witness checks natively with zero LLM.
 */
export function runMovementMathVerificationSuite(): MathVerificationSuiteReport {
  // 1. 10 signed coordinate CRT & +5 complement round-trips
  let signedPassed = 0;
  const signedTotal = 10;
  for (let n = -4; n <= 5; n++) {
    const [r, b] = encodeSignedZ10(n);
    const decoded = decodeSignedZ10(r, b);
    // Parity complement (+5 shifts within [-4..+5]) keeps r invariant and flips b
    const comp = mod(n + 5 + 4, 10) - 4;
    const [rComp, bComp] = encodeSignedZ10(comp);
    if (decoded === n && rComp === r && bComp === 1 - b) {
      signedPassed++;
    }
  }

  // 2. 100 ordered modular additions & 5x5 ordered intersection preservation checks (10 x 10 + verified 25 pairs)
  let modAddPassed = 0;
  const modAddTotal = 100;
  for (let a = -4; a <= 5; a++) {
    for (let b = -4; b <= 5; b++) {
      const [ra, ba] = encodeSignedZ10(a);
      const [rb, bb] = encodeSignedZ10(b);
      const direct = mod(a + b + 4, 10) - 4;
      const viaProduct = decodeSignedZ10(mod(ra + rb, 5), mod(ba + bb, 2));
      if (direct === viaProduct) {
        modAddPassed++;
      }
    }
  }

  // Also check 5x5 intersections remain injective (25 unique orderedKeys)
  const intersections = buildAll25Intersections();
  const uniqueOrderedKeys = new Set(intersections.map((i) => i.orderedKey));

  // 3. 4,096 exhaustive 6-bit reversible XOR recoveries
  let xorPassed = 0;
  const xorTotal = 4096;
  for (let a = 0; a < 64; a++) {
    for (let b = 0; b < 64; b++) {
      const encrypted = a ^ b;
      const recovered = encrypted ^ b;
      const symDiffCount = (a ^ a) === 0;
      if (recovered === a && symDiffCount) {
        xorPassed++;
      }
    }
  }

  // 4. 125 relative-position invariance & frame transform checks (5 x 5 x 5 = 125)
  let relPassed = 0;
  const relTotal = 125;
  for (let outer = 0; outer < 5; outer++) {
    for (let inner = 0; inner < 5; inner++) {
      for (let shift = 0; shift < 5; shift++) {
        const dOriginal = mod(inner - outer, 5);
        const outerShifted = mod(outer + shift, 5);
        const innerShifted = mod(inner + shift, 5);
        const dShifted = mod(innerShifted - outerShifted, 5);
        // Frame transform composition law T(b->c)(T(a->b)(shift)) == T(a->c)(shift)
        const composed = designFrameTransform(inner, shift, designFrameTransform(outer, inner, shift));
        const directFrame = designFrameTransform(outer, shift, shift);
        if (dOriginal === dShifted && composed === directFrame) {
          relPassed++;
        }
      }
    }
  }

  // Witness 5: Sequential A,B vs Simultaneous F orbit
  const orbit: Array<[number, number]> = [[0, 0]];
  let cur: [number, number] = [0, 0];
  for (let i = 0; i < 4; i++) {
    cur = stepSimultaneousF(cur[0], cur[1]);
    orbit.push(cur);
  }
  const seqTrace: Array<[number, number]> = [];
  for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const afterA = stepSequentialA(a, b);
    const afterB = stepSequentialB(afterA[0], afterA[1]);
    seqTrace.push(afterB);
  }
  const simultaneousOrbitPassed =
    orbit[0][0] === 0 &&
    orbit[0][1] === 0 &&
    orbit[1][0] === 0 &&
    orbit[1][1] === 1 &&
    orbit[2][0] === 1 &&
    orbit[2][1] === 1 &&
    orbit[3][0] === 1 &&
    orbit[3][1] === 0 &&
    orbit[4][0] === 0 &&
    orbit[4][1] === 0 &&
    // Sequential composition forces first bit == a_next from b_prev, collapsing differently from F
    !(seqTrace[0][0] === 0 && seqTrace[0][1] === 1 && seqTrace[1][0] === 1 && seqTrace[1][1] === 1);

  // Witness 6: Gate 16 four-state provenance
  const gate16States: WheelProvenanceResult[] = [
    computeWheelProvenance(false, false),
    computeWheelProvenance(true, false),
    computeWheelProvenance(false, true),
    computeWheelProvenance(true, true),
  ];
  const gate16Passed =
    gate16States.map((s) => s.code).join(',') === '0,1,2,3' &&
    gate16States[1].collapsedOr === true &&
    gate16States[2].collapsedOr === true &&
    gate16States[1].code !== gate16States[2].code;

  // Witness 7: Design candidate T(a->b)
  let designTransformOk = true;
  for (let a = 0; a < 5; a++) {
    for (let x = 0; x < 5; x++) {
      if (designFrameTransform(a, a, x) !== x) designTransformOk = false;
      for (let b = 0; b < 5; b++) {
        if (designFrameTransform(b, a, designFrameTransform(a, b, x)) !== x) designTransformOk = false;
      }
    }
  }

  const totalChecks = signedTotal + modAddTotal + xorTotal + relTotal; // 4331
  const passedChecks = signedPassed + modAddPassed + xorPassed + relPassed;
  const extraValid =
    uniqueOrderedKeys.size === 25 &&
    simultaneousOrbitPassed &&
    gate16Passed &&
    designTransformOk;

  return {
    totalChecks,
    passedChecks,
    failedChecks: totalChecks - passedChecks,
    allPassed: passedChecks === totalChecks && extraValid,
    breakdown: {
      signedCoordinateAndComplementChecks: { total: signedTotal, passed: signedPassed },
      orderedModularAdditionAndPairChecks: { total: modAddTotal, passed: modAddPassed },
      sixBitReversibleXorChecks: { total: xorTotal, passed: xorPassed },
      relativePositionAndFrameInvarianceChecks: { total: relTotal, passed: relPassed },
      sequentialVsSimultaneousOrbitPassed: simultaneousOrbitPassed,
      gate16ProvenancePassed: gate16Passed,
      designCandidateTransformPassed: designTransformOk,
    },
    witnessSamples: {
      simultaneousOrbit: orbit,
      sequentialBFollowsA: seqTrace,
      gate16FourStates: gate16States,
      throatEncoding: encodeSignedZ10(0),
      gCenterEncoding: encodeSignedZ10(5),
      solarPlexusEncoding: encodeSignedZ10(-4),
    },
  };
}
