import { useEffect, useState } from 'react';
import { FileCode2, FolderInput, RefreshCw } from 'lucide-react';
import type { IngestedProjectRecord, RuntimeOverviewSnapshot } from '../types/runtime';

interface IngestorViewProps {
  overview: RuntimeOverviewSnapshot;
  onUpdateOverview: (next: RuntimeOverviewSnapshot) => void;
}

interface ScaffoldTemplate {
  name: string;
  files: Array<{ path: string; content: string }>;
}

export default function IngestorView({ overview, onUpdateOverview }: IngestorViewProps) {
  const [scaffolds, setScaffolds] = useState<ScaffoldTemplate[]>([]);
  const [projectName, setProjectName] = useState('order-pricing-scaffold');
  const [filesJson, setFilesJson] = useState('');
  const [ingesting, setIngesting] = useState(false);
  const [selectedProject, setSelectedProject] = useState<IngestedProjectRecord | null>(
    overview.ingestedProjects[0] ?? null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/runtime/scaffolds')
      .then((r) => r.json())
      .then((data: { scaffolds?: ScaffoldTemplate[] }) => {
        if (data.scaffolds && data.scaffolds.length > 0) {
          setScaffolds(data.scaffolds);
          setProjectName(data.scaffolds[0].name);
          setFilesJson(JSON.stringify(data.scaffolds[0].files, null, 2));
        }
      });
  }, []);

  async function handleIngest() {
    setIngesting(true);
    setError(null);
    try {
      const parsed = JSON.parse(filesJson) as Array<{ path: string; content: string }>;
      const res = await fetch('/api/runtime/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: projectName, files: parsed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Ingestion failed');
      } else {
        setSelectedProject(data.project);
        if (data.overview) onUpdateOverview(data.overview);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid project files JSON');
    } finally {
      setIngesting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      <section className="lg:col-span-5 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
        <div>
          <h2 className="text-lg font-semibold text-[#F3EEF9]">
            Autonomous File Ingestion
          </h2>
          <p className="mt-1 text-xs text-[#9E8BB8] leading-relaxed">
            Supply an unfinished multi-file TypeScript project with TODO stubs or missing imports. The runtime preserves the original files, analyzes AST gaps, synthesizes missing modules, compiles via esbuild, tests in an isolated subprocess, and mounts the completed service.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {scaffolds.map((sc) => (
            <button
              key={sc.name}
              type="button"
              onClick={() => {
                setProjectName(sc.name);
                setFilesJson(JSON.stringify(sc.files, null, 2));
              }}
              className="px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium bg-[#161221] hover:bg-[#221A33] text-[#E5DAF5] border border-[#2D2240] rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
            >
              Load: {sc.name}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#B8A8CF] mb-1">Project Name</label>
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="w-full px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-base sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#B8A8CF] mb-1">
              Source Files Bundle (JSON Array of path &amp; content)
            </label>
            <textarea
              rows={13}
              value={filesJson}
              onChange={(e) => setFilesJson(e.target.value)}
              className="w-full px-3 py-2 text-sm sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
            />
          </div>

          <button
            type="button"
            disabled={ingesting || !filesJson.trim()}
            onClick={() => void handleIngest()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 text-sm font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
          >
            {ingesting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FolderInput className="w-4 h-4" />}
            {ingesting ? 'Analyzing & Completing...' : 'Ingest and Complete Scaffold'}
          </button>

          {error && (
            <div className="p-3 text-xs text-rose-300 bg-rose-950/60 border border-rose-800/70 rounded-xl sm:rounded-md">
              {error}
            </div>
          )}
        </div>
      </section>

      <section className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#F3EEF9]">
              Completed Implementations &amp; Provenance
            </h2>
            <p className="text-xs text-[#9E8BB8]">
              Preserved originals vs. synthesized modules and verification runs
            </p>
          </div>
          {overview.ingestedProjects.length > 0 && (
            <select
              value={selectedProject?.id ?? ''}
              onChange={(e) => {
                const found = overview.ingestedProjects.find((p) => p.id === e.target.value);
                if (found) setSelectedProject(found);
              }}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-mono bg-[#09070F] text-[#E5DAF5] border border-[#2D2240] rounded-xl sm:rounded-md"
            >
              {overview.ingestedProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          )}
        </div>

        {selectedProject ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs border-y border-[#2D2240] py-3">
              <div>
                <div className="text-[#9E8BB8]">Ontological Address</div>
                <div className="font-mono text-[#C77DFF] break-all mt-0.5">
                  {selectedProject.ontologicalAddress}
                </div>
              </div>
              <div>
                <div className="text-[#9E8BB8]">Mounted Service &amp; Tests</div>
                <div className="font-mono text-[#F3EEF9] mt-0.5">
                  {selectedProject.status === 'unresolved' ? (
                    <span className="text-amber-400">Unresolved (Original Preserved Intact)</span>
                  ) : (
                    <>
                      {selectedProject.mountedSlug ? `/api/mounted/${selectedProject.mountedSlug}` : 'Not mounted'} ·{' '}
                      <span className="text-emerald-400">{selectedProject.testResults.passed} passed</span> /{' '}
                      <span className={selectedProject.testResults.failed > 0 ? 'text-rose-400' : 'text-[#9E8BB8]'}>
                        {selectedProject.testResults.failed} failed
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {selectedProject.unresolvedDiagnostics && selectedProject.unresolvedDiagnostics.length > 0 && (
              <div className="p-3.5 bg-amber-950/40 border border-amber-800/70 rounded-md space-y-1.5 text-xs">
                <div className="font-semibold text-amber-300">
                  Explicit Unresolved Diagnostics (Zero Fabrication)
                </div>
                {selectedProject.unresolvedDiagnostics.map((d, i) => (
                  <div key={i} className="text-[#B8A8CF] font-mono">
                    {d.file} · {d.reason}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="font-semibold text-[#F3EEF9]">AST Gap Diagnosis</div>
              <div className="text-[#B8A8CF]">
                Stubs completed: {selectedProject.analysis.incompleteStubs.map((s) => `${s.file}:${s.symbol}`).join(', ') || 'None'}
              </div>
              <div className="text-[#B8A8CF]">
                Missing modules synthesized: {selectedProject.analysis.missingDependencies.join(', ') || 'None'}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#F3EEF9]">Subprocess Verification Results</div>
              <div className="divide-y divide-[#2D2240] border border-[#2D2240] rounded-md text-xs bg-[#09070F]">
                {selectedProject.testResults.details.map((t, i) => (
                  <div key={i} className="p-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-mono font-medium text-[#F3EEF9]">{t.name}</div>
                      <div className="font-mono text-[#9E8BB8] break-all mt-0.5">{t.output}</div>
                    </div>
                    <span className={t.passed ? 'text-emerald-400 font-medium shrink-0' : 'text-rose-400 font-medium shrink-0'}>
                      {t.passed ? 'Passed' : 'Failed'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#F3EEF9]">
                Completed Files on Disk ({selectedProject.completedFiles.length})
              </div>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {selectedProject.completedFiles.map((f) => (
                  <div key={f.path} className="border border-[#2D2240] rounded-md overflow-hidden">
                    <div className="px-3 py-1.5 bg-[#09070F] border-b border-[#2D2240] flex items-center gap-2 text-xs font-mono text-[#B8A8CF]">
                      <FileCode2 className="w-3.5 h-3.5" />
                      {f.path}
                    </div>
                    <pre className="p-3 text-xs font-mono bg-[#09070F] text-[#F3EEF9] overflow-x-auto">
                      {f.content}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-10 text-center text-sm text-[#9E8BB8] border border-dashed border-[#2D2240] rounded-md">
            Ingest a project scaffold on the left to view completed files and test lineage.
          </div>
        )}
      </section>
    </div>
  );
}
