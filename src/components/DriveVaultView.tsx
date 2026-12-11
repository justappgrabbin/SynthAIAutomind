import { useCallback, useEffect, useState } from 'react';
import {
  CloudUpload,
  FileText,
  FolderInput,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  createDriveFile,
  deleteDriveFile,
  listDriveFiles,
  readDriveFileText,
  updateDriveFileContent,
  type DriveFileItem,
} from '../lib/drive';

interface DriveVaultViewProps {
  accessToken: string | null;
  isSignedIn: boolean;
  onRequestGoogleSignIn: () => Promise<void>;
  onFilesLoaded: (files: DriveFileItem[]) => void;
  onIngestedToRuntime: () => Promise<void>;
}

type ConfirmAction =
  | { type: 'update'; file: DriveFileItem; content: string }
  | { type: 'delete'; file: DriveFileItem };

export default function DriveVaultView({
  accessToken,
  isSignedIn,
  onRequestGoogleSignIn,
  onFilesLoaded,
  onIngestedToRuntime,
}: DriveVaultViewProps) {
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<DriveFileItem | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [loadingContent, setLoadingContent] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newFileName, setNewFileName] = useState('automind-creator-spec.ts');
  const [newFileBody, setNewFileBody] = useState(
    `export function solvePosition(input: { value?: number }) {\n  return { position: 'P1', value: Number(input?.value ?? 1) * 2 };\n}\n`
  );
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [mutating, setMutating] = useState(false);

  const fetchFiles = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listDriveFiles(accessToken, search);
      setFiles(list);
      onFilesLoaded(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to list Google Drive files');
    } finally {
      setLoading(false);
    }
  }, [accessToken, search, onFilesLoaded]);

  useEffect(() => {
    if (accessToken) {
      void fetchFiles();
    }
  }, [accessToken, fetchFiles]);

  async function handleSelectFile(file: DriveFileItem) {
    if (!accessToken) return;
    setSelectedFile(file);
    setLoadingContent(true);
    setError(null);
    try {
      const text = await readDriveFileText(accessToken, file.id, file.mimeType);
      setFileContent(text);
    } catch (err) {
      setFileContent('');
      setError(err instanceof Error ? err.message : 'Could not read file content');
    } finally {
      setLoadingContent(false);
    }
  }

  async function handleCreateNewFile() {
    if (!accessToken || !newFileName.trim()) return;
    setMutating(true);
    setError(null);
    try {
      const created = await createDriveFile(accessToken, {
        name: newFileName.trim(),
        content: newFileBody,
        mimeType: 'text/plain',
      });
      setStatusMessage(`Created "${created.name}" in Google Drive.`);
      await fetchFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setMutating(false);
    }
  }

  async function handleIngestSelectedToRuntime() {
    if (!selectedFile) return;
    setMutating(true);
    setError(null);
    try {
      const fileName = selectedFile.name.endsWith('.ts')
        ? selectedFile.name
        : `${selectedFile.name.replace(/[^a-zA-Z0-9_-]+/g, '-')}.ts`;
      const res = await fetch('/api/runtime/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: selectedFile.name.replace(/\.[^.]+$/, ''),
          files: [{ path: fileName, content: fileContent }],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Runtime ingestion failed');
      setStatusMessage(
        `Ingested "${selectedFile.name}" into symbolic runtime at ${data.project?.ontologicalAddress}`
      );
      await onIngestedToRuntime();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ingest failed');
    } finally {
      setMutating(false);
    }
  }

  async function executeConfirmedDriveMutation() {
    if (!confirmAction || !accessToken) return;
    setMutating(true);
    setError(null);
    try {
      if (confirmAction.type === 'update') {
        await updateDriveFileContent(
          accessToken,
          confirmAction.file.id,
          confirmAction.content,
          'text/plain'
        );
        setStatusMessage(`Updated "${confirmAction.file.name}" in Google Drive.`);
      } else {
        await deleteDriveFile(accessToken, confirmAction.file.id);
        setStatusMessage(`Deleted "${confirmAction.file.name}" from Google Drive.`);
        if (selectedFile?.id === confirmAction.file.id) {
          setSelectedFile(null);
          setFileContent('');
        }
      }
      await fetchFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive mutation failed');
    } finally {
      setConfirmAction(null);
      setMutating(false);
    }
  }

  if (!isSignedIn || !accessToken) {
    return (
      <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-6 sm:p-10 text-center space-y-4">
        <h2 className="text-xl font-semibold text-[#F3EEF9]">
          Connect Google Drive Creator Vault
        </h2>
        <p className="text-sm text-[#9E8BB8] max-w-xl mx-auto leading-relaxed">
          {isSignedIn
            ? 'Your session is active, but a fresh in-memory Google Drive access token is needed to browse, upload, or ingest your Drive files.'
            : 'Sign in with Google to browse your Google Drive files, save recursive problem-solving blueprints, and ingest Drive scaffolds directly into the symbolic runtime.'}
        </p>
        <button
          type="button"
          onClick={() => void onRequestGoogleSignIn()}
          className="w-full sm:w-auto px-5 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 text-sm font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded-md"
        >
          {isSignedIn ? 'Authorize Google Drive Session' : 'Sign in with Google'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div className="p-3 text-xs font-mono bg-emerald-950/60 border border-emerald-800/70 text-emerald-300 rounded-md flex justify-between">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 text-xs bg-rose-950/60 border border-rose-800/70 text-rose-300 rounded-md">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Drive File Browser */}
        <section className="lg:col-span-5 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#F3EEF9]">Your Google Drive Files</h2>
            <button
              type="button"
              onClick={() => void fetchFiles()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
            >
              <RefreshCw className={`w-3.5 h-3.5 sm:w-3 sm:h-3 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#7E6C99] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Drive by file name..."
                className="w-full pl-8 pr-3 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
              />
            </div>
            <button
              type="button"
              onClick={() => void fetchFiles()}
              className="px-4 sm:px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded-md shrink-0"
            >
              Find
            </button>
          </div>

          <div className="divide-y divide-[#2D2240] border border-[#2D2240] rounded-xl sm:rounded-md max-h-80 overflow-y-auto bg-[#09070F]">
            {files.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#7E6C99]">
                {loading ? 'Loading Drive files...' : 'No matching Drive files found.'}
              </div>
            ) : (
              files.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => void handleSelectFile(file)}
                  className={`w-full text-left p-3.5 sm:p-3 min-h-[48px] sm:min-h-0 flex items-center justify-between gap-3 hover:bg-[#161221] transition-colors ${
                    selectedFile?.id === file.id ? 'bg-[#7B2CBF]/25' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-[#9E8BB8] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F3EEF9] truncate">
                        {file.name}
                      </div>
                      <div className="text-[11px] font-mono text-[#9E8BB8] truncate">
                        {file.mimeType}
                      </div>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Create New Artifact in Drive */}
          <div className="pt-4 border-t border-[#2D2240] space-y-3">
            <div className="text-xs font-semibold text-[#F3EEF9]">
              Create New Artifact in Google Drive
            </div>
            <input
              type="text"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              className="w-full px-3 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
            />
            <textarea
              rows={4}
              value={newFileBody}
              onChange={(e) => setNewFileBody(e.target.value)}
              className="w-full px-3 py-2 text-sm sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
            />
            <button
              type="button"
              disabled={mutating}
              onClick={() => void handleCreateNewFile()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              Save New File to Google Drive
            </button>
          </div>
        </section>

        {/* Drive File Inspector & Symbolic Runtime Bridge */}
        <section className="lg:col-span-7 bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-6 space-y-4 min-w-0">
          {selectedFile ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-[#F3EEF9] truncate">
                    {selectedFile.name}
                  </h3>
                  <div className="text-xs font-mono text-[#9E8BB8] truncate">
                    ID: {selectedFile.id} · {selectedFile.mimeType}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={mutating || loadingContent || !fileContent}
                    onClick={() => void handleIngestSelectedToRuntime()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded whitespace-nowrap shrink-0"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    Ingest into Runtime
                  </button>
                  <div className="grid grid-cols-2 sm:flex gap-2">
                    <button
                      type="button"
                      disabled={mutating || loadingContent}
                      onClick={() =>
                        setConfirmAction({
                          type: 'update',
                          file: selectedFile,
                          content: fileContent,
                        })
                      }
                      className="inline-flex items-center justify-center px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E0AAFF] bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 border border-[#9D4EDD]/50 rounded-xl sm:rounded whitespace-nowrap shrink-0"
                    >
                      Update in Drive
                    </button>
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => setConfirmAction({ type: 'delete', file: selectedFile })}
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-rose-300 bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/70 rounded-xl sm:rounded whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>

              {loadingContent ? (
                <div className="h-72 bg-[#161221] rounded-xl sm:rounded-md animate-pulse" />
              ) : (
                <textarea
                  rows={16}
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  className="w-full px-3.5 py-3 text-sm sm:text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
                />
              )}
            </>
          ) : (
            <div className="py-12 sm:py-16 text-center text-sm text-[#9E8BB8]">
              Select a Google Drive file to inspect, edit, delete, or ingest into the deterministic symbolic runtime.
            </div>
          )}
        </section>
      </div>

      {/* Mandatory User Confirmation Dialog / Bottom Sheet for Destructive / Mutating Drive Operations */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="max-w-md w-full bg-[#0F0C16] border border-[#2D2240] rounded-t-3xl sm:rounded-lg p-5 sm:p-6 pb-8 sm:pb-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[#3D2E54] mx-auto sm:hidden" />
            <h3 className="text-base font-semibold text-[#F3EEF9]">
              {confirmAction.type === 'delete'
                ? `Delete "${confirmAction.file.name}" from Google Drive?`
                : `Overwrite "${confirmAction.file.name}" in Google Drive?`}
            </h3>
            <p className="text-sm text-[#B8A8CF]">
              {confirmAction.type === 'delete'
                ? 'This will permanently remove the selected file from your Google Drive.'
                : 'This will replace the existing contents of this file in your Google Drive with the current editor text.'}
            </p>
            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={() => void executeConfirmedDriveMutation()}
                className={`px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] rounded-xl sm:rounded-md ${
                  confirmAction.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-[#7B2CBF] hover:bg-[#9D4EDD]'
                }`}
              >
                {confirmAction.type === 'delete' ? 'Confirm Delete' : 'Confirm Update'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
