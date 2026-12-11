import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { ConstituentNode, RuntimeOverviewSnapshot, SemanticSpaceLocus } from '../types/runtime';

interface HypergraphViewProps {
  overview: RuntimeOverviewSnapshot;
}

const LOCUS_ORDER: SemanticSpaceLocus[] = ['pa-mount', 'ku-flow', 'mu-scope', 'bu-law', 'ki-bench'];

const LOCUS_LABEL: Record<SemanticSpaceLocus, string> = {
  'pa-mount': 'pa-mount · Surface Endpoints',
  'ku-flow': 'ku-flow · Routing & Pipelines',
  'mu-scope': 'mu-scope · Isolated Logic',
  'bu-law': 'bu-law · Symbolic Rules',
  'ki-bench': 'ki-bench · Executable Tools',
};

const DIMENSION_NAMES = ['Movement', 'Evolution', 'Being', 'Design', 'Space'] as const;
const CREISSELS_SLOTS = [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5] as const;

export default function HypergraphView({ overview }: HypergraphViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [locusFilter, setLocusFilter] = useState<'all' | SemanticSpaceLocus>('all');
  const [selectedAddress, setSelectedAddress] = useState<string>(
    overview.constituents[0]?.ontologicalAddress ?? ''
  );
  const [resolveInput, setResolveInput] = useState('');
  const [resolvedInspection, setResolvedInspection] = useState<Record<string, unknown> | null>(null);

  // Interactive Dimensional / Creissels / GAS Explorer state
  const [outerDim, setOuterDim] = useState(0);
  const [innerDim, setInnerDim] = useState(3);
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [verbInput, setVerbInput] = useState('ha-ku-ta-i-reeb-es-an-a');
  const [designActive, setDesignActive] = useState(true);
  const [personalityActive, setPersonalityActive] = useState(false);
  const [creisselsResult, setCreisselsResult] = useState<Record<string, unknown> | null>(null);

  const [gasSeedA, setGasSeedA] = useState('creator-self');
  const [gasSeedB, setGasSeedB] = useState('creator-partner');
  const [gasResult, setGasResult] = useState<Record<string, unknown> | null>(null);

  const filteredNodes = useMemo(() => {
    return overview.constituents.filter((n) => {
      if (locusFilter !== 'all' && n.locus !== locusFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        n.name.toLowerCase().includes(q) ||
        n.ontologicalAddress.toLowerCase().includes(q) ||
        n.morphology.surfaceForm.toLowerCase().includes(q)
      );
    });
  }, [overview.constituents, locusFilter, searchQuery]);

  const selectedNode: ConstituentNode | null = useMemo(() => {
    return (
      overview.constituents.find((n) => n.ontologicalAddress === selectedAddress) ??
      filteredNodes[0] ??
      null
    );
  }, [overview.constituents, selectedAddress, filteredNodes]);

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return overview.hyperedges.filter((e) =>
      e.participantAddresses.includes(selectedNode.ontologicalAddress)
    );
  }, [overview.hyperedges, selectedNode]);

  // Deterministic coordinate layout for SVG hypergraph mesh grouped by Semantic SpaceTime Locus
  const graphLayout = useMemo(() => {
    const width = 760;
    const height = 420;
    const coords = new Map<string, { x: number; y: number; node: ConstituentNode }>();
    const visible = filteredNodes.slice(0, 28);

    const byLocus = new Map<SemanticSpaceLocus, ConstituentNode[]>();
    for (const loc of LOCUS_ORDER) byLocus.set(loc, []);
    for (const node of visible) {
      byLocus.get(node.locus)?.push(node);
    }

    LOCUS_ORDER.forEach((loc, colIdx) => {
      const colNodes = byLocus.get(loc) ?? [];
      const x = 80 + colIdx * 150;
      colNodes.forEach((node, rowIdx) => {
        const spacing = Math.min(72, (height - 80) / Math.max(1, colNodes.length));
        const startY = (height - (colNodes.length - 1) * spacing) / 2;
        coords.set(node.ontologicalAddress, {
          x,
          y: startY + rowIdx * spacing,
          node,
        });
      });
    });

    return { width, height, coords };
  }, [filteredNodes]);

  async function handleResolveAddress() {
    if (!resolveInput.trim()) return;
    const res = await fetch(
      `/api/runtime/resolve?address=${encodeURIComponent(resolveInput.trim())}`
    );
    const data = await res.json();
    setResolvedInspection(data);
    if (data.resolved?.ontologicalAddress) {
      setSelectedAddress(data.resolved.ontologicalAddress);
    }
  }

  async function runCreisselsInspect(overrides?: {
    outer?: number;
    inner?: number;
    slot?: number;
    dAct?: boolean;
    pAct?: boolean;
  }) {
    const res = await fetch('/api/runtime/creissels/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surfaceForm: verbInput,
        slot: overrides?.slot ?? selectedSlot,
        outerDim: overrides?.outer ?? outerDim,
        innerDim: overrides?.inner ?? innerDim,
        frameA: overrides?.outer ?? outerDim,
        frameB: overrides?.inner ?? innerDim,
        x: 2,
        designActive: overrides?.dAct ?? designActive,
        personalityActive: overrides?.pAct ?? personalityActive,
      }),
    });
    if (res.ok) {
      setCreisselsResult(await res.json());
    }
  }

  async function runGasResolve() {
    const res = await fetch('/api/runtime/gas/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: selectedNode?.name ?? 'dimensional-host-unit',
        content: selectedNode?.ontologicalAddress ?? 'native-dimensional-host',
        creatorA: gasSeedA,
        creatorB: gasSeedB,
      }),
    });
    if (res.ok) {
      setGasResult(await res.json());
    }
  }

  useEffect(() => {
    void runCreisselsInspect();
    void runGasResolve();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      {/* Filter & Address Resolution Bar */}
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLocusFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              locusFilter === 'all'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
            }`}
          >
            All Loci ({overview.constituents.length})
          </button>
          {LOCUS_ORDER.map((loc) => (
            <button
              key={loc}
              type="button"
              onClick={() => setLocusFilter(loc)}
              className={`px-3 py-1.5 text-xs font-medium font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                locusFilter === loc
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
              }`}
            >
              {loc}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter morphology or root..."
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* SVG Hypergraph Mesh */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                Semantic SpaceTime Hypergraph
              </h2>
              <p className="text-xs text-slate-400">
                Columns map Bantu locative domains · N-ary hyperedges link relational meshes
              </p>
            </div>
            <div className="text-xs font-mono text-slate-400 tabular-nums">
              {overview.hyperedges.length} edges
            </div>
          </div>

          <div className="border border-slate-800 rounded-md bg-slate-950 overflow-x-auto">
            <svg
              viewBox={`0 0 ${graphLayout.width} ${graphLayout.height}`}
              className="w-full h-auto min-w-[640px]"
            >
              {/* Locus column labels */}
              {LOCUS_ORDER.map((loc, idx) => (
                <text
                  key={loc}
                  x={80 + idx * 150}
                  y={24}
                  textAnchor="middle"
                  className="fill-slate-400 text-[11px] font-mono"
                >
                  {loc}
                </text>
              ))}

              {/* Hyperedges rendered as relational hubs connecting all participants */}
              {overview.hyperedges.map((edge) => {
                const points = edge.participantAddresses
                  .map((addr) => graphLayout.coords.get(addr))
                  .filter((p): p is NonNullable<typeof p> => Boolean(p));
                if (points.length < 2) return null;
                const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
                const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
                const isRelatedToSelected =
                  selectedNode && edge.participantAddresses.includes(selectedNode.ontologicalAddress);

                return (
                  <g key={edge.id}>
                    {points.map((pt, i) => (
                      <line
                        key={`${edge.id}-${i}`}
                        x1={cx}
                        y1={cy}
                        x2={pt.x}
                        y2={pt.y}
                        stroke={isRelatedToSelected ? '#38BDF8' : '#334155'}
                        strokeWidth={isRelatedToSelected ? 1.8 : 1}
                        strokeDasharray={edge.kind === 'event-subscription' ? '4 3' : undefined}
                      />
                    ))}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill={isRelatedToSelected ? '#38BDF8' : '#64748B'}
                    />
                  </g>
                );
              })}

              {/* Constituent Nodes */}
              {Array.from(graphLayout.coords.values()).map(({ x, y, node }) => {
                const isSelected = selectedNode?.ontologicalAddress === node.ontologicalAddress;
                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedAddress(node.ontologicalAddress)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x - 54}
                      y={y - 16}
                      width={108}
                      height={32}
                      rx={6}
                      fill={isSelected ? '#2563EB' : '#0F172A'}
                      stroke={isSelected ? '#60A5FA' : node.mounted ? '#34D399' : '#334155'}
                      strokeWidth={isSelected ? 2 : 1}
                    />
                    <text
                      x={x}
                      y={y - 2}
                      textAnchor="middle"
                      className={`text-[10px] font-medium ${
                        isSelected ? 'fill-white' : 'fill-slate-100'
                      }`}
                    >
                      {node.name.slice(0, 15)}
                    </text>
                    <text
                      x={x}
                      y={y + 10}
                      textAnchor="middle"
                      className={`text-[9px] font-mono ${
                        isSelected ? 'fill-sky-100' : 'fill-slate-400'
                      }`}
                    >
                      {node.morphology.classPrefix}:{node.morphology.extensions.join('-')}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Direct Address Resolver */}
          <div className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="text-xs font-medium text-slate-300">
              Resolve Canonical Ontological Address
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={resolveInput}
                onChange={(e) => setResolveInput(e.target.value)}
                placeholder="sst://pa-mount/ki:... or semantic root"
                className="flex-1 px-3 py-1.5 text-xs font-mono bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => void handleResolveAddress()}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md whitespace-nowrap shrink-0"
              >
                Resolve
              </button>
            </div>
            {resolvedInspection && (
              <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto max-h-40">
                {JSON.stringify(resolvedInspection, null, 2)}
              </pre>
            )}
          </div>
        </div>

        {/* Constituent Identity vs Relational Capabilities Inspector */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
          {selectedNode ? (
            <>
              <div>
                <div className="text-xs text-slate-400">
                  {LOCUS_LABEL[selectedNode.locus]} · v{selectedNode.version}
                </div>
                <h3 className="mt-1 text-lg font-semibold text-slate-100">
                  {selectedNode.name}
                </h3>
                <div className="mt-1 font-mono text-xs text-sky-400 break-all">
                  {selectedNode.ontologicalAddress}
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-2 text-xs">
                <div className="font-semibold text-slate-100">
                  Intrinsic Identity & Bantu Morphology
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 text-slate-400">
                  <span>Noun Class</span>
                  <span className="font-mono text-slate-100">{selectedNode.morphology.nounClass}</span>
                  <span>Morphological Form</span>
                  <span className="font-mono text-slate-100">{selectedNode.morphology.surfaceForm}</span>
                  <span>Intrinsic Kind</span>
                  <span className="font-mono text-slate-100">{selectedNode.identity.intrinsicKind}</span>
                  <span>Type Morphism</span>
                  <span className="font-mono text-slate-100">
                    {selectedNode.identity.baseTypeSignature.input} → {selectedNode.identity.baseTypeSignature.output}
                  </span>
                  <span>Valency</span>
                  <span className="font-mono tabular-nums text-slate-100">{selectedNode.morphology.valency}</span>
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-2 text-xs">
                <div className="font-semibold text-slate-100">
                  Relational Capabilities Acquired via Hyperedges ({selectedNode.relationalCapabilities.length})
                </div>
                {selectedNode.relationalCapabilities.length === 0 ? (
                  <div className="text-slate-400">No relational capabilities bound yet.</div>
                ) : (
                  <ul className="space-y-1.5">
                    {selectedNode.relationalCapabilities.map((cap, idx) => (
                      <li key={idx} className="text-slate-300 font-mono">
                        {cap.capability} · ext:-{cap.extension}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-2 text-xs">
                <div className="font-semibold text-slate-100">
                  Participating Hyperedges ({connectedEdges.length})
                </div>
                {connectedEdges.length === 0 ? (
                  <div className="text-slate-400">Isolated constituent.</div>
                ) : (
                  <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-slate-950/60">
                    {connectedEdges.map((edge) => (
                      <div key={edge.id} className="p-2.5 space-y-1">
                        <div className="flex justify-between font-mono text-slate-200">
                          <span>{edge.kind}</span>
                          <span>-{edge.extension}</span>
                        </div>
                        <div className="font-mono text-slate-400 break-all">
                          {edge.ontologicalAddress}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-sm text-slate-400">Select a node from the hypergraph to inspect.</div>
          )}
        </div>
      </section>

      {/* Native 5x5 Dimension Containment, Creissels 10-Slot (-4..+5) & 13-Part GAS Spine */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              5×5 Ordered Containment &amp; Creissels 10-Slot (-4..+5)
            </h3>
            <p className="text-xs text-slate-400">
              Retains both (outer, inner) coordinates, CRT isomorphism Z10 ≅ Z5 × Z2, Gate 16 provenance (d + 2p), and ambiguous multi-candidate verb parsing.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Outer Dimension</label>
              <select
                value={outerDim}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setOuterDim(val);
                  void runCreisselsInspect({ outer: val });
                }}
                className="w-full px-2.5 py-1.5 bg-slate-950 text-slate-100 border border-slate-700 rounded-md"
              >
                {DIMENSION_NAMES.map((d, i) => (
                  <option key={d} value={i}>{i}: {d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Inner Dimension</label>
              <select
                value={innerDim}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setInnerDim(val);
                  void runCreisselsInspect({ inner: val });
                }}
                className="w-full px-2.5 py-1.5 bg-slate-950 text-slate-100 border border-slate-700 rounded-md"
              >
                {DIMENSION_NAMES.map((d, i) => (
                  <option key={d} value={i}>{i}: {d}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">Creissels Slot (-4 .. +5) · Solar Plexus (-4), Throat (0), G Center (+5)</div>
            <div className="flex flex-wrap gap-1.5">
              {CREISSELS_SLOTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSelectedSlot(s);
                    void runCreisselsInspect({ slot: s });
                  }}
                  className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                    selectedSlot === s
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {s >= 0 ? `+${s}` : s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={designActive}
                onChange={(e) => {
                  setDesignActive(e.target.checked);
                  void runCreisselsInspect({ dAct: e.target.checked });
                }}
              />
              <span>Design Wheel (d)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={personalityActive}
                onChange={(e) => {
                  setPersonalityActive(e.target.checked);
                  void runCreisselsInspect({ pAct: e.target.checked });
                }}
              />
              <span>Personality Wheel (p)</span>
            </label>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={verbInput}
              onChange={(e) => setVerbInput(e.target.value)}
              placeholder="Bantu verb form (e.g. ha-ku-ta-i-reeb-es-an-a)"
              className="flex-1 px-3 py-1.5 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md"
            />
            <button
              type="button"
              onClick={() => void runCreisselsInspect()}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md whitespace-nowrap shrink-0"
            >
              Parse Ambiguous Form
            </button>
          </div>

          {creisselsResult && (
            <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto max-h-64">
              {JSON.stringify(creisselsResult, null, 2)}
            </pre>
          )}
        </div>

        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              13-Part Canonical GAS Address &amp; 26-Position Chart Mesh
            </h3>
            <p className="text-xs text-slate-400">
              Preserves the full 13-part spine (Planetary → Dimension → Gate → Line → Color → Tone → Base → Degree 5-of-29 → Minute → Second → Arc/Axis → Zodiac → House) separate from SHA-256 content provenance.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={gasSeedA}
              onChange={(e) => setGasSeedA(e.target.value)}
              placeholder="Creator A ID"
              className="px-3 py-1.5 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md"
            />
            <input
              type="text"
              value={gasSeedB}
              onChange={(e) => setGasSeedB(e.target.value)}
              placeholder="Creator B ID"
              className="px-3 py-1.5 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md"
            />
            <button
              type="button"
              onClick={() => void runGasResolve()}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md whitespace-nowrap shrink-0"
            >
              Resolve Spine &amp; 26-Mesh
            </button>
          </div>

          {gasResult && (
            <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto max-h-72">
              {JSON.stringify(
                {
                  gasAddress: gasResult.gasAddress,
                  chartComparison: gasResult.chartComparison,
                  meshAGateSummary: {
                    designOnly: (gasResult.meshA as { designOnlyGates?: number[] })?.designOnlyGates,
                    personalityOnly: (gasResult.meshA as { personalityOnlyGates?: number[] })?.personalityOnlyGates,
                    bothWheels: (gasResult.meshA as { bothWheelGates?: number[] })?.bothWheelGates,
                  },
                },
                null,
                2
              )}
            </pre>
          )}
        </div>
      </section>
    </div>
  );
}
