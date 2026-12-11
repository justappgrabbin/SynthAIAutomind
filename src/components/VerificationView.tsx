import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { AcceptanceProbeResult, RuntimeOverviewSnapshot } from '../types/runtime';

interface VerificationViewProps {
  overview: RuntimeOverviewSnapshot;
  onUpdateOverview: (next: RuntimeOverviewSnapshot) => void;
}

type VerifySection = 'probes' | 'math' | 'residency' | 'audit';

interface ProcMemorySnapshot {
  rssBytes: number;
  heapTotalBytes: number;
  heapUsedBytes: number;
  externalBytes: number;
  procVmRssBytes: number | null;
  procVmHwmBytes: number | null;
  runtimeStoreDiskBytes: number;
  activeResidentBuffersBytes: number;
  symbolicRuntimeBytes: number;
  standaloneSymbolicRssBytes: number | null;
  viteDevMiddlewareActive: boolean;
  effectiveHostBytes: number;
  ceilingBytes: number;
  headroomBytes: number;
  utilizationPct: number;
  within256MbHostCeiling: boolean;
  measuredAt: string;
}

interface TelemetryState {
  baseline: ProcMemorySnapshot;
  peak: ProcMemorySnapshot;
  current: ProcMemorySnapshot;
  afterClose: ProcMemorySnapshot | null;
  afterReopen: ProcMemorySnapshot | null;
  evictionCount: number;
  rejectedAdmissionCount: number;
}

interface ResidentState {
  id: string;
  name: string;
  ontologicalAddress: string;
  status: string;
  sharedData: { notes?: string[]; entryCount?: number };
  savedViews: Record<string, { label: string; scrollOffset: number; filterKey: string }>;
  activeBufferBytes: number;
  openTempHandles: string[];
  checkpointVersion: number;
  lastCheckpointHash: string | null;
  lastInterruptedRecoveryNote: string | null;
}

