import { Cpu, FlaskConical, Gamepad2, LockKeyhole, X } from 'lucide-react';
import type { HostInterfaceView, HostSettings } from '../types/runtime';

interface SettingsModalProps {
  open: boolean;
  settings: HostSettings;
  saving: boolean;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<Omit<HostSettings, 'updatedAt'>>) => Promise<void>;
}

const VIEW_MODES: Array<{
  id: HostInterfaceView;
  title: string;
  subtitle: string;
  phaseSpaceId: string;
  icon: typeof Cpu;
}> = [
  {
    id: 'os',
    title: 'OS View — Smart Resonance Computer',
    subtitle: 'Primary host launcher, resident RAM dock, nested Semantic SpaceTime phases, and Resonance Network entry.',
    phaseSpaceId: 'sst-os',
    icon: Cpu,
  },
  {
    id: 'bodygraph',
    title: 'BodyGraph View — Gaming Computer',
    subtitle: 'Interactive 64-gate mandala, 13×2 Personality/Design activations, active channels, and consciousness waveform.',
    phaseSpaceId: 'sst-bodygraph',
    icon: Gamepad2,
  },
  {
    id: 'notebook',
    title: 'Notebook View — Science Lab',
    subtitle: 'Section 13 BigInt 12-house / 8-house coordinate codec, 360° DMS wheel proofs, 12-slot grammar, and epistemic ledger.',
    phaseSpaceId: 'sst-notebook',
    icon: FlaskConical,
  },
];

export default function SettingsModal({
  open,
  settings,
  saving,
  onClose,
  onUpdateSettings,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="max-w-2xl w-full bg-[#0F0C16] border-t sm:border border-[#2D2240] rounded-t-3xl sm:rounded-lg p-5 sm:p-6 space-y-5 shadow-2xl max-h-[88vh] overflow-y-auto">
        {/* Phone bottom-sheet drag handle */}
        <div className="w-10 h-1 bg-[#2D2240] rounded-full mx-auto -mt-1 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#F3EEF9]">
              Host Computer Settings
            </h2>
            <p className="text-xs text-[#B8A8CF] mt-0.5">
              All three views share the exact same AutoMind Linux host container, identity, and checkpoints.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#B8A8CF] hover:text-[#F3EEF9] bg-[#161221] border border-[#2D2240] rounded-xl sm:rounded-md shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Same-Computer View Switcher */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[#B8A8CF]">
            Same-Computer Interface View
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            {VIEW_MODES.map((mode) => {
              const Icon = mode.icon;
              const active = settings.activeInterfaceView === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={saving}
                  onClick={() => void onUpdateSettings({ activeInterfaceView: mode.id })}
                  className={`text-left min-h-[56px] p-3.5 rounded-xl sm:rounded-md border transition-colors flex items-start gap-3 ${
                    active
                      ? 'bg-[#7B2CBF]/25 border-[#9D4EDD] text-[#F3EEF9]'
                      : 'bg-[#09070F] border-[#2D2240] text-[#B8A8CF] hover:bg-[#161221] hover:text-[#F3EEF9]'
                  }`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-[#C77DFF]' : 'text-[#7E6C99]'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{mode.title}</span>
                      <span className="font-mono text-[11px] text-[#34D399] shrink-0">
                        {active ? 'Active' : mode.phaseSpaceId}
                      </span>
                    </div>
                    <p className="text-xs text-[#B8A8CF] mt-1 leading-relaxed">
                      {mode.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dual Mathematical Conventions (Zero Guessing) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#2D2240]">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#F3EEF9]">Base Layer Spec</div>
            <div className="grid grid-cols-2 gap-2">
              {(['6-base', '5-base'] as const).map((conv) => (
                <button
                  key={conv}
                  type="button"
                  disabled={saving}
                  onClick={() => void onUpdateSettings({ baseConvention: conv })}
                  className={`min-h-[44px] px-3 py-2 text-xs font-mono rounded-xl sm:rounded-md border transition-colors ${
                    settings.baseConvention === conv
                      ? 'bg-[#7B2CBF] text-[#F3EEF9] border-[#9D4EDD]'
                      : 'bg-[#09070F] text-[#B8A8CF] border-[#2D2240] hover:bg-[#161221]'
                  }`}
                >
                  {conv}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#7E6C99]">
              Retains both 5-base (69,120 single-layer) &amp; 6-base dual specs.
            </p>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#F3EEF9]">House Side-Mode</div>
            <div className="grid grid-cols-2 gap-2">
              {(['12-house', '8-house'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={saving}
                  onClick={() => void onUpdateSettings({ houseSideMode: mode })}
                  className={`min-h-[44px] px-3 py-2 text-xs font-mono rounded-xl sm:rounded-md border transition-colors ${
                    settings.houseSideMode === mode
                      ? 'bg-[#7B2CBF] text-[#F3EEF9] border-[#9D4EDD]'
                      : 'bg-[#09070F] text-[#B8A8CF] border-[#2D2240] hover:bg-[#161221]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#7E6C99]">
              Switches BigInt capacity between 12H (16.769e15) &amp; 8H (11.179e15).
            </p>
          </div>
        </div>

        {/* Resonance Time-Gating Toggle (Separate from Login Auth) */}
        <div className="p-3.5 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <LockKeyhole className="w-4 h-4 text-[#C77DFF] mt-0.5 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-[#F3EEF9]">
                Strict Resonance Time-Gate Mode
              </div>
              <div className="text-[11px] text-[#B8A8CF] mt-0.5">
                Gates harmonic windows by live 13×2 transit overlap, separate from user login auth.
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onUpdateSettings({ timeGateEnforced: !settings.timeGateEnforced })}
            className={`min-h-[44px] px-3.5 py-2 text-xs font-mono font-semibold rounded-xl sm:rounded border whitespace-nowrap shrink-0 ${
              settings.timeGateEnforced
                ? 'bg-[#10B981]/20 text-[#34D399] border-[#10B981]/60'
                : 'bg-[#161221] text-[#B8A8CF] border-[#2D2240]'
            }`}
          >
            {settings.timeGateEnforced ? 'Enforced' : 'Advisory'}
          </button>
        </div>

        <div className="flex justify-end pb-2 sm:pb-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[48px] sm:min-h-[38px] px-5 py-2.5 text-sm sm:text-xs font-medium bg-[#7B2CBF] hover:bg-[#9D4EDD] text-[#F3EEF9] rounded-xl sm:rounded-md"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
