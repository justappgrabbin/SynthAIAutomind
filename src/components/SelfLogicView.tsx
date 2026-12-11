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
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Dynamic Symbolic Rule Learner */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Dynamic Symbolic Rule Induction
            </h2>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Feed structured observation streams. The learner extracts structural patterns, resolves contradictions, compiles executable rules into learned-rules.mjs, and tracks evidence lineage.
            </p>
          </div>

          <textarea
            rows={7}
            value={observationsText}
            onChange={(e) => setObservationsText(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <button
            type="button"
            disabled={learning}
            onClick={() => void handleLearnBatch()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            {learning ? 'Inducing & Compiling...' : 'Observe Stream and Learn Rules'}
          </button>

          {learnResult && (
            <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md overflow-x-auto max-h-56">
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

          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-100">
              Registered Symbolic Rules ({overview.rules.length})
            </div>
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-md max-h-64 overflow-y-auto text-xs bg-slate-950/60">
              {overview.rules.length === 0 ? (
                <div className="p-3 text-slate-400">No rules learned yet.</div>
              ) : (
                overview.rules.map((rule) => (
                  <div key={rule.id} className="p-3 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-slate-100">{rule.name}</span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        v{rule.version} · conf {rule.confidence}
                      </span>
                    </div>
                    <div className="text-slate-400">{rule.antecedentDescription}</div>
                    <div className="font-mono text-sky-400 break-all">{rule.ontologicalAddress}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Persistent Self-Editing Executable Logic */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                Persistent Self-Editing Operational Logic
              </h2>
              <p className="text-xs text-slate-400">
                Live .mjs modules executed by the planner and semantic router, protected by regression gating and automatic rollback
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {overview.selfLogicFiles.map((file) => (
                <button
                  key={file.fileName}
                  type="button"
                  onClick={() => selectSelfFile(file.fileName)}
                  className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedFile === file.fileName
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
                  }`}
                >
                  {file.fileName} (v{file.version})
                </button>
              ))}
            </div>
          </div>

          {activeFile && (
            <>
              <div className="text-xs font-mono text-slate-400 break-all">
                Address: {activeFile.ontologicalAddress}
              </div>

              <textarea
                rows={14}
                value={editorContent}
                onChange={(e) => setEditorContent(e.target.value)}
                className="w-full px-3.5 py-3 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-800 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="flex-1 min-w-48 px-3 py-2 text-xs bg-slate-950 text-slate-100 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Modification provenance note..."
                />
                <button
                  type="button"
                  disabled={rewriting}
                  onClick={() => void handleRewriteLogic()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  {rewriting ? 'Verifying & Writing...' : 'Test & Persist Self-Edit'}
                </button>
              </div>

              {rewriteNotice && (
                <div className="p-3 text-xs font-mono bg-slate-950 border border-slate-700 rounded-md text-slate-200">
                  {rewriteNotice}
                </div>
              )}

              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-100">
                  Snapshot &amp; Provenance History ({activeFile.snapshots.length})
                </div>
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-md max-h-48 overflow-y-auto text-xs bg-slate-950/60">
                  {activeFile.snapshots.map((snap) => (
                    <div key={snap.id} className="p-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-slate-100">
                            v{snap.version}
                          </span>
                          <span className="text-slate-500 font-mono">{snap.codeHash}</span>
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
                        <div className="text-slate-400 truncate">{snap.reason}</div>
                      </div>
                      {!snap.rolledBack && (
                        <button
                          type="button"
                          onClick={() => void handleRollback(snap.version)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded whitespace-nowrap shrink-0"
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
