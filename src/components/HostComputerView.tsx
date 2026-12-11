import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  FlaskConical,
  Gamepad2,
  Layers,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react';
import type { ActiveTab } from '../App';
import type {
  ChartTransitSnapshot,
  HostSettings,
  MemoryTelemetrySnapshots,
  PhaseSpaceNode,
  ResidentRecord,
  ResonanceTimeGateStatus,
  RuntimeOverviewSnapshot,
} from '../types/runtime';

interface HostComputerViewProps {
  overview: RuntimeOverviewSnapshot | null;
  settings: HostSettings;
  authIdentity: string;
  onOpenSettings: () => void;
  onUpdateSettings: (patch: Partial<Omit<HostSettings, 'updatedAt'>>) => Promise<void>;
  onNavigateTab: (tab: ActiveTab) => void;
  onRunEvolution: () => void;
  evolving: boolean;
}

function fmtMb(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export default function HostComputerView({
  overview,
  settings,
  authIdentity,
  onOpenSettings,
  onUpdateSettings,
  onNavigateTab,
  onRunEvolution,
  evolving,
}: HostComputerViewProps) {
  const [residents, setResidents] = useState<ResidentRecord[]>([]);
  const [telemetry, setTelemetry] = useState<MemoryTelemetrySnapshots | null>(null);
  const [phaseSpaces, setPhaseSpaces] = useState<PhaseSpaceNode[]>([]);
  const [activeSpaceId, setActiveSpaceId] = useState<string>('sst-root');
  const [chart, setChart] = useState<ChartTransitSnapshot | null>(null);
  const [timeGate, setTimeGate] = useState<ResonanceTimeGateStatus | null>(null);
  const [gasSample, setGasSample] = useState<Record<string, unknown> | null>(null);
  const [gasInputName, setGasInputName] = useState('mwendo-container-probe');
  const [gasInputContent, setGasInputContent] = useState('Space(Design(Being(Evolution(Movement(x)))))');
  const [busyResidentId, setBusyResidentId] = useState<string | null>(null);
  const [hostMessage, setHostMessage] = useState<string | null>(null);

  const loadHostTelemetry = useCallback(async () => {
    try {
      const [resRes, psRes, chartRes, gateRes] = await Promise.all([
        fetch('/api/runtime/residents'),
        fetch('/api/runtime/phase-spaces'),
        fetch('/api/resonance/chart'),
        fetch('/api/resonance/time-gate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            authIdentity,
            userGates: [41, 30, 16, 48, 1],
            targetAppId: 'res-resonance-network',
            timeGateEnforced: settings.timeGateEnforced,
          }),
        }),
      ]);
      if (resRes.ok) {
        const d = await resRes.json();
        setResidents(d.residents ?? []);
        setTelemetry(d.telemetry ?? null);
      }
      if (psRes.ok) {
        const d = await psRes.json();
        setPhaseSpaces(d.spaces ?? []);
        setActiveSpaceId(d.activeSpaceId ?? 'sst-root');
      }
      if (chartRes.ok) {
        const d = await chartRes.json();
        setChart(d.chart ?? null);
      }
      if (gateRes.ok) {
        const d = await gateRes.json();
        setTimeGate(d.gateStatus ?? null);
      }
    } catch {
      // Transient fetch failure
    }
  }, [authIdentity, settings.timeGateEnforced]);

  const resolveGasSample = useCallback(async () => {
    try {
      const res = await fetch('/api/runtime/gas/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: gasInputName,
          content: gasInputContent,
          baseConvention: settings.baseConvention,
          houseSideMode: settings.houseSideMode,
        }),
      });
      if (res.ok) {
        setGasSample(await res.json());
      }
    } catch {
      // Ignore
    }
  }, [gasInputName, gasInputContent, settings.baseConvention, settings.houseSideMode]);

  useEffect(() => {
    void loadHostTelemetry();
  }, [loadHostTelemetry]);

  useEffect(() => {
    void resolveGasSample();
  }, [resolveGasSample]);

  async function handleResidentLifecycle(
    residentId: string,
    action: 'open' | 'mutate' | 'checkpoint' | 'close' | 'reopen'
  ) {
    setBusyResidentId(residentId);
    setHostMessage(null);
    try {
      const res = await fetch('/api/runtime/residents/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ residentId, action }),
      });
      const data = await res.json();
      setHostMessage(data.message ?? null);
      await loadHostTelemetry();
    } finally {
      setBusyResidentId(null);
    }
  }

  async function handleEnterPhaseSpace(spaceId: string) {
    setHostMessage(null);
    const res = await fetch('/api/runtime/phase-spaces/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spaceId,
        ownerIdentity: authIdentity,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setPhaseSpaces(data.phaseSpaces?.spaces ?? []);
      setActiveSpaceId(data.phaseSpaces?.activeSpaceId ?? spaceId);
      setHostMessage(
        `Entered phase space ${spaceId} (lineage: ${(data.lineageChain ?? []).join(' → ')}, parent context preserved: ${String(data.parentContextPreserved)})`
      );
    }
  }

  async function handleLaunchResonanceNetwork() {
    const app = residents.find((r) => r.id === 'res-resonance-network');
    if (app && !app.inMemoryResident) {
      await handleResidentLifecycle('res-resonance-network', 'reopen');
    }
    await handleEnterPhaseSpace('sst-resonance-net');
    onNavigateTab('social');
  }

  const activeSpace = phaseSpaces.find((s) => s.id === activeSpaceId) ?? phaseSpaces[0] ?? null;
  const gasAddressObj = gasSample?.gasAddress as Record<string, unknown> | undefined;

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Phone-First AutoMind Host Control Card */}
      <section className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 md:p-5 space-y-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-lg md:text-xl font-bold tracking-tight text-[#F3EEF9] font-display text-balance">
              AutoMind Linux Container Host
            </h1>
            <span className="font-mono text-[11px] text-[#34D399]">
              Zero LLM · {settings.baseConvention} · {settings.houseSideMode}
            </span>
          </div>
          <p className="text-xs text-[#B8A8CF] leading-relaxed">
            Same computer across all views:{' '}
            <span className="text-[#C77DFF] font-medium">
              {settings.activeInterfaceView === 'os'
                ? 'OS (Smart Resonance Computer)'
                : settings.activeInterfaceView === 'bodygraph'
                  ? 'BodyGraph (Gaming Computer)'
                  : 'Notebook (Science Lab)'}
            </span>
          </p>
        </div>

        {/* Thumb-friendly full-width Segmented View Bar on phones, compact inline on desktop */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="grid grid-cols-3 md:inline-flex p-1 bg-[#09070F] border border-[#2D2240] rounded-xl md:rounded-md gap-1">
            {([
              { id: 'os', label: 'OS', icon: Cpu },
              { id: 'bodygraph', label: 'BodyGraph', icon: Gamepad2 },
              { id: 'notebook', label: 'Notebook', icon: FlaskConical },
            ] as const).map((v) => {
              const Icon = v.icon;
              const active = settings.activeInterfaceView === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => void onUpdateSettings({ activeInterfaceView: v.id })}
                  className={`min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 md:py-1.5 text-xs font-medium rounded-lg md:rounded transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#7B2CBF] text-[#F3EEF9]'
                      : 'text-[#B8A8CF] hover:text-[#F3EEF9]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {v.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 md:flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#F3EEF9] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl md:rounded-md whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#C77DFF]" />
              Settings
            </button>

            <button
              type="button"
              disabled={evolving}
              onClick={onRunEvolution}
              className="min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl md:rounded-md whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${evolving ? 'animate-spin' : ''}`} />
              {evolving ? 'Evolving...' : 'Evolve Host'}
            </button>
          </div>
        </div>
      </section>

      {hostMessage && (
        <div className="p-3.5 text-xs font-mono bg-[#0F0C16] border border-[#9D4EDD]/60 text-[#E0AAFF] rounded-xl md:rounded-md flex items-center justify-between gap-3">
          <span className="break-words">{hostMessage}</span>
          <button
            type="button"
            onClick={() => setHostMessage(null)}
            className="min-h-[44px] md:min-h-0 px-2 text-[#B8A8CF] hover:text-[#F3EEF9] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2x2 Phone KPI Strip -> 4-Column Desktop */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg divide-x divide-y lg:divide-y-0 divide-[#2D2240] overflow-hidden">
        <div className="p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-[#B8A8CF]">Host RAM / 256 MiB</div>
          <div className="mt-1 text-lg sm:text-xl font-mono font-semibold tabular-nums text-[#34D399]">
            {fmtMb(telemetry?.current.effectiveHostBytes)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-[#7E6C99] tabular-nums">
            {telemetry?.current.utilizationPct ?? 0}% · Evict {telemetry?.evictionCount ?? 0}
          </div>
        </div>
        <div className="p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-[#B8A8CF]">Loaded Apps</div>
          <div className="mt-1 text-lg sm:text-xl font-mono font-semibold tabular-nums text-[#F3EEF9]">
            {telemetry?.loadedInMemoryAppsCount ?? 0} / {residents.length}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-[#7E6C99] truncate">
            Closed = 0 KiB RAM
          </div>
        </div>
        <div className="p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-[#B8A8CF]">Phase Space</div>
          <div className="mt-1 text-sm sm:text-base font-mono font-semibold text-[#C77DFF] truncate">
            {activeSpaceId}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-[#7E6C99] truncate">
            {activeSpace?.enclosingContext.orderedIntersectionKey ?? '(Movement,Design)@d=3'}
          </div>
        </div>
        <div className="p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-[#B8A8CF]">13×2 Transit Gate</div>
          <div className="mt-1 text-sm sm:text-xl font-mono font-semibold tabular-nums text-[#F3EEF9]">
            Sun {timeGate?.currentTransitSunGate ?? '—'} · Earth {timeGate?.currentTransitEarthGate ?? '—'}
          </div>
          <div className={`mt-0.5 text-[11px] font-mono truncate ${timeGate?.accessGrantedByResonance ? 'text-[#34D399]' : 'text-amber-300'}`}>
            {timeGate?.timeGateEnforced ? 'Time-Gate On' : 'Advisory'} · {timeGate?.authSatisfied ? 'Signed In' : 'Guest'}
          </div>
        </div>
      </section>

      {/* VIEW-SPECIFIC PRIMARY CONSOLE */}
      {settings.activeInterfaceView === 'os' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 md:gap-6 items-start">
          {/* Resident Applications & RAM Eviction / Reconstruction Dock */}
          <div className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#F3EEF9]">
                  Resident Programs Inside Host
                </h2>
                <p className="text-xs text-[#B8A8CF]">
                  Unload apps from RAM without losing state, then reconstruct on demand.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLaunchResonanceNetwork()}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 sm:py-1.5 text-xs font-medium bg-[#7B2CBF] hover:bg-[#9D4EDD] text-[#F3EEF9] rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                Enter Resonance Net
              </button>
            </div>

            <div className="space-y-3">
              {residents.map((res) => {
                const busy = busyResidentId === res.id;
                return (
                  <div
                    key={res.id}
                    className="p-3.5 sm:p-4 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#F3EEF9]">{res.name}</span>
                          <span
                            className={`text-[11px] font-mono font-medium ${
                              res.inMemoryResident ? 'text-[#34D399]' : 'text-[#7E6C99]'
                            }`}
                          >
                            {res.inMemoryResident
                              ? `In RAM (${Math.round(res.activeBufferBytes / 1024)} KiB)`
                              : 'Unloaded (0 KiB)'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[#B8A8CF] mt-0.5 break-all">
                          {res.phaseSpaceId} · ckpt v{res.checkpointVersion}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                        {res.inMemoryResident ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleResidentLifecycle(res.id, 'checkpoint')}
                              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-[#F3EEF9] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
                            >
                              <Save className="w-3.5 h-3.5 text-[#34D399]" />
                              Checkpoint
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleResidentLifecycle(res.id, 'close')}
                              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-amber-200 bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
                            >
                              <Power className="w-3.5 h-3.5" />
                              Unload RAM
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleResidentLifecycle(res.id, 'reopen')}
                            className="col-span-2 min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reconstruct
                          </button>
                        )}
                      </div>
                    </div>

                    {Array.isArray(res.sharedData?.notes) && res.sharedData.notes.length > 0 && (
                      <div className="text-xs text-[#B8A8CF] border-t border-[#2D2240] pt-2 leading-relaxed">
                        {String(res.sharedData.notes[res.sharedData.notes.length - 1])}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Nested Semantic SpaceTime Phase Spaces + Quick Shortcuts */}
          <div className="lg:col-span-5 space-y-4 md:space-y-5">
            <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#F3EEF9]">
                    Nested Semantic Phase Spaces
                  </h2>
                  <p className="text-xs text-[#B8A8CF]">
                    Space(Design(Being(Evolution(Movement(state)))))
                  </p>
                </div>
                <Layers className="w-4 h-4 text-[#C77DFF] shrink-0" />
              </div>

              <div className="divide-y divide-[#2D2240] border border-[#2D2240] rounded-xl sm:rounded-md bg-[#09070F] max-h-72 overflow-y-auto">
                {phaseSpaces.map((ps) => {
                  const isActive = ps.id === activeSpaceId;
                  return (
                    <div key={ps.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`font-mono font-semibold ${isActive ? 'text-[#34D399]' : 'text-[#F3EEF9]'}`}>
                            {ps.id}
                          </span>
                          <span className="text-[#7E6C99] font-mono">
                            {ps.currentPosition.stage} · t={ps.currentPosition.tick}
                          </span>
                        </div>
                        <div className="text-[#B8A8CF] truncate">{ps.name}</div>
                        <div className="text-[11px] font-mono text-[#7E6C99] truncate">
                          parent: {ps.parentSpaceId ?? 'root'} · {ps.enclosingContext.orderedIntersectionKey}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleEnterPhaseSpace(ps.id)}
                        className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-xl sm:rounded whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/50'
                            : 'bg-[#161221] text-[#F3EEF9] hover:bg-[#7B2CBF] border border-[#2D2240]'
                        }`}
                      >
                        {isActive ? 'Step Phase' : 'Enter'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#F3EEF9]">
                  Autonomous Host Capabilities
                </h2>
                <span className="font-mono text-xs text-[#34D399] tabular-nums">
                  {overview?.mountedServices.length ?? 0} mounted
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => onNavigateTab('workbench')}
                  className="min-h-[60px] p-3 text-left bg-[#09070F] hover:bg-[#161221] border border-[#2D2240] rounded-xl sm:rounded-md"
                >
                  <div className="font-semibold text-[#F3EEF9] flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-[#C77DFF]" />
                    Self-Builder
                  </div>
                  <div className="text-[11px] text-[#7E6C99] mt-0.5">
                    Synthesize TS modules
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('verify')}
                  className="min-h-[60px] p-3 text-left bg-[#09070F] hover:bg-[#161221] border border-[#2D2240] rounded-xl sm:rounded-md"
                >
                  <div className="font-semibold text-[#F3EEF9] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[#34D399]" />
                    19 Probes
                  </div>
                  <div className="text-[11px] text-[#7E6C99] mt-0.5">
                    Gates A–G + Sec 13
                  </div>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {settings.activeInterfaceView === 'bodygraph' && chart && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 md:gap-6 items-start">
          <div className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#F3EEF9]">
                  BodyGraph Console — 13×2 Planetary Activations
                </h2>
                <p className="text-xs text-[#B8A8CF]">
                  {chart.activeChannels.length} channel(s) · Coherence {(chart.coherenceScore * 100).toFixed(1)}%
                </p>
              </div>
              <span className="font-mono text-xs text-[#34D399]">
                {chart.definedCenters.length > 0 ? chart.definedCenters.join(', ') : 'Transit Open'}
              </span>
            </div>

            {/* Phone-first stacked list cards (no horizontal scroll needed on 375px) */}
            <div className="sm:hidden divide-y divide-[#2D2240] border border-[#2D2240] rounded-xl bg-[#09070F]">
              {chart.personalityGates.map((p, idx) => {
                const d = chart.designGates[idx];
                return (
                  <div key={p.body} className="p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F3EEF9]">{p.body}</div>
                      <div className="text-[11px] text-[#B8A8CF] truncate">
                        {p.hexagramName} · {p.zodiacSign}
                      </div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="text-[#C77DFF]">
                        D {d ? `${d.gate}.${d.line}` : '—'}
                      </div>
                      <div className="text-[#34D399]">
                        P {p.gate}.{p.line}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Full Table */}
            <div className="hidden sm:block overflow-x-auto border border-[#2D2240] rounded-md bg-[#09070F]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#2D2240] text-[#B8A8CF]">
                    <th className="py-2 px-3">Planetary Body</th>
                    <th className="py-2 px-3">Design (-88°)</th>
                    <th className="py-2 px-3">Personality (Now)</th>
                    <th className="py-2 px-3">Hexagram</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D2240] font-mono">
                  {chart.personalityGates.map((p, idx) => {
                    const d = chart.designGates[idx];
                    return (
                      <tr key={p.body} className="hover:bg-[#161221]">
                        <td className="py-1.5 px-3 text-[#F3EEF9] font-sans font-medium">{p.body}</td>
                        <td className="py-1.5 px-3 text-[#C77DFF]">
                          {d ? `${d.gate}.${d.line}.${d.color}.${d.tone}.${d.base}` : '—'}
                        </td>
                        <td className="py-1.5 px-3 text-[#34D399]">
                          {p.gate}.{p.line}.{p.color}.{p.tone}.{p.base}
                        </td>
                        <td className="py-1.5 px-3 text-[#B8A8CF] font-sans truncate max-w-44">
                          {p.hexagramName} ({p.zodiacSign})
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-semibold text-[#F3EEF9]">
              64-Gate Field Waveform &amp; Provenance (d + 2p)
            </h3>
            <div className="p-3 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md">
              <div className="flex items-end gap-0.5 h-24">
                {chart.waveform64.map((v, i) => (
                  <div
                    key={i}
                    title={`Gate ${i + 1}: ${v}`}
                    style={{ height: `${Math.max(12, Math.round(((v + 1) / 2) * 100))}%` }}
                    className={`flex-1 rounded-t-xs ${
                      chart.gateProvenance[i + 1] === 3
                        ? 'bg-[#34D399]'
                        : chart.gateProvenance[i + 1]
                          ? 'bg-[#9D4EDD]'
                          : 'bg-[#2D2240]'
                    }`}
                  />
                ))}
              </div>
              <div className="mt-2 flex justify-between text-[10px] font-mono text-[#7E6C99]">
                <span>G1</span>
                <span>Purple = 1 Wheel · Green = Both</span>
                <span>G64</span>
              </div>
            </div>

            {timeGate && (
              <div className="p-3.5 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md space-y-1.5 text-xs">
                <div className="font-semibold text-[#F3EEF9]">Resonance Time-Gate Evaluation</div>
                <div className="text-[#B8A8CF]">{timeGate.gateReason}</div>
                <div className="font-mono text-[11px] text-[#7E6C99]">
                  {timeGate.candidateThresholdNote}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {settings.activeInterfaceView === 'notebook' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 md:gap-6 items-start">
          <div className="lg:col-span-6 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#F3EEF9]">
                Science Lab Notebook — Section 13 BigInt Codec
              </h2>
              <p className="text-xs text-[#B8A8CF]">
                13-part coordinates across 5/6-base &amp; 12/8-house modes with 12-slot grammar.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={gasInputName}
                onChange={(e) => setGasInputName(e.target.value)}
                placeholder="Resource name"
                className="min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md"
              />
              <input
                type="text"
                value={gasInputContent}
                onChange={(e) => setGasInputContent(e.target.value)}
                placeholder="Symbolic content"
                className="min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md"
              />
            </div>

            {gasAddressObj && (
              <div className="space-y-2.5 text-xs">
                <div className="p-3 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md space-y-1">
                  <div className="text-[#B8A8CF]">12-Slot Generative Grammar</div>
                  <div className="font-mono text-[#34D399] break-words">
                    {String(gasAddressObj.grammar12SlotSentence)}
                  </div>
                </div>
                <div className="p-3 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md space-y-1 font-mono">
                  <div className="text-[#C77DFF] break-all">
                    Key: {String(gasAddressObj.canonicalKey)}
                  </div>
                  <div className="text-[#B8A8CF] break-all">
                    12H BigInt: {String(gasAddressObj.lazyBigInt12House)}
                  </div>
                  <div className="text-[#B8A8CF] break-all">
                    8H BigInt: {String(gasAddressObj.lazyBigInt8House)}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-6 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-4 sm:p-5 space-y-3">
            <h3 className="text-base font-semibold text-[#F3EEF9]">
              Coordinate &amp; DMS 360° Wheel JSON
            </h3>
            <pre className="p-3.5 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md overflow-x-auto max-h-80">
              {JSON.stringify(gasSample?.gasAddress ?? {}, null, 2)}
            </pre>
          </div>
        </section>
      )}
    </div>
  );
}
