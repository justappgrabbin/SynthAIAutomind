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
    <div className="space-y-8">
      {/* KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-slate-900 border border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        <div className="p-5">
          <div className="text-xs text-slate-400 font-medium">Registered Constituents</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {overview.constituents.length}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Epoch {overview.epoch} · {overview.hyperedges.length} hyperedges
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-400 font-medium">Mounted Microservices</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {overview.mountedServices.length}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Live Linux endpoints · {overview.ingestedProjects.length} ingested
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-400 font-medium">Active Symbolic Rules</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {overview.rules.filter((r) => r.active).length}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Compiled into operational logic
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-400 font-medium">Evolution Cycles</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {overview.evolutionCyclesCompleted}
          </div>
          <div className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            Zero LLM · {rssMb ? `${rssMb} / 256 MiB RSS` : 'Deterministic'}
          </div>
        </div>
      </section>

      {/* Main Split: Autonomous Goal Synthesizer + Trajectory */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              01. Autonomous Goal Planner
            </h2>
            <p className="mt-1 text-sm text-slate-400 leading-relaxed">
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
                className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleRunPlan} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Construction Objective
              </label>
              <textarea
                rows={3}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-950 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-100 placeholder:text-slate-500"
                placeholder="Describe target capability, inputs, and validation goal..."
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={simulateFailure}
                onChange={(e) => setSimulateFailure(e.target.checked)}
                className="w-4 h-4 rounded border-slate-600 bg-slate-950 text-blue-500 focus:ring-blue-500"
              />
              <span>Inject initial constraint fault to verify autonomous recovery</span>
            </label>

            <button
              type="submit"
              disabled={planning}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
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
            <div className="pt-4 border-t border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-amber-400">
                Preserved Unresolved Goals ({overview.unresolvedGoals.length})
              </div>
              {overview.unresolvedGoals.map((ug) => (
                <div key={ug.id} className="text-xs text-slate-400 space-y-1">
                  <div className="font-medium text-slate-200">“{ug.objective}”</div>
                  <div>Missing: {ug.missingConstraints.join(' · ')}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                02. Construction Trajectory
              </h2>
              {activePlan ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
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
                <p className="mt-1 text-xs text-slate-400">No execution plan selected yet.</p>
              )}
            </div>

            {overview.plans.length > 1 && (
              <select
                value={activePlan?.id ?? ''}
                onChange={(e) => {
                  const found = overview.plans.find((p) => p.id === e.target.value);
                  if (found) setActivePlan(found);
                }}
                className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-700 rounded-md text-slate-200 font-mono"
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
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-slate-950/60">
              {activePlan.steps.map((step) => (
                <div key={step.stepIndex} className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-500 tabular-nums">
                        {String(step.stepIndex).padStart(2, '0')}
                      </span>
                      <span className="font-medium text-slate-100">{step.phase}</span>
                      <span aria-hidden="true" className="text-slate-600">/</span>
                      <span
                        className={
                          step.status === 'completed'
                            ? 'text-emerald-400 font-medium'
                            : step.status === 'repaired'
                              ? 'text-sky-400 font-medium'
                              : step.status === 'failed'
                                ? 'text-rose-400 font-medium'
                                : 'text-slate-500'
                        }
                      >
                        {step.status}
                      </span>
                    </div>
                    <div className="text-slate-400 break-words">{step.detail}</div>
                  </div>
                  <div className="font-mono text-slate-500 tabular-nums shrink-0">
                    {step.durationMs}ms
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {Boolean(planOutput) && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-300">Subprocess Execution Output</div>
              <pre className="p-3.5 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto">
                {JSON.stringify(planOutput, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* Live Mounted Microservices & Semantic Routing */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                03. Mounted Microservices
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Compiled services actively mounted on the Linux Express runtime
              </p>
            </div>
          </div>

          {overview.mountedServices.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400 border border-dashed border-slate-700 rounded-md">
              No services mounted yet. Run an objective or evolution cycle above.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-800 rounded-md">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-xs font-medium text-slate-400">
                    <th className="py-2.5 px-3">Service</th>
                    <th className="py-2.5 px-3">Ontological Address</th>
                    <th className="py-2.5 px-3 text-right">Calls</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-xs">
                  {overview.mountedServices.map((svc) => (
                    <tr key={svc.slug} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-100">{svc.name}</div>
                        <div className="font-mono text-slate-400">{svc.endpointPath}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-300 break-all max-w-xs">
                        {svc.ontologicalAddress}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                        {svc.invocationCount}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setRouteTarget(svc.ontologicalAddress)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded whitespace-nowrap shrink-0"
                          >
                            Select
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleInvokeDirect(svc.slug)}
                            className="px-2.5 py-1 text-xs font-medium text-sky-300 bg-sky-950/60 hover:bg-sky-900/70 border border-sky-800/70 rounded whitespace-nowrap shrink-0"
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
          )}

          {/* Composite Assembler */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div className="text-sm font-semibold text-slate-100">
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
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    {svc.name}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={compositeName}
                onChange={(e) => setCompositeName(e.target.value)}
                className="flex-1 min-w-48 px-3 py-2 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="composite-service-slug"
              />
              <button
                type="button"
                disabled={assembling || selectedAddresses.length === 0}
                onClick={() => void handleAssembleComposite()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                {assembling ? 'Assembling...' : 'Assemble Pipeline'}
              </button>
            </div>
            {assembleMessage && (
              <div className="text-xs font-mono text-emerald-400">{assembleMessage}</div>
            )}
          </div>
        </div>

        {/* Semantic Router */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              04. Semantic Router
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Route payloads by canonical sst:// coordinate or morphological capability query
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Target Address or Query
              </label>
              <input
                type="text"
                value={routeTarget}
                onChange={(e) => setRouteTarget(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="sst://pa-mount/ba:telemetry-order.an-is-ik/e01@..."
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                JSON Payload
              </label>
              <textarea
                rows={5}
                value={routePayload}
                onChange={(e) => setRoutePayload(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="button"
              disabled={routing || !routeTarget.trim()}
              onClick={() => void handleSemanticRoute()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              {routing ? <RotateCcw className="w-3.5 h-3.5 animate-spin" /> : <Terminal className="w-3.5 h-3.5" />}
              {routing ? 'Routing...' : 'Execute Semantic Route'}
            </button>
          </div>

          {routeResult && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-300">Live Routing Trace & Output</div>
              <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto max-h-64">
                {JSON.stringify(routeResult, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
