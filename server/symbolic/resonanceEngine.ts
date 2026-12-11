import {
  PLANETARY_BODIES,
  addressForArcSecDMS,
  KING_WEN_HEXAGRAM_NAMES,
} from './generativeAddress.ts';
import { computeWheelProvenance, mod, type WheelProvenanceCode } from './dimensional.ts';

/**
 * Deterministic astronomical + Human Design + Consciousness Field + Time-Gating Engine
 * Ported directly from justappgrabbin/Resonance-Network
 * (pinned SHA db3cb09e597f0383c731d6300c91886af2b10ba3):
 *   - Core/AstroEngine.js
 *   - Core/HumanDesignEngine.js
 *   - Core/ConsciousnessEngine.js
 *   - Core/LabEngine.js
 *
 * Strictly zero LLM. Explicitly separates Identity Auth from Time-Gated Harmonic Access.
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const normalizeDeg = (deg: number) => mod(deg, 360);
const sinD = (d: number) => Math.sin(d * DEG);
const cosD = (d: number) => Math.cos(d * DEG);
const atan2D = (y: number, x: number) => normalizeDeg(Math.atan2(y, x) * RAD);

export const SIGNS_12 = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
] as const;

// Canonical Human Design Mandala 64-Gate sequence starting at ~0° Aquarius / Rave Wheel anchor
export const HD_GATE_SEQUENCE: readonly number[] = [
  41, 19, 13, 49, 30, 55, 37, 63, 22, 36, 25, 17, 21, 51, 42, 3,
  27, 24, 2, 23, 8, 20, 16, 35, 45, 12, 15, 52, 39, 53, 62, 56,
  31, 33, 7, 4, 29, 59, 40, 64, 47, 6, 46, 18, 48, 57, 32, 50,
  28, 44, 1, 43, 14, 34, 9, 5, 26, 11, 10, 58, 38, 54, 61, 60,
];

export const HD_CHANNELS: ReadonlyArray<{ a: number; b: number; centerA: string; centerB: string }> = [
  [64, 47, 'Head', 'Ajna'], [61, 24, 'Head', 'Ajna'], [63, 4, 'Head', 'Ajna'],
  [17, 62, 'Ajna', 'Throat'], [43, 23, 'Ajna', 'Throat'], [11, 56, 'Ajna', 'Throat'],
  [16, 48, 'Throat', 'Spleen'], [20, 57, 'Throat', 'Spleen'], [10, 20, 'G', 'Throat'],
  [34, 20, 'Sacral', 'Throat'], [1, 8, 'G', 'Throat'], [7, 31, 'G', 'Throat'], [13, 33, 'G', 'Throat'],
  [21, 45, 'Ego', 'Throat'], [12, 22, 'Solar Plexus', 'Throat'], [35, 36, 'Solar Plexus', 'Throat'],
  [10, 57, 'G', 'Spleen'], [34, 10, 'Sacral', 'G'], [5, 15, 'Sacral', 'G'], [2, 14, 'G', 'Sacral'], [29, 46, 'Sacral', 'G'],
  [25, 51, 'G', 'Ego'], [34, 57, 'Sacral', 'Spleen'], [27, 50, 'Sacral', 'Spleen'],
  [18, 58, 'Spleen', 'Root'], [28, 38, 'Spleen', 'Root'], [32, 54, 'Spleen', 'Root'], [44, 26, 'Spleen', 'Ego'],
  [50, 27, 'Spleen', 'Sacral'], [59, 6, 'Sacral', 'Solar Plexus'],
  [3, 60, 'Sacral', 'Root'], [42, 53, 'Sacral', 'Root'], [9, 52, 'Sacral', 'Root'],
  [19, 49, 'Root', 'Solar Plexus'], [39, 55, 'Root', 'Solar Plexus'], [41, 30, 'Root', 'Solar Plexus'],
].map(([a, b, centerA, centerB]) => ({ a: Number(a), b: Number(b), centerA: String(centerA), centerB: String(centerB) }));

function solveEccentricAnomaly(M: number, e: number): number {
  const Mr = M * DEG;
  let E = Mr + e * Math.sin(Mr) * (1 + e * Math.cos(Mr));
  for (let i = 0; i < 6; i++) {
    E -= (E - e * Math.sin(E) - Mr) / (1 - e * Math.cos(E));
  }
  return E;
}

function sunPosition(d: number) {
  const w = 282.9404 + 4.70935e-5 * d;
  const e = 0.016709 - 1.151e-9 * d;
  const M = 356.047 + 0.9856002585 * d;
  const E = solveEccentricAnomaly(M, e);
  const xv = Math.cos(E) - e;
  const yv = Math.sqrt(1 - e * e) * Math.sin(E);
  const v = Math.atan2(yv, xv) * RAD;
  const r = Math.sqrt(xv * xv + yv * yv);
  const longitude = normalizeDeg(v + w);
  return { longitude, r, xs: r * cosD(longitude), ys: r * sinD(longitude) };
}

function orbitalXYZ(el: { N: number; i: number; w: number; a: number; e: number; M: number }) {
  const E = solveEccentricAnomaly(el.M, el.e);
  const xv = el.a * (Math.cos(E) - el.e);
  const yv = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const v = Math.atan2(yv, xv) * RAD;
  const r = Math.sqrt(xv * xv + yv * yv);
  const vw = v + el.w;
  return {
    x: r * (cosD(el.N) * cosD(vw) - sinD(el.N) * sinD(vw) * cosD(el.i)),
    y: r * (sinD(el.N) * cosD(vw) + cosD(el.N) * sinD(vw) * cosD(el.i)),
  };
}

function planetLongitude(planet: string, d: number): number {
  const sun = sunPosition(d);
  if (planet === 'Sun') return sun.longitude;
  if (planet === 'Earth') return normalizeDeg(sun.longitude + 180);
  const node = normalizeDeg(125.1228 - 0.0529538083 * d);
  if (planet === 'North Node') return node;
  if (planet === 'South Node') return normalizeDeg(node + 180);
  if (planet === 'Moon') {
    const N = 125.1228 - 0.0529538083 * d;
    const i = 5.1454;
    const w = 318.0634 + 0.1643573223 * d;
    const M = 115.3654 + 13.0649929509 * d;
    const xyz = orbitalXYZ({ N, i, w, a: 60.2666, e: 0.0549, M });
    const Ms = normalizeDeg(356.047 + 0.9856002585 * d);
    const D = normalizeDeg(N + w + M - sun.longitude);
    return normalizeDeg(atan2D(xyz.y, xyz.x) - 1.274 * sinD(M - 2 * D) + 0.658 * sinD(2 * D) - 0.186 * sinD(Ms));
  }
  const elements: Record<string, { N: number; i: number; w: number; a: number; e: number; M: number }> = {
    Mercury: { N: 48.3313 + 3.24587e-5 * d, i: 7.0047, w: 29.1241 + 1.01444e-5 * d, a: 0.387098, e: 0.205635, M: 168.6562 + 4.0923344368 * d },
    Venus: { N: 76.6799 + 2.4659e-5 * d, i: 3.3946, w: 54.891 + 1.38374e-5 * d, a: 0.72333, e: 0.006773, M: 48.0052 + 1.6021302244 * d },
    Mars: { N: 49.5574 + 2.11081e-5 * d, i: 1.8497, w: 286.5016 + 2.92961e-5 * d, a: 1.523688, e: 0.093405, M: 18.6021 + 0.5240207766 * d },
    Jupiter: { N: 100.4542 + 2.76854e-5 * d, i: 1.303, w: 273.8777 + 1.64505e-5 * d, a: 5.20256, e: 0.048498, M: 19.895 + 0.0830853001 * d },
    Saturn: { N: 113.6634 + 2.3898e-5 * d, i: 2.4886, w: 339.3939 + 2.97661e-5 * d, a: 9.55475, e: 0.055546, M: 316.967 + 0.0334442282 * d },
    Uranus: { N: 74.0005 + 1.3978e-5 * d, i: 0.7733, w: 96.6612 + 3.0565e-5 * d, a: 19.18171, e: 0.047318, M: 142.5905 + 0.011725806 * d },
    Neptune: { N: 131.7806 + 3.0173e-5 * d, i: 1.77, w: 272.8461 - 6.027e-6 * d, a: 30.05826, e: 0.008606, M: 260.2471 + 0.005995147 * d },
    Pluto: { N: 110.30347, i: 17.14175, w: 113.76329, a: 39.48168677, e: 0.24880766, M: 14.53 + 0.003975709 * d },
  };
  const xyz = orbitalXYZ(elements[planet] ?? elements.Mars);
  return atan2D(xyz.y + sun.ys, xyz.x + sun.xs);
}

export function longitudeToFullActivation(longitude: number, baseConvention: '5-base' | '6-base' = '6-base') {
  const lon = normalizeDeg(longitude);
  const wheelOffset = normalizeDeg(lon - 302.0); // Gate 41 starts near 2° Aquarius (~302°)
  const arcSeconds = Math.floor(wheelOffset * 3600);
  const dms = addressForArcSecDMS(arcSeconds);
  const gateIndex = Math.floor(wheelOffset / 5.625) % 64;
  const mandalaGate = HD_GATE_SEQUENCE[gateIndex];
  const signIndex = Math.floor(lon / 30) % 12;

  return {
    longitude: Number(lon.toFixed(4)),
    mandalaGate,
    dmsGate: dms.gate,
    hexagramName: KING_WEN_HEXAGRAM_NAMES[mandalaGate - 1],
    line: dms.line,
    color: dms.color,
    tone: dms.tone,
    base: baseConvention === '6-base' ? dms.base6 : dms.base5,
    zodiacIndex: signIndex + 1,
    zodiacSign: SIGNS_12[signIndex],
    house12: dms.house12,
    house8: dms.house8,
  };
}

export interface ChartTransitSnapshot {
  timestamp: string;
  personalityGates: Array<{ body: string; gate: number; line: number; color: number; tone: number; base: number; zodiacSign: string; hexagramName: string }>;
  designGates: Array<{ body: string; gate: number; line: number; color: number; tone: number; base: number; zodiacSign: string; hexagramName: string }>;
  gateProvenance: Record<number, WheelProvenanceCode>;
  activeChannels: Array<{ a: number; b: number; centerA: string; centerB: string }>;
  definedCenters: string[];
  coherenceScore: number;
  waveform64: number[];
}

export function calculateResonanceChartAt(at: Date = new Date(), baseConvention: '5-base' | '6-base' = '6-base'): ChartTransitSnapshot {
  const jdPersonality = at.getTime() / 86400000 + 2440587.5;
  const dPersonality = jdPersonality - 2451543.5;
  // Design chart occurs approximately 88° solar arc prior (~89.2 days)
  const dDesign = dPersonality - 89.2;

  const personalityGates = PLANETARY_BODIES.map((body) => {
    const act = longitudeToFullActivation(planetLongitude(body, dPersonality), baseConvention);
    return {
      body,
      gate: act.mandalaGate,
      line: act.line,
      color: act.color,
      tone: act.tone,
      base: act.base,
      zodiacSign: act.zodiacSign,
      hexagramName: act.hexagramName,
    };
  });

  const designGates = PLANETARY_BODIES.map((body) => {
    const act = longitudeToFullActivation(planetLongitude(body, dDesign), baseConvention);
    return {
      body,
      gate: act.mandalaGate,
      line: act.line,
      color: act.color,
      tone: act.tone,
      base: act.base,
      zodiacSign: act.zodiacSign,
      hexagramName: act.hexagramName,
    };
  });

  const dSet = new Set(designGates.map((g) => g.gate));
  const pSet = new Set(personalityGates.map((g) => g.gate));
  const gateProvenance: Record<number, WheelProvenanceCode> = {};
  const activeGateSet = new Set<number>();

  for (let gate = 1; gate <= 64; gate++) {
    const prov = computeWheelProvenance(dSet.has(gate), pSet.has(gate));
    if (prov.code !== 0) {
      gateProvenance[gate] = prov.code;
      activeGateSet.add(gate);
    }
  }

  const activeChannels = HD_CHANNELS.filter((ch) => activeGateSet.has(ch.a) && activeGateSet.has(ch.b));
  const definedCenterSet = new Set<string>();
  for (const ch of activeChannels) {
    definedCenterSet.add(ch.centerA);
    definedCenterSet.add(ch.centerB);
  }

  // 64-point harmonic waveform from ConsciousnessEngine.js
  const activeGates = Array.from(activeGateSet);
  const waveform64 = Array.from({ length: 64 }, (_, i) => {
    const g = i + 1;
    let val = 0;
    for (const active of activeGates) {
      const dist = Math.min(Math.abs(active - g), 64 - Math.abs(active - g));
      val += Math.cos((dist / 32) * Math.PI) * 0.08;
    }
    return Number(Math.max(-1, Math.min(1, val)).toFixed(4));
  });

  const rms = Math.sqrt(waveform64.reduce((s, v) => s + v * v, 0) / 64);
  return {
    timestamp: at.toISOString(),
    personalityGates,
    designGates,
    gateProvenance,
    activeChannels,
    definedCenters: Array.from(definedCenterSet),
    coherenceScore: Number(Math.max(0, Math.min(1, rms)).toFixed(4)),
    waveform64,
  };
}

export interface ResonanceTimeGateStatus {
  authIdentity: string;
  authSatisfied: boolean;
  timeGateEnforced: boolean;
  currentTransitSunGate: number;
  currentTransitEarthGate: number;
  transitCoherence: number;
  harmonicMatchesCount: number;
  accessGrantedByResonance: boolean;
  gateReason: string;
  targetAppId: string;
  candidateThresholdNote: string;
}

/**
 * Evaluates time-gated application resonance access strictly separate from user login auth.
 */
