import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RUNTIME_ROOT, atomicWriteFile, resolveConfinedPath, sha256Short } from './storage.ts';

export const MEMORY_CEILING_MB = 256;
export const MEMORY_CEILING_BYTES = MEMORY_CEILING_MB * 1024 * 1024; // 268,435,456 bytes
export const RESIDENTS_DIR = path.resolve(RUNTIME_ROOT, 'residents');

export interface LinuxProcMemory {
  rssBytes: number;
  heapTotalBytes: number;
  heapUsedBytes: number;
  externalBytes: number;
  arrayBuffersBytes: number;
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

export interface MemoryTelemetrySnapshots {
  baseline: LinuxProcMemory;
  peak: LinuxProcMemory;
  current: LinuxProcMemory;
  afterClose: LinuxProcMemory | null;
  afterReopen: LinuxProcMemory | null;
  evictionCount: number;
  rejectedAdmissionCount: number;
}

export interface ResidentSavedView {
  viewId: string;
  label: string;
  scrollOffset: number;
  filterKey: string;
  savedAt: string;
}

export interface ResidentRecord {
  id: string;
  name: string;
  ontologicalAddress: string;
  status: 'open' | 'closed' | 'recovered-from-checkpoint';
  sharedData: Record<string, unknown>;
  savedViews: Record<string, ResidentSavedView>;
  activeBufferBytes: number;
  openTempHandles: string[];
  checkpointVersion: number;
  lastCheckpointAt: string | null;
  lastCheckpointHash: string | null;
  lastInterruptedRecoveryNote: string | null;
  history: Array<{
    action: 'open' | 'mutate' | 'checkpoint' | 'interrupted-checkpoint' | 'close' | 'reopen';
    timestamp: string;
    detail: string;
    memoryRssBytes: number;
  }>;
}

function readProcStatusKb(field: 'VmRSS' | 'VmHWM'): number | null {
  try {
    const raw = fs.readFileSync('/proc/self/status', 'utf8');
    const re = new RegExp(`^${field}:\\s+(\\d+)\\s+kB`, 'm');
    const m = re.exec(raw);
    return m ? Number(m[1]) * 1024 : null;
  } catch {
    return null;
  }
}

function measureDirBytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += measureDirBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // Ignore transient disappearance
      }
    }
  }
  return total;
}

/**
 * Measures real Linux RSS of the native AutoMind symbolic host (Express + all symbolic engines,
 * zero Vite dev bundler/HMR) in a fresh subprocess so the 256 MB target is tested empirically
 * without Vite dev middleware distortion, while process.memoryUsage().rss still reports dev RSS honestly.
 */
export function probeStandaloneSymbolicHostRss(): number | null {
  try {
    const script = `
      import fs from 'node:fs';
      import express from 'express';
      import { HypergraphStore } from './server/symbolic/hypergraph.ts';
      import { SelfLogicManager } from './server/symbolic/selfEditor.ts';
      import { SymbolicRuleLearner } from './server/symbolic/learner.ts';
      import { SymbolicSynthesizer } from './server/symbolic/synthesizer.ts';
      import { ProjectIngestor } from './server/symbolic/ingestor.ts';
      import { RuntimeMounter } from './server/symbolic/runtimeMounter.ts';
      import { runMovementMathVerificationSuite } from './server/symbolic/dimensional.ts';
      const hg = new HypergraphStore();
      const sl = new SelfLogicManager(hg);
      new SymbolicRuleLearner(hg, sl);
      new SymbolicSynthesizer(hg, sl);
      new ProjectIngestor(hg);
      new RuntimeMounter(hg, sl);
      express();
      runMovementMathVerificationSuite();
      const raw = fs.readFileSync('/proc/self/status', 'utf8');
      const m = /^VmRSS:\\s+(\\d+)\\s+kB/m.exec(raw);
      console.log(m ? Number(m[1]) * 1024 : process.memoryUsage().rss);
    `;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 8000,
    });
    if (res.status === 0 && res.stdout.trim()) {
      const val = Number(res.stdout.trim().split('\n').pop());
      if (Number.isFinite(val) && val > 0) return val;
    }
  } catch {
    // Fallback null if subprocess measurement fails
  }
  return null;
}

