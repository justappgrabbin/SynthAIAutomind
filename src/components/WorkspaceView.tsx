import { useEffect, useState } from 'react';
import { ArrowRight, Play, RefreshCw, RotateCcw, Terminal } from 'lucide-react';
import type { ExecutionPlanRecord, RuntimeOverviewSnapshot } from '../types/runtime';

interface WorkspaceViewProps {
  overview: RuntimeOverviewSnapshot;
  onRefresh: () => Promise<void>;
  onUpdateOverview: (next: RuntimeOverviewSnapshot) => void;
}

const OBJECTIVE_PRESETS = [
  {
    label: 'Telemetry Anomaly Scorer',
    objective: 'Compute telemetry stream statistics and detect latency anomalies',
    simulateFailure: false,
  },
  {
    label: 'Invoice Ledger Engine',
    objective: 'Calculate invoice ledger pricing with tax validation',
    simulateFailure: false,
  },
  {
    label: 'Zero-Divisor Recovery Test',
    objective: 'Evaluate safe conversion ratio with zero denominator guard',
    simulateFailure: true,
  },
  {
    label: 'Underdetermined Goal Test',
    objective: 'make app',
    simulateFailure: false,
  },
];

export default function WorkspaceView({
  overview,
  onUpdateOverview,
}: WorkspaceViewProps) {
  const [objective, setObjective] = useState(OBJECTIVE_PRESETS[0].objective);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [activePlan, setActivePlan] = useState<ExecutionPlanRecord | null>(
    overview.plans[0] ?? null
  );
  const [planOutput, setPlanOutput] = useState<unknown>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Semantic router & mounted service tester
  const [routeTarget, setRouteTarget] = useState(
    overview.mountedServices[0]?.ontologicalAddress ?? ''
  );
  const [routePayload, setRoutePayload] = useState(
    JSON.stringify(
      {
        items: [
          { node: 'alpha', value: 18, latency_ms: 25 },
          { node: 'beta', value: 64, latency_ms: 112 },
        ],
        amount_cents: 4800,
      },
      null,
      2
    )
  );
  const [routing, setRouting] = useState(false);
  const [routeResult, setRouteResult] = useState<Record<string, unknown> | null>(null);

  // Composite microservice assembler
  const [compositeName, setCompositeName] = useState('telemetry-order-mesh');
  const [selectedAddresses, setSelectedAddresses] = useState<string[]>(
    overview.mountedServices.slice(0, 2).map((s) => s.ontologicalAddress)
  );
  const [assembling, setAssembling] = useState(false);
  const [assembleMessage, setAssembleMessage] = useState<string | null>(null);

  async function handleRunPlan(e: React.FormEvent) {
    e.preventDefault();
    setPlanning(true);
    setPlanError(null);
    try {
      const res = await fetch('/api/runtime/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objective,
          simulateInitialFailure: simulateFailure,
          mountAsService: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPlanError(data.error ?? 'Planning failed');
      } else {
        setActivePlan(data.plan);
        setPlanOutput(data.executionOutput ?? null);
        if (data.overview) onUpdateOverview(data.overview);
      }
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setPlanning(false);
    }
  }

  async function handleSemanticRoute() {
    setRouting(true);
    setRouteResult(null);
    try {
      let parsedPayload: unknown = {};
      try {
        parsedPayload = JSON.parse(routePayload);
      } catch {
        setRouteResult({ ok: false, error: 'Invalid JSON payload' });
        setRouting(false);
        return;
      }
      const res = await fetch('/api/runtime/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: routeTarget,
          payload: parsedPayload,
        }),
      });
      const data = await res.json();
      setRouteResult(data);
      if (data.overview) onUpdateOverview(data.overview);
    } catch (err) {
      setRouteResult({ ok: false, error: err instanceof Error ? err.message : 'Route failed' });
    } finally {
      setRouting(false);
    }
  }

  async function handleInvokeDirect(slug: string) {
    setRouting(true);
    try {
      let parsedPayload: unknown = {};
      try {
        parsedPayload = JSON.parse(routePayload);
      } catch {
        parsedPayload = {};
      }
      const res = await fetch(`/api/mounted/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedPayload),
      });
      const data = await res.json();
      setRouteResult(data);
    } finally {
      setRouting(false);
    }
  }

  async function handleAssembleComposite() {
    if (selectedAddresses.length === 0) return;
    setAssembling(true);
    setAssembleMessage(null);
    try {
      const res = await fetch('/api/runtime/assemble', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: compositeName,
          constituentAddresses: selectedAddresses,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAssembleMessage(data.error ?? 'Assembly failed');
      } else {
        setAssembleMessage(`Mounted composite at ${data.service?.endpointPath} (${data.ontologicalAddress})`);
        if (data.overview) onUpdateOverview(data.overview);
      }
    } catch (err) {
      setAssembleMessage(err instanceof Error ? err.message : 'Assembly error');
    } finally {
      setAssembling(false);
    }
  }

  const [rssMb, setRssMb] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/runtime/memory')
      .then((r) => (r.ok ? r.json() : null))
      .then((m: { current?: { effectiveHostBytes?: number } } | null) => {
        if (m?.current?.effectiveHostBytes) {
          setRssMb((m.current.effectiveHostBytes / (1024 * 1024)).toFixed(1));
        }
      })
      .catch(() => {});
  }, []);

  function toggleCompositeAddress(addr: string) {
    setSelectedAddresses((prev) =>
      prev.includes(addr) ? prev.filter((a) => a !== addr) : [...prev, addr]
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#2D2240]">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#9E8BB8] font-medium">Registered Constituents</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-semibold text-[#F3EEF9] font-mono tabular-nums">
            {overview.constituents.length}
          </div>
          <div className="mt-1 text-xs text-[#9E8BB8]">
            Epoch {overview.epoch} · {overview.hyperedges.length} hyperedges
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#9E8BB8] font-medium">Mounted Microservices</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-semibold text-[#F3EEF9] font-mono tabular-nums">
            {overview.mountedServices.length}
          </div>
          <div className="mt-1 text-xs text-[#9E8BB8]">
            Live Linux endpoints · {overview.ingestedProjects.length} ingested
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#9E8BB8] font-medium">Active Symbolic Rules</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-semibold text-[#F3EEF9] font-mono tabular-nums">
            {overview.rules.filter((r) => r.active).length}
          </div>
          <div className="mt-1 text-xs text-[#9E8BB8]">
            Compiled into operational logic
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#9E8BB8] font-medium">Evolution Cycles</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-semibold text-[#F3EEF9] font-mono tabular-nums">
            {overview.evolutionCyclesCompleted}
          </div>
          <div className="mt-1 text-xs text-[#9E8BB8] font-mono tabular-nums">
            Zero LLM · {rssMb ? `${rssMb} / 256 MiB RSS` : 'Deterministic'}
          </div>
        </div>
      </section>

      {/* Main Split: Autonomous Goal Synthesizer + Trajectory */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        <div className="lg:col-span-5 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-5 min-w-0">
          <div>
            <h2 className="text-lg font-semibold text-[#F3EEF9]">
              01. Autonomous Goal Planner
            </h2>
            <p className="mt-1 text-sm text-[#9E8BB8] leading-relaxed">
              Submit a computational objective. The planner resolves Bantu morphological affinities, synthesizes TypeScript modules deterministically, compiles via esbuild, and validates in an isolated subprocess.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {OBJECTIVE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setObjective(preset.objective);
                  setSimulateFailure(preset.simulateFailure);
                }}
                className="px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium bg-[#161221] hover:bg-[#221A33] text-[#E5DAF5] border border-[#2D2240] rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleRunPlan} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#B8A8CF] mb-1.5">
                Construction Objective
              </label>
              <textarea
                rows={3}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD] focus:border-[#9D4EDD] text-[#F3EEF9] placeholder:text-[#7E6C99]"
                placeholder="Describe target capability, inputs, and validation goal..."
              />
            </div>

            <label className="flex items-center gap-2.5 min-h-[44px] sm:min-h-0 text-sm text-[#B8A8CF] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={simulateFailure}
                onChange={(e) => setSimulateFailure(e.target.checked)}
                className="w-4 h-4 rounded border-[#3D2E54] bg-[#09070F] text-[#C77DFF] focus:ring-[#9D4EDD]"
              />
              <span>Inject initial constraint fault to verify autonomous recovery</span>
            </label>

            <button
              type="submit"
              disabled={planning}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 text-sm font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-60 rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {planning ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {planning ? 'Synthesizing & Validating...' : 'Synthesize and Mount'}
            </button>
          </form>

          {planError && (
            <div className="p-3 text-xs text-rose-300 bg-rose-950/60 border border-rose-800/70 rounded-md">
              {planError}
            </div>
          )}

          {overview.unresolvedGoals.length > 0 && (
            <div className="pt-4 border-t border-[#2D2240] space-y-2">
              <div className="text-xs font-semibold text-amber-400">
                Preserved Unresolved Goals ({overview.unresolvedGoals.length})
              </div>
              {overview.unresolvedGoals.map((ug) => (
                <div key={ug.id} className="text-xs text-[#9E8BB8] space-y-1">
                  <div className="font-medium text-[#E5DAF5]">“{ug.objective}”</div>
                  <div>Missing: {ug.missingConstraints.join(' · ')}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-[#F3EEF9]">
                02. Construction Trajectory
              </h2>
              {activePlan ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9E8BB8]">
                  <span className="font-mono">{activePlan.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>Strategy: {activePlan.strategyUsed}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      activePlan.status === 'succeeded' || activePlan.status === 'recovered'
                        ? 'text-emerald-400 font-medium'
                        : activePlan.status === 'unresolved'
                          ? 'text-amber-400 font-medium'
                          : 'text-rose-400 font-medium'
                    }
                  >
                    {activePlan.status === 'recovered'
                      ? 'Recovered after fault'
                      : activePlan.status}
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-xs text-[#9E8BB8]">No execution plan selected yet.</p>
              )}
            </div>

            {overview.plans.length > 1 && (
              <select
                value={activePlan?.id ?? ''}
                onChange={(e) => {
                  const found = overview.plans.find((p) => p.id === e.target.value);
                  if (found) setActivePlan(found);
                }}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md text-[#E5DAF5] font-mono"
              >
                {overview.plans.slice(0, 12).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} ({p.status})
                  </option>
                ))}
              </select>
            )}
          </div>

          {activePlan ? (
            <div className="divide-y divide-[#2D2240] border border-[#2D2240] rounded-xl sm:rounded-md bg-[#09070F]">
              {activePlan.steps.map((step) => (
                <div key={step.stepIndex} className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[#7E6C99] tabular-nums">
                        {String(step.stepIndex).padStart(2, '0')}
                      </span>
                      <span className="font-medium text-[#F3EEF9]">{step.phase}</span>
                      <span aria-hidden="true" className="text-[#5C4C73]">/</span>
                      <span
                        className={
                          step.status === 'completed'
                            ? 'text-emerald-400 font-medium'
                            : step.status === 'repaired'
                              ? 'text-[#C77DFF] font-medium'
                              : step.status === 'failed'
                                ? 'text-rose-400 font-medium'
                                : 'text-[#7E6C99]'
                        }
                      >
                        {step.status}
                      </span>
                    </div>
                    <div className="text-[#9E8BB8] break-words">{step.detail}</div>
                  </div>
                  <div className="font-mono text-[#7E6C99] tabular-nums shrink-0">
                    {step.durationMs}ms
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {Boolean(planOutput) && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#B8A8CF]">Subprocess Execution Output</div>
              <pre className="p-3.5 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md overflow-x-auto">
                {JSON.stringify(planOutput, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* Live Mounted Microservices & Semantic Routing */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        <div className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#F3EEF9]">
                03. Mounted Microservices
              </h2>
              <p className="mt-0.5 text-xs text-[#9E8BB8]">
                Compiled services actively mounted on the Linux Express runtime
              </p>
            </div>
          </div>

          {overview.mountedServices.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#9E8BB8] border border-dashed border-[#2D2240] rounded-xl sm:rounded-md">
              No services mounted yet. Run an objective or evolution cycle above.
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="sm:hidden divide-y divide-[#2D2240] border border-[#2D2240] rounded-xl bg-[#09070F]">
                {overview.mountedServices.map((svc) => (
                  <div key={svc.slug} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-[#F3EEF9] truncate">{svc.name}</div>
                        <div className="font-mono text-[#9E8BB8] truncate">{svc.endpointPath}</div>
                      </div>
                      <span className="font-mono tabular-nums text-[#B8A8CF] shrink-0">{svc.invocationCount} calls</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#9E8BB8] break-all">{svc.ontologicalAddress}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRouteTarget(svc.ontologicalAddress)}
                        className="px-3 py-2 min-h-[44px] text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl"
                      >
                        Select
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleInvokeDirect(svc.slug)}
                        className="px-3 py-2 min-h-[44px] text-xs font-medium text-[#E0AAFF] bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 border border-[#9D4EDD]/50 rounded-xl"
                      >
                        Invoke
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto border border-[#2D2240] rounded-md">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#09070F] border-b border-[#2D2240] text-xs font-medium text-[#9E8BB8]">
                      <th className="py-2.5 px-3">Service</th>
                      <th className="py-2.5 px-3">Ontological Address</th>
                      <th className="py-2.5 px-3 text-right">Calls</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D2240] text-xs">
                    {overview.mountedServices.map((svc) => (
                      <tr key={svc.slug} className="hover:bg-[#161221]">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#F3EEF9]">{svc.name}</div>
                          <div className="font-mono text-[#9E8BB8]">{svc.endpointPath}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#B8A8CF] break-all max-w-xs">
                          {svc.ontologicalAddress}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#B8A8CF]">
                          {svc.invocationCount}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setRouteTarget(svc.ontologicalAddress)}
                              className="px-2.5 py-1 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded whitespace-nowrap shrink-0"
                            >
                              Select
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleInvokeDirect(svc.slug)}
                              className="px-2.5 py-1 text-xs font-medium text-[#E0AAFF] bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 border border-[#9D4EDD]/50 rounded whitespace-nowrap shrink-0"
                            >
                              Invoke
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Composite Assembler */}
          <div className="pt-4 border-t border-[#2D2240] space-y-3">
            <div className="text-sm font-semibold text-[#F3EEF9]">
              Assemble Composite Microservice
            </div>
            <div className="flex flex-wrap gap-2">
              {overview.mountedServices.map((svc) => {
                const active = selectedAddresses.includes(svc.ontologicalAddress);
                return (
                  <button
                    key={svc.slug}
                    type="button"
                    onClick={() => toggleCompositeAddress(svc.ontologicalAddress)}
                    className={`px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-xl sm:rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#7B2CBF] text-[#F3EEF9] border-[#9D4EDD]'
                        : 'bg-[#09070F] text-[#B8A8CF] border-[#2D2240] hover:bg-[#161221]'
                    }`}
                  >
                    {svc.name}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
              <input
                type="text"
                value={compositeName}
                onChange={(e) => setCompositeName(e.target.value)}
                className="flex-1 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-base sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
                placeholder="composite-service-slug"
              />
              <button
                type="button"
                disabled={assembling || selectedAddresses.length === 0}
                onClick={() => void handleAssembleComposite()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                {assembling ? 'Assembling...' : 'Assemble Pipeline'}
              </button>
            </div>
            {assembleMessage && (
              <div className="text-xs font-mono text-emerald-400 break-all">{assembleMessage}</div>
            )}
          </div>
        </div>

        {/* Semantic Router */}
        <div className="lg:col-span-5 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
          <div>
            <h2 className="text-lg font-semibold text-[#F3EEF9]">
              04. Semantic Router
            </h2>
            <p className="mt-0.5 text-xs text-[#9E8BB8]">
              Route payloads by canonical sst:// coordinate or morphological capability query
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[#B8A8CF] mb-1">
                Target Address or Query
              </label>
              <input
                type="text"
                value={routeTarget}
                onChange={(e) => setRouteTarget(e.target.value)}
                className="w-full px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-base sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
                placeholder="sst://pa-mount/ba:telemetry-order.an-is-ik/e01@..."
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B8A8CF] mb-1">
                JSON Payload
              </label>
              <textarea
                rows={5}
                value={routePayload}
                onChange={(e) => setRoutePayload(e.target.value)}
                className="w-full px-3 py-2 text-sm sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
              />
            </div>

            <button
              type="button"
              disabled={routing || !routeTarget.trim()}
              onClick={() => void handleSemanticRoute()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
            >
              {routing ? <RotateCcw className="w-3.5 h-3.5 animate-spin" /> : <Terminal className="w-3.5 h-3.5" />}
              {routing ? 'Routing...' : 'Execute Semantic Route'}
            </button>
          </div>

          {routeResult && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#B8A8CF]">Live Routing Trace & Output</div>
              <pre className="p-3 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md overflow-x-auto max-h-64">
                {JSON.stringify(routeResult, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