export function evaluateResonanceTimeGate(params: {
  authIdentity: string;
  userGates: number[];
  targetAppId: string;
  timeGateEnforced: boolean;
  at?: Date;
}): ResonanceTimeGateStatus {
  const transit = calculateResonanceChartAt(params.at ?? new Date());
  const sunP = transit.personalityGates[0];
  const earthP = transit.personalityGates[1];
  const userSet = new Set(params.userGates);
  const transitAllGates = new Set([
    ...transit.personalityGates.map((g) => g.gate),
    ...transit.designGates.map((g) => g.gate),
  ]);

  let matches = 0;
  for (const ug of userSet) {
    if (transitAllGates.has(ug)) matches += 1;
    // Also count harmonic channel completions with current Sun/Earth transit
    if (HD_CHANNELS.some((ch) => (ch.a === ug && ch.b === sunP.gate) || (ch.b === ug && ch.a === sunP.gate))) {
      matches += 1;
    }
  }

  // Always accessible when timeGateEnforced=false, or when >= 1 live harmonic match or coherence >= 0.25
  const accessGrantedByResonance = !params.timeGateEnforced || matches >= 1 || transit.coherenceScore >= 0.25;

  return {
    authIdentity: params.authIdentity,
    authSatisfied: params.authIdentity !== 'guest',
    timeGateEnforced: params.timeGateEnforced,
    currentTransitSunGate: sunP.gate,
    currentTransitEarthGate: earthP.gate,
    transitCoherence: transit.coherenceScore,
    harmonicMatchesCount: matches,
    accessGrantedByResonance,
    gateReason: accessGrantedByResonance
      ? `Resonance window open: ${matches} transit harmonic link(s) with Sun Gate ${sunP.gate} (coherence ${(transit.coherenceScore * 100).toFixed(1)}%).`
      : `Held in waiting phase: zero transit overlaps with Sun Gate ${sunP.gate} while strict time-gating is active.`,
    targetAppId: params.targetAppId,
    candidateThresholdNote: 'Time-gate window threshold (>=1 harmonic channel or >=0.25 coherence) is an explicit candidate law separate from login auth.',
  };
}