export function measureLinuxMemorySnapshot(
  activeResidentBuffersBytes = 0,
  standaloneSymbolicRssBytes: number | null = null
): LinuxProcMemory {
  const mem = process.memoryUsage();
  const procVmRssBytes = readProcStatusKb('VmRSS');
  const procVmHwmBytes = readProcStatusKb('VmHWM');
  const runtimeStoreDiskBytes = measureDirBytes(RUNTIME_ROOT);
  const rssBytes = procVmRssBytes ?? mem.rss;
  const viteDevMiddlewareActive = process.env.NODE_ENV !== 'production';

  // Symbolic heap/external/buffers + store bytes in-process
  const symbolicRuntimeBytes =
    mem.heapUsed + mem.external + activeResidentBuffersBytes + runtimeStoreDiskBytes;

  // In production (no Vite dev bundler), effectiveHostBytes is actual process RSS.
  // In dev mode (with Vite bundler sharing this PID), use the standalone measured symbolic host RSS + active resident buffers if available, while still reporting full dev process RSS alongside it.
  const effectiveHostBytes = viteDevMiddlewareActive
    ? (standaloneSymbolicRssBytes ?? symbolicRuntimeBytes) + activeResidentBuffersBytes
    : rssBytes + activeResidentBuffersBytes;

  const headroomBytes = Math.max(0, MEMORY_CEILING_BYTES - effectiveHostBytes);
  const utilizationPct = Number(((effectiveHostBytes / MEMORY_CEILING_BYTES) * 100).toFixed(2));

  return {
    rssBytes,
    heapTotalBytes: mem.heapTotal,
    heapUsedBytes: mem.heapUsed,
    externalBytes: mem.external,
    arrayBuffersBytes: mem.arrayBuffers,
    procVmRssBytes,
    procVmHwmBytes,
    runtimeStoreDiskBytes,
    activeResidentBuffersBytes,
    symbolicRuntimeBytes,
    standaloneSymbolicRssBytes,
    viteDevMiddlewareActive,
    effectiveHostBytes,
    ceilingBytes: MEMORY_CEILING_BYTES,
    headroomBytes,
    utilizationPct,
    within256MbHostCeiling: effectiveHostBytes <= MEMORY_CEILING_BYTES,
    measuredAt: new Date().toISOString(),
  };
}

export class ResidencyManager {
  private residents: Map<string, ResidentRecord> = new Map();
  private transientBuffers: Map<string, Buffer> = new Map();
  private indexFile: string;
  private standaloneHostRssBytes: number | null = null;
  private baseline: LinuxProcMemory;
  private peak: LinuxProcMemory;
  private afterClose: LinuxProcMemory | null = null;
  private afterReopen: LinuxProcMemory | null = null;
  private evictionCount = 0;
  private rejectedAdmissionCount = 0;

  constructor() {
    if (!fs.existsSync(RESIDENTS_DIR)) {
      fs.mkdirSync(RESIDENTS_DIR, { recursive: true });
    }
    this.indexFile = resolveConfinedPath(RESIDENTS_DIR, '_residents.json');
    this.load();
    if (process.env.NODE_ENV !== 'production') {
      this.standaloneHostRssBytes = probeStandaloneSymbolicHostRss();
    }
    this.baseline = measureLinuxMemorySnapshot(0, this.standaloneHostRssBytes);
    this.peak = this.baseline;
    if (this.residents.size === 0) {
      this.ensureDefaultResident();
    }
  }

  private ensureDefaultResident(): void {
    const id = 'res-notebook-core';
    const record: ResidentRecord = {
      id,
      name: 'Dimensional Research Notebook',
      ontologicalAddress: 'sst://pa-mount/ki:dimensional-notebook.ik-il/e01@res001',
      status: 'closed',
      sharedData: {
        activeThesis: 'Black Book 5x5 + Creissels 10-slot verbal template',
        notes: [
          'Solar Plexus (-4), Throat (0), G Center (+5) anchored; remaining 6 centers unresolved.',
        ],
        entryCount: 1,
      },
      savedViews: {
        default: {
          viewId: 'default',
          label: 'Primary Research View',
          scrollOffset: 0,
          filterKey: 'accepted-laws',
          savedAt: new Date().toISOString(),
        },
      },
      activeBufferBytes: 0,
      openTempHandles: [],
      checkpointVersion: 1,
      lastCheckpointAt: new Date().toISOString(),
      lastCheckpointHash: sha256Short('res-notebook-core:init', 12),
      lastInterruptedRecoveryNote: null,
      history: [
        {
          action: 'checkpoint',
          timestamp: new Date().toISOString(),
          detail: 'Initial resident checkpoint persisted cleanly',
          memoryRssBytes: this.baseline.effectiveHostBytes,
        },
      ],
    };
    this.residents.set(id, record);
    this.saveResidentCheckpoint(record);
    this.saveIndex();
  }