function fmtMb(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export default function VerificationView({ overview, onUpdateOverview }: VerificationViewProps) {
  const [section, setSection] = useState<VerifySection>('probes');
  const [running, setRunning] = useState(false);
  const [probes, setProbes] = useState<AcceptanceProbeResult[]>([]);
  const [summaryStats, setSummaryStats] = useState<{
    passedCount: number;
    totalCount: number;
    allPassed: boolean;
  } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [mathData, setMathData] = useState<Record<string, unknown> | null>(null);
  const [runningMath, setRunningMath] = useState(false);

  const [telemetry, setTelemetry] = useState<TelemetryState | null>(null);
  const [residents, setResidents] = useState<ResidentState[]>([]);
  const [lifecycleNote, setLifecycleNote] = useState('');
  const [admissionNotice, setAdmissionNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [auditData, setAuditData] = useState<Record<string, unknown> | null>(null);

  const loadResidencyAndMemory = useCallback(async () => {
    try {
      const res = await fetch('/api/runtime/residents');
      if (res.ok) {
        const data = await res.json();
        setResidents(data.residents ?? []);
        setTelemetry(data.telemetry ?? null);
      }
    } catch {
      // Ignore transient error
    }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const res = await fetch('/api/runtime/audit');
      if (res.ok) {
        setAuditData(await res.json());
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    void loadResidencyAndMemory();
    void loadAudit();
  }, [loadResidencyAndMemory, loadAudit]);

  async function handleRunSuite() {
    setRunning(true);
    try {
      const res = await fetch('/api/runtime/verify-acceptance', { method: 'POST' });
      const data = await res.json();
      setProbes(data.probes ?? []);
      setSummaryStats({
        passedCount: data.passedCount ?? 0,
        totalCount: data.totalCount ?? 0,
        allPassed: Boolean(data.allPassed),
      });
      if (data.overview) onUpdateOverview(data.overview);
      await loadResidencyAndMemory();
    } finally {
      setRunning(false);
    }
  }

  async function handleRunMathSuite() {
    setRunningMath(true);
    try {
      const res = await fetch('/api/runtime/math-verify', { method: 'POST' });
      const data = await res.json();
      setMathData(data);
    } finally {
      setRunningMath(false);
    }
  }

  async function handleResidentAction(
    action: 'open' | 'mutate' | 'checkpoint' | 'simulate-interrupted-checkpoint' | 'close' | 'reopen'
  ) {
    setBusyAction(action);
    setAdmissionNotice(null);
    try {
      const res = await fetch('/api/runtime/residents/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          note: lifecycleNote.trim() || undefined,
          viewUpdate:
            action === 'mutate'
              ? { label: 'Primary Research View', scrollOffset: Math.floor(Math.random() * 180), filterKey: 'active' }
              : undefined,
        }),
      });
      const data = await res.json();
      setAdmissionNotice(data.message ?? null);
      if (data.telemetry) setTelemetry(data.telemetry);
      await loadResidencyAndMemory();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleOverBudgetTest() {
    setBusyAction('over-budget');
    try {
      const res = await fetch('/api/runtime/memory/admission-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestedMb: 300 }),
      });
      const data = await res.json();
      setAdmissionNotice(data.check?.reason ?? null);
      if (data.telemetry) setTelemetry(data.telemetry);
    } finally {
      setBusyAction(null);
    }
  }

  const mathReport = mathData?.mathReport as Record<string, unknown> | undefined;
  const breakdown = mathReport?.breakdown as Record<string, unknown> | undefined;
  const donorRepos = (auditData?.donorRepos as Array<Record<string, unknown>> | undefined) ?? [];
  const epistemicLaws = (auditData?.epistemicLaws as Array<Record<string, unknown>> | undefined) ?? [];
  const centerLedger = (auditData?.centerAnchorsLedger as Array<Record<string, unknown>> | undefined) ?? [];
  const primaryResident = residents[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Segmented Console Selector */}
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'probes', label: 'Acceptance Probes (Gates A–G)', icon: ShieldCheck },
            { id: 'math', label: '4,331 Math & Grammar Suite', icon: Cpu },
            { id: 'residency', label: '256 MB Linux & Resident Lifecycle', icon: Activity },
            { id: 'audit', label: 'Donor Audit & Epistemic Laws', icon: Database },
          ] as const).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void handleRunSuite()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
        >
          {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          {running ? 'Running All Gates...' : 'Run Full Verification Suite'}
        </button>
      </section>

      {summaryStats && (
        <section className="bg-slate-900 border border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm font-medium text-slate-100">
            Acceptance Result:{' '}
            <span className="font-mono tabular-nums">
              {summaryStats.passedCount} / {summaryStats.totalCount}
            </span>{' '}
            criteria &amp; gates passed
          </div>
          <div
            className={`text-sm font-medium ${
              summaryStats.allPassed ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {summaryStats.allPassed
              ? 'All runtime criteria & Gates A–G verified (zero LLM)'
              : 'One or more probes failed'}
          </div>
        </section>
      )}

      {/* SECTION 1: PROBES */}
      {section === 'probes' &&
        (probes.length > 0 ? (
          <section className="bg-slate-900 border border-slate-800 rounded-lg divide-y divide-slate-800">
            {probes.map((probe) => {
              const expanded = expandedId === probe.id;
              return (
                <div key={probe.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {probe.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-100">{probe.criterion}</div>
                        <div className="text-xs text-slate-400">{probe.summary}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono tabular-nums text-slate-400">
                        {probe.durationMs}ms
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : probe.id)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded whitespace-nowrap shrink-0"
                      >
                        {expanded ? 'Hide Evidence' : 'Inspect Evidence'}
                      </button>
                    </div>
                  </div>
                  {expanded && (
                    <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto">
                      {JSON.stringify(probe.evidence, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </section>
        ) : (
          <section className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-slate-100">
                Recent Runtime Execution Ledger ({overview.events.length})
              </div>
              <span className="text-xs text-slate-400">
                Click &ldquo;Run Full Verification Suite&rdquo; above to run all 16 live acceptance probes &amp; Gates A–G
              </span>
            </div>
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-md max-h-96 overflow-y-auto text-xs bg-slate-950/60">
              {overview.events.map((evt) => (
                <div key={evt.id} className="p-3 flex items-start justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium text-slate-100">{evt.cyclePhase}</span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-slate-400">{evt.kind}</span>
                      <span className="text-slate-600">·</span>
                      <span className={evt.success ? 'text-emerald-400' : 'text-amber-400'}>
                        {evt.success ? 'Succeeded' : 'Rejected/Recovered'}
                      </span>
                    </div>
                    <div className="text-slate-300">{evt.summary}</div>
                  </div>
                  <div className="font-mono text-slate-500 tabular-nums shrink-0">
                    {new Date(evt.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}

      {/* SECTION 2: 4,331 MATH & GRAMMAR SUITE */}
      {section === 'math' && (
        <section className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Movement Math &amp; Bantu Grammar Witness Suite (4,331 Arithmetic Checks)
              </h3>
              <p className="text-xs text-slate-400">
                Deterministic proof of Z10 ≅ Z5 × Z2 bijection, 5×5 ordered pairs, 6-bit reversible XOR, Design T(a→b), boolean F period-4 orbit, Gate 16 (d+2p), and R∘C ≠ C∘R.
              </p>
            </div>
            <button
              type="button"
              disabled={runningMath}
              onClick={() => void handleRunMathSuite()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {runningMath ? 'Verifying 4,331 Cases...' : 'Run 4,331 Witness Checks'}
            </button>
          </div>

          {mathReport ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-800 rounded-md divide-y lg:divide-y-0 lg:divide-x divide-slate-800 bg-slate-950/60">
                <div className="p-4">
                  <div className="text-xs text-slate-400">Signed CRT &amp; +5 Complement</div>
                  <div className="mt-1 text-xl font-mono tabular-nums font-semibold text-emerald-400">
                    {(breakdown?.signedCoordinateAndComplementChecks as { passed: number; total: number })?.passed} /{' '}
                    {(breakdown?.signedCoordinateAndComplementChecks as { passed: number; total: number })?.total}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-400">Ordered Modular Sums</div>
                  <div className="mt-1 text-xl font-mono tabular-nums font-semibold text-emerald-400">
                    {(breakdown?.orderedModularAdditionAndPairChecks as { passed: number; total: number })?.passed} /{' '}
                    {(breakdown?.orderedModularAdditionAndPairChecks as { passed: number; total: number })?.total}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-400">6-Bit Reversible XOR (Z2^6)</div>
                  <div className="mt-1 text-xl font-mono tabular-nums font-semibold text-emerald-400">
                    {(breakdown?.sixBitReversibleXorChecks as { passed: number; total: number })?.passed} /{' '}
                    {(breakdown?.sixBitReversibleXorChecks as { passed: number; total: number })?.total}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-400">Relative Invariance &amp; T(a→b)</div>
                  <div className="mt-1 text-xl font-mono tabular-nums font-semibold text-emerald-400">
                    {(breakdown?.relativePositionAndFrameInvarianceChecks as { passed: number; total: number })?.passed} /{' '}
                    {(breakdown?.relativePositionAndFrameInvarianceChecks as { passed: number; total: number })?.total}
                  </div>
                </div>
              </div>

              <pre className="p-4 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto max-h-96">
                {JSON.stringify(mathData, null, 2)}
              </pre>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-700 rounded-md">
              Click &ldquo;Run 4,331 Witness Checks&rdquo; to execute the live deterministic mathematical verification suite.
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: 256 MB MEMORY & RESIDENT LIFECYCLE */}
      {section === 'residency' && (
        <div className="space-y-6">
          <section className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Linux Runtime Memory Measurement (256 MiB Acceptance Ceiling)
                </h3>
                <p className="text-xs text-slate-400">
                  Real host RSS, V8 heap, /proc/self/status VmRSS/VmHWM, and runtime-store disk footprint across open, close, and reopen transitions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadResidencyAndMemory()}
                className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md whitespace-nowrap shrink-0"
              >
                Sample Memory Now
              </button>
            </div>

            {telemetry && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-800 rounded-md divide-y lg:divide-y-0 lg:divide-x divide-slate-800 bg-slate-950/60">
                  <div className="p-4">
                    <div className="text-xs text-slate-400">Baseline Symbolic Host</div>
                    <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-slate-100">
                      {fmtMb(telemetry.baseline.effectiveHostBytes)}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-400">Peak Host Observed</div>
                    <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-sky-400">
                      {fmtMb(telemetry.peak.effectiveHostBytes)}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-400">After Close (Reclaim)</div>
                    <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-emerald-400">
                      {fmtMb(telemetry.afterClose?.effectiveHostBytes)}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-400">After Reopen</div>
                    <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-slate-100">
                      {fmtMb(telemetry.afterReopen?.effectiveHostBytes)}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-400">Headroom / 256 MiB</div>
                    <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-emerald-400">
                      {fmtMb(telemetry.current.headroomBytes)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {telemetry.current.utilizationPct}% used · Evictions {telemetry.evictionCount} · Denied {telemetry.rejectedAdmissionCount}
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-md text-xs font-mono text-slate-400 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Dev PID Total RSS (incl. Vite + Tailwind JIT): {fmtMb(telemetry.current.rssBytes)} · V8 Heap Used: {fmtMb(telemetry.current.heapUsedBytes)} · Store Disk: {(telemetry.current.runtimeStoreDiskBytes / 1024).toFixed(1)} KiB
                  </span>
                  <span className={telemetry.current.within256MbHostCeiling ? 'text-emerald-400' : 'text-rose-400'}>
                    {telemetry.current.within256MbHostCeiling ? 'Standalone Host Fits <= 256 MiB' : 'Exceeds 256 MiB'}
                  </span>
                </div>
              </div>
            )}
          </section>

          <section className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Resident Lifecycle &amp; Interrupted-Checkpoint Recovery
              </h3>
              <p className="text-xs text-slate-400">
                Drive the real stateful resident workflow: separate shared data vs. saved views, write atomic checkpoints, simulate partial checkpoint crash, close to reclaim buffers/temp handles, and recover on reopen.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={lifecycleNote}
                onChange={(e) => setLifecycleNote(e.target.value)}
                placeholder="Optional note to append on Mutate..."
                className="flex-1 min-w-52 px-3 py-1.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded-md"
              />
              {([
                { id: 'open', label: '1. Open Resident' },
                { id: 'mutate', label: '2. Mutate Data + View' },
                { id: 'checkpoint', label: '3. Checkpoint' },
                { id: 'simulate-interrupted-checkpoint', label: '4. Crash Partial Write' },
                { id: 'close', label: '5. Close & Reclaim' },
                { id: 'reopen', label: '6. Reopen / Recover' },
              ] as const).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleResidentAction(btn.id)}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md whitespace-nowrap shrink-0"
                >
                  {btn.label}
                </button>
              ))}
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleOverBudgetTest()}
                className="px-3 py-1.5 text-xs font-medium text-amber-300 bg-amber-950/60 hover:bg-amber-900/70 border border-amber-800/70 rounded-md whitespace-nowrap shrink-0"
              >
                Test 300 MiB Admission Rejection
              </button>
            </div>

            {admissionNotice && (
              <div className="p-3 text-xs font-mono bg-slate-950 border border-slate-700 rounded-md text-sky-300">
                {admissionNotice}
              </div>
            )}

            {primaryResident && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="p-4 bg-slate-950 border border-slate-800 rounded-md space-y-2">
                  <div className="font-semibold text-slate-100">
                    {primaryResident.name} · Status:{' '}
                    <span className="font-mono text-sky-400">{primaryResident.status}</span>
                  </div>
                  <div className="font-mono text-slate-400">
                    Checkpoint v{primaryResident.checkpointVersion} · Hash {primaryResident.lastCheckpointHash} · Active Buffer {(primaryResident.activeBufferBytes / 1024).toFixed(0)} KiB · Temp Handles {primaryResident.openTempHandles.length}
                  </div>
                  {primaryResident.lastInterruptedRecoveryNote && (
                    <div className="text-amber-300 font-mono">
                      {primaryResident.lastInterruptedRecoveryNote}
                    </div>
                  )}
                </div>
                <pre className="p-3 font-mono bg-slate-950 text-slate-200 border border-slate-800 rounded-md overflow-x-auto max-h-48">
                  {JSON.stringify({ sharedData: primaryResident.sharedData, savedViews: primaryResident.savedViews }, null, 2)}
                </pre>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 4: DONOR AUDIT & EPISTEMIC LAWS */}
      {section === 'audit' && (
        <div className="space-y-6">
          <section className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">
              Gate A: Public Donor Repository Audit (Quarantined vs. Adopted Patterns)
            </h3>
            <div className="overflow-x-auto border border-slate-800 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-slate-400">
                    <th className="py-2.5 px-3">Repository &amp; Revision</th>
                    <th className="py-2.5 px-3">Disposition</th>
                    <th className="py-2.5 px-3">Adopted Native Patterns</th>
                    <th className="py-2.5 px-3">Excluded / Memory Risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {donorRepos.map((repo, i) => (
                    <tr key={i} className="align-top hover:bg-slate-800/30">
                      <td className="py-3 px-3">
                        <div className="font-mono font-medium text-slate-100">{String(repo.repo)}</div>
                        <div className="font-mono text-slate-400">{String(repo.commitSha)} · {String(repo.license)}</div>
                      </td>
                      <td className="py-3 px-3 font-mono text-sky-400 whitespace-nowrap">
                        {String(repo.disposition)}
                      </td>
                      <td className="py-3 px-3 text-slate-300">
                        {(repo.usableParts as string[]).join(' · ')}
                      </td>
                      <td className="py-3 px-3 text-slate-400">
                        {(repo.rejectedParts as string[]).join(' · ')} ({String(repo.memoryRisk)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-3">
              <h3 className="text-base font-semibold text-slate-100">
                Accepted vs. Candidate vs. Unresolved Laws
              </h3>
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-slate-950/60 text-xs">
                {epistemicLaws.map((law, i) => (
                  <div key={i} className="p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">{String(law.title)}</span>
                      <span
                        className={`font-mono font-medium uppercase ${
                          law.classification === 'accepted'
                            ? 'text-emerald-400'
                            : law.classification === 'candidate'
                              ? 'text-sky-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {String(law.classification)}
                      </span>
                    </div>
                    <div className="text-slate-300">{String(law.basis)}</div>
                    <div className="text-slate-400">{String(law.constraintNote)}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-3">
              <h3 className="text-base font-semibold text-slate-100">
                BodyGraph Center Slot Ledger (-4 .. +5)
              </h3>
              <p className="text-xs text-slate-400">
                Only the 3 owner-anchored centers are mapped; remaining 6 centers are strictly held null / unresolved without fabrication.
              </p>
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-slate-950/60 text-xs">
                {centerLedger.map((c, i) => (
                  <div key={i} className="p-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-100">{String(c.center)}</div>
                      <div className="text-slate-400">{String(c.note)}</div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className={typeof c.slot === 'number' ? 'text-sky-400' : 'text-amber-400'}>
                        {typeof c.slot === 'number' ? `slot ${c.slot >= 0 ? `+${c.slot}` : c.slot}` : 'unresolved'}
                      </div>
                      {Array.isArray(c.crtPair) && (
                        <div className="text-slate-400">CRT ({c.crtPair.join(', ')})</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
