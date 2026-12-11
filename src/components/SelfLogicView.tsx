import { useState } from 'react';
import { BookOpen, RotateCcw, Save } from 'lucide-react';
import type { RuntimeOverviewSnapshot, SelfLogicFileState } from '../types/runtime';

interface SelfLogicViewProps {
  overview: RuntimeOverviewSnapshot;
  onUpdateOverview: (next: RuntimeOverviewSnapshot) => void;
}

const DEFAULT_OBSERVATIONS = [
  { event_code: 'ORD-101', settlement_cents: 4500, duration_ms: '18', latency_ms: 21 },
  { event_code: 'ORD-102', settlement_cents: 9200, duration_ms: '24', latency_ms: 27 },
  { event_code: 'ORD-103', settlement_cents: 15000, duration_ms: '140', latency_ms: 210 },
];

export default function SelfLogicView({ overview, onUpdateOverview }: SelfLogicViewProps) {
  const [observationsText, setObservationsText] = useState(
    JSON.stringify(DEFAULT_OBSERVATIONS, null, 2)
  );
  const [learning, setLearning] = useState(false);
  const [learnResult, setLearnResult] = useState<Record<string, unknown> | null>(null);

  const [selectedFile, setSelectedFile] = useState<string>(
    overview.selfLogicFiles[0]?.fileName ?? 'planner-heuristics.mjs'
  );
  const activeFile: SelfLogicFileState | undefined = overview.selfLogicFiles.find(
    (f) => f.fileName === selectedFile
  );
  const [editorContent, setEditorContent] = useState<string>(activeFile?.content ?? '');
  const [editReason, setEditReason] = useState('Optimize deterministic strategy bias');
  const [rewriting, setRewriting] = useState(false);
  const [rewriteNotice, setRewriteNotice] = useState<string | null>(null);

  function selectSelfFile(fileName: string) {
    setSelectedFile(fileName);
    const found = overview.selfLogicFiles.find((f) => f.fileName === fileName);
    setEditorContent(found?.content ?? '');
    setRewriteNotice(null);
  }

  async function handleLearnBatch() {
    setLearning(true);
    setLearnResult(null);
    try {
      const parsed = JSON.parse(observationsText) as Array<Record<string, unknown>>;
      const res = await fetch('/api/runtime/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observations: parsed }),
      });
      const data = await res.json();
      setLearnResult(data);
      if (data.overview) {
        onUpdateOverview(data.overview);
        const refreshed = (data.overview as RuntimeOverviewSnapshot).selfLogicFiles.find(
          (f) => f.fileName === selectedFile
        );
        if (refreshed) setEditorContent(refreshed.content);
      }
    } catch (err) {
      setLearnResult({ error: err instanceof Error ? err.message : 'Invalid JSON observations' });
    } finally {
      setLearning(false);
    }
  }

  async function handleRewriteLogic() {
    if (!activeFile) return;
    setRewriting(true);
    setRewriteNotice(null);
    try {
      const res = await fetch('/api/runtime/self-logic/rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: activeFile.fileName,
          newContent: editorContent,
          reason: editReason,
        }),
      });
      const data = await res.json();
      if (data.rolledBack) {
        setRewriteNotice(`Regression gate failed and rolled back automatically: ${data.error}`);
      } else if (data.ok) {
        setRewriteNotice(`Verified and persisted ${activeFile.fileName} at v${data.version}`);
      } else {
        setRewriteNotice(data.error ?? 'Rewrite error');
      }
      if (data.overview) {
        onUpdateOverview(data.overview);
      }
    } finally {
      setRewriting(false);
    }
  }

  async function handleRollback(version: number) {
    if (!activeFile) return;
    setRewriting(true);
    try {
      const res = await fetch('/api/runtime/self-logic/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: activeFile.fileName, version }),
      });
      const data = await res.json();
      if (data.overview) {
        onUpdateOverview(data.overview);
        const refreshed = (data.overview as RuntimeOverviewSnapshot).selfLogicFiles.find(
          (f) => f.fileName === activeFile.fileName
        );
        if (refreshed) setEditorContent(refreshed.content);
      }
      setRewriteNotice(`Rolled back ${activeFile.fileName} to v${version} snapshot`);
    } finally {
      setRewriting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Dynamic Symbolic Rule Learner */}
        <div className="lg:col-span-5 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
          <div>
            <h2 className="text-lg font-semibold text-[#F3EEF9]">
              Dynamic Symbolic Rule Induction
            </h2>
            <p className="mt-1 text-xs text-[#9E8BB8] leading-relaxed">
              Feed structured observation streams. The learner extracts structural patterns, resolves contradictions, compiles executable rules into learned-rules.mjs, and tracks evidence lineage.
            </p>
          </div>

          <textarea
            rows={7}
            value={observationsText}
            onChange={(e) => setObservationsText(e.target.value)}
            className="w-full px-3 py-2 text-sm sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
          />

          <button
            type="button"
            disabled={learning}
            onClick={() => void handleLearnBatch()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            {learning ? 'Inducing & Compiling...' : 'Observe Stream and Learn Rules'}
          </button>

          {learnResult && (
            <pre className="p-3 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-md overflow-x-auto max-h-56">
              {JSON.stringify(
                {
                  observationsAnalyzed: learnResult.observationsAnalyzed,
                  patternsDiscovered: learnResult.patternsDiscovered,
                  contradictionsResolved: learnResult.contradictionsResolved,
                  transformedSamples: learnResult.transformedSamples,
                },
                null,
                2
              )}
            </pre>
          )}

          <div className="pt-3 border-t border-[#2D2240] space-y-2">
            <div className="text-xs font-semibold text-[#F3EEF9]">
              Registered Symbolic Rules ({overview.rules.length})
            </div>
            <div className="divide-y divide-[#2D2240] border border-[#2D2240] rounded-md max-h-64 overflow-y-auto text-xs bg-[#09070F]">
              {overview.rules.length === 0 ? (
                <div className="p-3 text-[#9E8BB8]">No rules learned yet.</div>
              ) : (
                overview.rules.map((rule) => (
                  <div key={rule.id} className="p-3 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-[#F3EEF9]">{rule.name}</span>
                      <span className="font-mono text-[#9E8BB8] tabular-nums">
                        v{rule.version} · conf {rule.confidence}
                      </span>
                    </div>
                    <div className="text-[#9E8BB8]">{rule.antecedentDescription}</div>
                    <div className="font-mono text-[#C77DFF] break-all">{rule.ontologicalAddress}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Persistent Self-Editing Executable Logic */}
        <div className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#F3EEF9]">
                Persistent Self-Editing Operational Logic
              </h2>
              <p className="text-xs text-[#9E8BB8]">
                Live .mjs modules executed by the planner and semantic router, protected by regression gating and automatic rollback
              </p>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 max-w-full">
              {overview.selfLogicFiles.map((file) => (
                <button
                  key={file.fileName}
                  type="button"
                  onClick={() => selectSelfFile(file.fileName)}
                  className={`px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-mono rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedFile === file.fileName
                      ? 'bg-[#7B2CBF] text-[#F3EEF9]'
                      : 'bg-[#161221] text-[#B8A8CF] hover:bg-[#221A33] border border-[#2D2240]'
                  }`}
                >
                  {file.fileName} (v{file.version})
                </button>
              ))}
            </div>
          </div>

          {activeFile && (
            <>
              <div className="text-xs font-mono text-[#9E8BB8] break-all">
                Address: {activeFile.ontologicalAddress}
              </div>

              <textarea
                rows={14}
                value={editorContent}
                onChange={(e) => setEditorContent(e.target.value)}
                className="w-full px-3.5 py-3 text-sm sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
              />

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="flex-1 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-base sm:text-xs bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
                  placeholder="Modification provenance note..."
                />
                <button
                  type="button"
                  disabled={rewriting}
                  onClick={() => void handleRewriteLogic()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  {rewriting ? 'Verifying & Writing...' : 'Test & Persist Self-Edit'}
                </button>
              </div>

              {rewriteNotice && (
                <div className="p-3 text-xs font-mono bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md text-[#E5DAF5]">
                  {rewriteNotice}
                </div>
              )}

              <div className="pt-3 border-t border-[#2D2240] space-y-2">
                <div className="text-xs font-semibold text-[#F3EEF9]">
                  Snapshot &amp; Provenance History ({activeFile.snapshots.length})
                </div>
                <div className="divide-y divide-[#2D2240] border border-[#2D2240] rounded-xl sm:rounded-md max-h-48 overflow-y-auto text-xs bg-[#09070F]">
                  {activeFile.snapshots.map((snap) => (
                    <div key={snap.id} className="p-3 sm:p-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-medium text-[#F3EEF9]">
                            v{snap.version}
                          </span>
                          <span className="text-[#7E6C99] font-mono">{snap.codeHash}</span>
                          <span
                            className={
                              snap.rolledBack
                                ? 'text-amber-400 font-medium'
                                : snap.testsPassed
                                  ? 'text-emerald-400 font-medium'
                                  : 'text-rose-400 font-medium'
                            }
                          >
                            {snap.rolledBack ? 'Rolled back' : snap.testsPassed ? 'Verified' : 'Failed'}
                          </span>
                        </div>
                        <div className="text-[#9E8BB8] truncate">{snap.reason}</div>
                      </div>
                      {!snap.rolledBack && (
                        <button
                          type="button"
                          onClick={() => void handleRollback(snap.version)}
                          className="inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