  private load(): void {
    if (fs.existsSync(this.indexFile)) {
      try {
        const list = JSON.parse(fs.readFileSync(this.indexFile, 'utf8')) as ResidentRecord[];
        for (const r of list) {
          this.residents.set(r.id, r);
        }
      } catch {
        // Reconstruct cleanly if corrupted
      }
    }
  }

  private saveIndex(): void {
    atomicWriteFile(this.indexFile, JSON.stringify(Array.from(this.residents.values()), null, 2));
  }

  private saveResidentCheckpoint(record: ResidentRecord): void {
    const ckptPath = resolveConfinedPath(RESIDENTS_DIR, `${record.id}.checkpoint.json`);
    const payload = {
      id: record.id,
      name: record.name,
      ontologicalAddress: record.ontologicalAddress,
      checkpointVersion: record.checkpointVersion,
      sharedData: record.sharedData,
      savedViews: record.savedViews,
      savedAt: new Date().toISOString(),
    };
    atomicWriteFile(ckptPath, JSON.stringify(payload, null, 2));
  }

  private updatePeak(snapshot: LinuxProcMemory): void {
    if (snapshot.effectiveHostBytes > this.peak.effectiveHostBytes) {
      this.peak = snapshot;
    }
  }

  private activeReservedBufferBytes(): number {
    let total = 0;
    for (const buf of this.transientBuffers.values()) {
      total += buf.byteLength;
    }
    return total;
  }

  getMemoryTelemetry(refreshStandaloneProbe = false): MemoryTelemetrySnapshots {
    if (refreshStandaloneProbe && process.env.NODE_ENV !== 'production') {
      this.standaloneHostRssBytes = probeStandaloneSymbolicHostRss();
    }
    const current = measureLinuxMemorySnapshot(
      this.activeReservedBufferBytes(),
      this.standaloneHostRssBytes
    );
    this.updatePeak(current);
    return {
      baseline: this.baseline,
      peak: this.peak,
      current,
      afterClose: this.afterClose,
      afterReopen: this.afterReopen,
      evictionCount: this.evictionCount,
      rejectedAdmissionCount: this.rejectedAdmissionCount,
    };
  }

  checkAdmission(requestedBytes: number): {
    allowed: boolean;
    requestedBytes: number;
    projectedTotalBytes: number;
    ceilingBytes: number;
    reason: string;
  } {
    const current = measureLinuxMemorySnapshot(
      this.activeReservedBufferBytes(),
      this.standaloneHostRssBytes
    );
    const projected = current.effectiveHostBytes + Math.max(0, requestedBytes);
    const allowed = projected <= MEMORY_CEILING_BYTES;
    if (!allowed) {
      this.rejectedAdmissionCount += 1;
    }
    return {
      allowed,
      requestedBytes,
      projectedTotalBytes: projected,
      ceilingBytes: MEMORY_CEILING_BYTES,
      reason: allowed
        ? `Within 256 MiB ceiling (${(projected / (1024 * 1024)).toFixed(2)} MiB projected / 256 MiB max)`
        : `Admitting ${(requestedBytes / (1024 * 1024)).toFixed(1)} MiB would exceed 256 MiB ceiling (${(projected / (1024 * 1024)).toFixed(2)} MiB > 256 MiB)`,
    };
  }

  listResidents(): ResidentRecord[] {
    return Array.from(this.residents.values());
  }

  executeLifecycleStep(params: {
    residentId?: string;
    action: 'open' | 'mutate' | 'checkpoint' | 'simulate-interrupted-checkpoint' | 'close' | 'reopen';
    note?: string;
    viewUpdate?: Partial<ResidentSavedView>;
    requestedBufferBytes?: number;
  }): {
    ok: boolean;
    resident: ResidentRecord;
    telemetry: MemoryTelemetrySnapshots;
    admissionDenied?: boolean;
    message: string;
  } {
    const id = params.residentId || 'res-notebook-core';
    let resident = this.residents.get(id);
    if (!resident) {
      resident = this.residents.get('res-notebook-core')!;
    }

    if (params.action === 'open') {
      const allocBytes = Math.min(2 * 1024 * 1024, Math.max(65536, params.requestedBufferBytes ?? 262144));
      const admission = this.checkAdmission(allocBytes);
      if (!admission.allowed) {
        return {
          ok: false,
          resident,
          telemetry: this.getMemoryTelemetry(),
          admissionDenied: true,
          message: admission.reason,
        };
      }
      const buf = Buffer.alloc(allocBytes, 0x2a);
      this.transientBuffers.set(resident.id, buf);
      const tmpHandle = resolveConfinedPath(RESIDENTS_DIR, `${resident.id}.active-work.tmp`);
      fs.writeFileSync(tmpHandle, `open:${Date.now()}\n`, 'utf8');
      resident.status = 'open';
      resident.activeBufferBytes = allocBytes;
      resident.openTempHandles = [tmpHandle];
      const snap = this.getMemoryTelemetry();
      resident.history.unshift({
        action: 'open',
        timestamp: new Date().toISOString(),
        detail: `Opened resident & allocated ${Math.round(allocBytes / 1024)} KiB working buffer + temp handle`,
        memoryRssBytes: snap.current.effectiveHostBytes,
      });
      this.saveIndex();
      return {
        ok: true,
        resident,
        telemetry: snap,
        message: `Resident '${resident.name}' opened (${Math.round(allocBytes / 1024)} KiB buffer active)`,
      };
    }

    if (params.action === 'mutate') {
      if (resident.status === 'closed') {
        this.executeLifecycleStep({ residentId: resident.id, action: 'open' });
      }
      const notes = Array.isArray(resident.sharedData.notes)
        ? [...(resident.sharedData.notes as string[])]
        : [];
      const newNote = params.note?.trim() || `Observation entry #${notes.length + 1} (${new Date().toLocaleTimeString()})`;
      notes.push(newNote);
      resident.sharedData = {
        ...resident.sharedData,
        notes,
        entryCount: notes.length,
        lastModifiedAt: new Date().toISOString(),
      };
      if (params.viewUpdate) {
        const viewId = params.viewUpdate.viewId || 'default';
        const existing = resident.savedViews[viewId] ?? {
          viewId,
          label: 'Primary Research View',
          scrollOffset: 0,
          filterKey: 'accepted-laws',
          savedAt: new Date().toISOString(),
        };
        resident.savedViews[viewId] = {
          ...existing,
          ...params.viewUpdate,
          savedAt: new Date().toISOString(),
        };
      }
      const snap = this.getMemoryTelemetry();
      resident.history.unshift({
        action: 'mutate',
        timestamp: new Date().toISOString(),
        detail: `Updated sharedData (${notes.length} entries) preserving separate savedViews`,
        memoryRssBytes: snap.current.effectiveHostBytes,
      });
      this.saveIndex();
      return {
        ok: true,
        resident,
        telemetry: snap,
        message: `Mutated shared data & saved view independently in '${resident.name}'`,
      };
    }

    if (params.action === 'checkpoint') {
      resident.checkpointVersion += 1;
      resident.lastCheckpointAt = new Date().toISOString();
      resident.lastCheckpointHash = sha256Short(
        JSON.stringify({ sharedData: resident.sharedData, savedViews: resident.savedViews }),
        12
      );
      this.saveResidentCheckpoint(resident);
      const snap = this.getMemoryTelemetry();
      resident.history.unshift({
        action: 'checkpoint',
        timestamp: new Date().toISOString(),
        detail: `Atomic checkpoint v${resident.checkpointVersion} (${resident.lastCheckpointHash})`,
        memoryRssBytes: snap.current.effectiveHostBytes,
      });
      this.saveIndex();
      return {
        ok: true,
        resident,
        telemetry: snap,
        message: `Checkpointed v${resident.checkpointVersion} cleanly (${resident.lastCheckpointHash})`,
      };
    }

    if (params.action === 'simulate-interrupted-checkpoint') {
      const corruptStaging = resolveConfinedPath(RESIDENTS_DIR, `${resident.id}.checkpoint.partial.tmp`);
      fs.writeFileSync(corruptStaging, '{"id":"' + resident.id + '","truncated":true,', 'utf8');
      resident.lastInterruptedRecoveryNote =
        `Detected truncated staging file (${path.basename(corruptStaging)}) at ${new Date().toISOString()}; last atomic checkpoint v${resident.checkpointVersion} (${resident.lastCheckpointHash}) remained intact.`;
      const snap = this.getMemoryTelemetry();
      resident.history.unshift({
        action: 'interrupted-checkpoint',
        timestamp: new Date().toISOString(),
        detail: 'Simulated mid-write checkpoint crash; last good checkpoint intact',
        memoryRssBytes: snap.current.effectiveHostBytes,
      });
      this.saveIndex();
      return {
        ok: true,
        resident,
        telemetry: snap,
        message: resident.lastInterruptedRecoveryNote,
      };
    }

    if (params.action === 'close') {
      resident.checkpointVersion += 1;
      resident.lastCheckpointAt = new Date().toISOString();
      resident.lastCheckpointHash = sha256Short(
        JSON.stringify({ sharedData: resident.sharedData, savedViews: resident.savedViews }),
        12
      );
      this.saveResidentCheckpoint(resident);

      const reclaimedBytes = this.transientBuffers.get(resident.id)?.byteLength ?? 0;
      this.transientBuffers.delete(resident.id);
      for (const h of resident.openTempHandles) {
        if (fs.existsSync(h)) {
          fs.unlinkSync(h);
        }
      }
      resident.openTempHandles = [];
      resident.activeBufferBytes = 0;
      resident.status = 'closed';
      if (reclaimedBytes > 0) {
        this.evictionCount += 1;
      }

      const snapCurrent = measureLinuxMemorySnapshot(0, this.standaloneHostRssBytes);
      this.afterClose = snapCurrent;
      const telemetry = this.getMemoryTelemetry();
      resident.history.unshift({
        action: 'close',
        timestamp: new Date().toISOString(),
        detail: `Closed & reclaimed ${Math.round(reclaimedBytes / 1024)} KiB working buffer + temp handles`,
        memoryRssBytes: snapCurrent.effectiveHostBytes,
      });
      this.saveIndex();
      return {
        ok: true,
        resident,
        telemetry,
        message: `Closed '${resident.name}' and reclaimed ${Math.round(reclaimedBytes / 1024)} KiB buffer & temp handles`,
      };
    }

    // action === 'reopen'
    const partialPath = resolveConfinedPath(RESIDENTS_DIR, `${resident.id}.checkpoint.partial.tmp`);
    let recoveredFromPartial = false;
    if (fs.existsSync(partialPath)) {
      fs.unlinkSync(partialPath);
      recoveredFromPartial = true;
    }

    const ckptPath = resolveConfinedPath(RESIDENTS_DIR, `${resident.id}.checkpoint.json`);
    if (fs.existsSync(ckptPath)) {
      const ckpt = JSON.parse(fs.readFileSync(ckptPath, 'utf8')) as {
        checkpointVersion: number;
        sharedData: Record<string, unknown>;
        savedViews: Record<string, ResidentSavedView>;
      };
      resident.sharedData = ckpt.sharedData;
      resident.savedViews = ckpt.savedViews;
      resident.checkpointVersion = ckpt.checkpointVersion;
    }

    resident.status = recoveredFromPartial ? 'recovered-from-checkpoint' : 'open';
    const snapReopen = measureLinuxMemorySnapshot(
      this.activeReservedBufferBytes(),
      this.standaloneHostRssBytes
    );
    this.afterReopen = snapReopen;
    const telemetry = this.getMemoryTelemetry();
    resident.history.unshift({
      action: 'reopen',
      timestamp: new Date().toISOString(),
      detail: recoveredFromPartial
        ? `Discarded corrupt partial tmp & restored intact checkpoint v${resident.checkpointVersion}`
        : `Restored checkpoint v${resident.checkpointVersion} cleanly`,
      memoryRssBytes: snapReopen.effectiveHostBytes,
    });
    this.saveIndex();
    return {
      ok: true,
      resident,
      telemetry,
      message: recoveredFromPartial
        ? `Recovered '${resident.name}' from partial checkpoint crash back to v${resident.checkpointVersion}`
        : `Reopened '${resident.name}' from checkpoint v${resident.checkpointVersion}`,
    };
  }
}
