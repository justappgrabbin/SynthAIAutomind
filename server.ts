import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import type { RuntimeOverviewSnapshot } from './src/types/runtime.ts';
import {
  analyzeVerbInverseMultiCandidate,
  BODYGRAPH_CENTER_LEDGER,
  CREISSELS_10_SLOT_TEMPLATE,
  VALENCY_EXTENSION_TABLE,
  verifyNonCommutativeComposition,
} from './server/symbolic/creissels.ts';
import {
  BLACK_BOOK_DIMENSIONS,
  buildAll25Intersections,
  buildOrderedIntersection,
  computeWheelProvenance,
  decodeSignedZ10,
  designFrameTransform,
  encodeSignedZ10,
  runMovementMathVerificationSuite,
} from './server/symbolic/dimensional.ts';
import {
  EPISTEMIC_LAWS_LEDGER,
  PUBLIC_DONOR_AUDIT,
  verifyHostZeroLlmPurity,
} from './server/symbolic/donorAudit.ts';
import { EvolutionEngine } from './server/symbolic/evolution.ts';
import {
  buildDeterministic26PositionMesh,
  compareChartPositionMeshes,
  resolveComputationalGasAddress,
} from './server/symbolic/generativeAddress.ts';
import { HypergraphStore } from './server/symbolic/hypergraph.ts';
import { BUILTIN_INCOMPLETE_SCAFFOLDS, ProjectIngestor } from './server/symbolic/ingestor.ts';
import { SymbolicRuleLearner } from './server/symbolic/learner.ts';
import { parseOntologicalAddress } from './server/symbolic/morphology.ts';
import { NestedPhaseSpaceManager } from './server/symbolic/phaseSpace.ts';
import { ResidencyManager } from './server/symbolic/residency.ts';
import {
  calculateResonanceChartAt,
  evaluateResonanceTimeGate,
} from './server/symbolic/resonanceEngine.ts';
import { RuntimeMounter } from './server/symbolic/runtimeMounter.ts';
import { SelfLogicManager } from './server/symbolic/selfEditor.ts';
import { SocialBridge } from './server/symbolic/socialBridge.ts';
import { ensureRuntimeDirectories } from './server/symbolic/storage.ts';
import { SymbolicSynthesizer } from './server/symbolic/synthesizer.ts';
import {
  inferDemandVectorFromText,
  solvePositionRecursively,
} from './src/lib/primitives.ts';

async function startServer(): Promise<void> {
  ensureRuntimeDirectories();

  const hypergraph = new HypergraphStore();
  const selfLogic = new SelfLogicManager(hypergraph);
  const learner = new SymbolicRuleLearner(hypergraph, selfLogic);
  const synthesizer = new SymbolicSynthesizer(hypergraph, selfLogic);
  const ingestor = new ProjectIngestor(hypergraph);
  const mounter = new RuntimeMounter(hypergraph, selfLogic);
  const residency = new ResidencyManager();
  const phaseSpaces = new NestedPhaseSpaceManager();
  const socialBridge = new SocialBridge(hypergraph, mounter);
  const evolution = new EvolutionEngine({
    hypergraph,
    selfLogic,
    learner,
    synthesizer,
    ingestor,
    mounter,
    residency,
    phaseSpaces,
  });

  // Bootstrap initial deterministic state on first boot so runtime is immediately alive
  if (hypergraph.getEvolutionCyclesCompleted() === 0) {
    await evolution.runEvolutionCycle();
  }

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  function buildOverview(): RuntimeOverviewSnapshot {
    return {
      epoch: hypergraph.getEpoch(),
      evolutionCyclesCompleted: hypergraph.getEvolutionCyclesCompleted(),
      autoEvolveEnabled: evolution.isAutoEvolveEnabled(),
      llmDependencyPresent: false,
      constituents: hypergraph.listNodes(),
      hyperedges: hypergraph.listEdges(),
      rules: hypergraph.listRules(),
      plans: synthesizer.listPlans(),
      ingestedProjects: ingestor.listProjects(),
      mountedServices: mounter.listMountedServices(),
      selfLogicFiles: selfLogic.listFiles(),
      events: hypergraph.listEvents(80),
      unresolvedGoals: hypergraph.listUnresolvedGoals(),
    };
  }

  app.get('/api/runtime/overview', (_req, res) => {
    res.json(buildOverview());
  });

  app.get('/api/runtime/scaffolds', (_req, res) => {
    res.json({ scaffolds: BUILTIN_INCOMPLETE_SCAFFOLDS });
  });

  app.post('/api/runtime/plan', async (req, res) => {
    try {
      const body = req.body as {
        objective?: string;
        inputSample?: unknown;
        simulateInitialFailure?: boolean;
        mountAsService?: boolean;
      };
      if (!body || typeof body.objective !== 'string' || !body.objective.trim()) {
        res.status(400).json({ error: 'objective string is required' });
        return;
      }
      const result = await synthesizer.planAndConstruct({
        objective: body.objective,
        inputSample: body.inputSample,
        simulateInitialFailure: Boolean(body.simulateInitialFailure),
        mountAsService: body.mountAsService !== false,
      });
      res.json({ ...result, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/ingest', async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        files?: Array<{ path?: string; content?: string }>;
      };
      if (!body || typeof body.name !== 'string' || !Array.isArray(body.files) || body.files.length === 0) {
        res.status(400).json({ error: 'name and non-empty files array required' });
        return;
      }
      const validFiles = body.files
        .filter((f): f is { path: string; content: string } => typeof f.path === 'string' && typeof f.content === 'string')
        .map((f) => ({ path: f.path, content: f.content }));
      if (validFiles.length === 0) {
        res.status(400).json({ error: 'No valid file entries provided' });
        return;
      }
      const record = await ingestor.ingestAndComplete({
        name: body.name,
        files: validFiles,
      });
      res.json({ project: record, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/learn', async (req, res) => {
    try {
      const body = req.body as { observations?: Array<Record<string, unknown>> };
      if (!body || !Array.isArray(body.observations)) {
        res.status(400).json({ error: 'observations array required' });
        return;
      }
      const cleanObs = body.observations.filter(
        (o): o is Record<string, unknown> => Boolean(o && typeof o === 'object' && !Array.isArray(o))
      );
      const result = await learner.observeAndLearn(cleanObs);
      res.json({ ...result, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/self-logic/rewrite', async (req, res) => {
    try {
      const body = req.body as {
        fileName?: 'planner-heuristics.mjs' | 'synthesis-operators.mjs' | 'learned-rules.mjs';
        newContent?: string;
        reason?: string;
      };
      if (!body?.fileName || typeof body.newContent !== 'string') {
        res.status(400).json({ error: 'fileName and newContent are required' });
        return;
      }
      const result = await selfLogic.rewriteLogic({
        fileName: body.fileName,
        newContent: body.newContent,
        reason: body.reason?.trim() || 'Direct runtime self-logic modification',
        diffSummary: `Updated ${body.fileName} (${body.newContent.length} bytes)`,
      });
      res.json({ ...result, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/self-logic/rollback', async (req, res) => {
    try {
      const body = req.body as { fileName?: string; version?: number };
      if (!body?.fileName || typeof body.version !== 'number') {
        res.status(400).json({ error: 'fileName and numeric version required' });
        return;
      }
      const result = await selfLogic.rollbackToVersion(body.fileName, body.version);
      res.json({ ...result, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/assemble', async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        constituentAddresses?: string[];
        description?: string;
      };
      if (!body?.name || !Array.isArray(body.constituentAddresses) || body.constituentAddresses.length === 0) {
        res.status(400).json({ error: 'name and constituentAddresses[] are required' });
        return;
      }
      const result = await mounter.assembleCompositeService({
        name: body.name,
        constituentAddresses: body.constituentAddresses,
        description: body.description,
      });
      res.status(result.ok ? 200 : 400).json({ ...result, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/route', async (req, res) => {
    try {
      const body = req.body as { target?: string; payload?: unknown; sourceAddress?: string };
      if (!body || typeof body.target !== 'string' || !body.target.trim()) {
        res.status(400).json({ error: 'target ontological address or semantic query required' });
        return;
      }
      const result = await mounter.semanticRoute({
        target: body.target,
        payload: body.payload ?? {},
        sourceAddress: body.sourceAddress,
      });
      res.status(result.ok ? 200 : 404).json({ ...result, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/runtime/resolve', (req, res) => {
    const query = typeof req.query.address === 'string' ? req.query.address : '';
    if (!query.trim()) {
      res.status(400).json({ error: 'address query parameter required' });
      return;
    }
    const node = hypergraph.resolveAddress(query);
    if (!node) {
      res.status(404).json({ error: `Address '${query}' could not be resolved` });
      return;
    }
    res.json({
      resolved: node,
      parsed: parseOntologicalAddress(node.ontologicalAddress),
      connectedEdges: hypergraph.listEdges().filter((e) => e.participantAddresses.includes(node.ontologicalAddress)),
    });
  });

  app.post('/api/runtime/evolve', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { autoEvolve?: boolean };
      if (typeof body.autoEvolve === 'boolean') {
        evolution.setAutoEvolve(body.autoEvolve);
        res.json({ autoEvolveEnabled: evolution.isAutoEvolveEnabled(), overview: buildOverview() });
        return;
      }
      const cycleResult = await evolution.runEvolutionCycle();
      res.json({ ...cycleResult, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/runtime/verify-acceptance', async (_req, res) => {
    try {
      const suite = await evolution.runAcceptanceVerificationSuite();
      res.json({ ...suite, overview: buildOverview() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Gate A & Native Epistemic Audit
  app.get('/api/runtime/audit', (_req, res) => {
    res.json({
      llmInstalledOrEnabledInNativeRuntime: false,
      purity: verifyHostZeroLlmPurity(),
      donorRepos: PUBLIC_DONOR_AUDIT,
      epistemicLaws: EPISTEMIC_LAWS_LEDGER,
      dimensions: BLACK_BOOK_DIMENSIONS,
      creissels10SlotTemplate: CREISSELS_10_SLOT_TEMPLATE,
      centerAnchorsLedger: BODYGRAPH_CENTER_LEDGER,
      valencyExtensions: VALENCY_EXTENSION_TABLE,
    });
  });

  // Gate B: 4,331-check Movement Math + Creissels CRT + Non-Commutative + 5x5 Intersections
  app.post('/api/runtime/math-verify', (_req, res) => {
    const mathReport = runMovementMathVerificationSuite();
    const nonCommutative = verifyNonCommutativeComposition('reeb');
    const intersections25 = buildAll25Intersections();
    res.json({
      mathReport,
      nonCommutative,
      intersectionsCount: intersections25.length,
      sampleIntersections: intersections25.slice(0, 8),
    });
  });

  // Interactive Creissels 10-slot / CRT / Non-Commutative / 5x5 Analyzer
  app.post('/api/runtime/creissels/analyze', (req, res) => {
    const body = (req.body ?? {}) as {
      surfaceForm?: string;
      slot?: number;
      outerDim?: number;
      innerDim?: number;
      frameA?: number;
      frameB?: number;
      x?: number;
      designActive?: boolean;
      personalityActive?: boolean;
    };
    const surfaceForm = typeof body.surfaceForm === 'string' && body.surfaceForm.trim()
      ? body.surfaceForm.trim()
      : 'ha-ku-ta-i-reeb-es-an-a';
    const inverseAnalysis = analyzeVerbInverseMultiCandidate(surfaceForm);
    const slotVal =
      typeof body.slot === 'number' && Number.isInteger(body.slot) && body.slot >= -4 && body.slot <= 5
        ? body.slot
        : 0;
    const crtPair = encodeSignedZ10(slotVal);
    const decodedSlot = decodeSignedZ10(crtPair[0], crtPair[1]);
    const intersection = buildOrderedIntersection(body.outerDim ?? 0, body.innerDim ?? 3);
    const frameResult = designFrameTransform(body.frameA ?? 0, body.frameB ?? 3, body.x ?? 2);
    const gate16 = computeWheelProvenance(
      Boolean(body.designActive ?? true),
      Boolean(body.personalityActive ?? false)
    );

    res.json({
      surfaceForm,
      inverseAnalysis,
      signedCoordinate: {
        slot: slotVal,
        crtPair,
        decodedSlot,
        roundTripValid: decodedSlot === slotVal,
      },
      orderedIntersection: intersection,
      designCandidateFrameTransform: {
        fromFrameA: body.frameA ?? 0,
        toFrameB: body.frameB ?? 3,
        inputX: body.x ?? 2,
        transformedX: frameResult,
        status: 'candidate',
      },
      gate16Provenance: gate16,
      nonCommutativeWitness: verifyNonCommutativeComposition('reeb'),
    });
  });

  // Canonical 13-Part Generative Address System + 26-Position Chart Mesh Resolver
  app.post('/api/runtime/gas/resolve', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        name?: string;
        content?: string;
        executionSummary?: string;
        creatorA?: string;
        creatorB?: string;
        seedA?: string;
        seedB?: string;
        baseConvention?: '5-base' | '6-base';
        houseSideMode?: '12-house' | '8-house';
      };
      const settings = residency.getSettings();
      const resolved = resolveComputationalGasAddress({
        name: body.name?.trim() || 'automind-artifact',
        content: body.content ?? 'native-dimensional-host-check',
        executionSummary: body.executionSummary,
        baseConvention: body.baseConvention ?? settings.baseConvention,
        houseSideMode: body.houseSideMode ?? settings.houseSideMode,
      });
      const meshA = buildDeterministic26PositionMesh(body.creatorA || 'creator-self', body.seedA);
      const meshB = buildDeterministic26PositionMesh(body.creatorB || 'creator-partner', body.seedB);
      const comparison = compareChartPositionMeshes(meshA, meshB);

      res.json({
        gasAddress: resolved,
        meshA,
        meshB,
        chartComparison: comparison,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Same-Computer Interface View & Coordinate Settings
  app.get('/api/runtime/settings', (_req, res) => {
    res.json({ settings: residency.getSettings() });
  });

  app.post('/api/runtime/settings', (req, res) => {
    const body = (req.body ?? {}) as {
      activeInterfaceView?: 'os' | 'bodygraph' | 'notebook';
      baseConvention?: '5-base' | '6-base';
      houseSideMode?: '12-house' | '8-house';
      timeGateEnforced?: boolean;
    };
    const settings = residency.updateSettings(body);
    if (body.activeInterfaceView) {
      const mapSpace: Record<'os' | 'bodygraph' | 'notebook', string> = {
        os: 'sst-os',
        bodygraph: 'sst-bodygraph',
        notebook: 'sst-notebook',
      };
      phaseSpaces.enterNestedPhaseSpace({
        spaceId: mapSpace[settings.activeInterfaceView],
        stepNote: `Switched host computer interface view -> ${settings.activeInterfaceView}`,
      });
    }
    res.json({
      settings,
      phaseSpaces: phaseSpaces.listPhaseSpaces(),
    });
  });

  // Nested Semantic SpaceTime Phase Spaces
  app.get('/api/runtime/phase-spaces', (_req, res) => {
    res.json(phaseSpaces.listPhaseSpaces());
  });

  app.post('/api/runtime/phase-spaces/enter', (req, res) => {
    const body = (req.body ?? {}) as {
      spaceId?: string;
      ownerIdentity?: string;
      stepNote?: string;
    };
    if (!body.spaceId || !body.spaceId.trim()) {
      res.status(400).json({ error: 'spaceId is required' });
      return;
    }
    const result = phaseSpaces.enterNestedPhaseSpace({
      spaceId: body.spaceId.trim(),
      ownerIdentity: body.ownerIdentity,
      stepNote: body.stepNote,
    });
    res.json({
      ...result,
      phaseSpaces: phaseSpaces.listPhaseSpaces(),
    });
  });

  // Resonance-Network 13x2 Astronomical + Human Design Chart & Time-Gate Status
  app.get('/api/resonance/chart', (req, res) => {
    const settings = residency.getSettings();
    const atIso = typeof req.query.at === 'string' ? req.query.at : undefined;
    const at = atIso ? new Date(atIso) : new Date();
    const validDate = Number.isNaN(at.getTime()) ? new Date() : at;
    const chart = calculateResonanceChartAt(validDate, settings.baseConvention);
    res.json({ chart, baseConvention: settings.baseConvention });
  });

  app.post('/api/resonance/time-gate', (req, res) => {
    const body = (req.body ?? {}) as {
      authIdentity?: string;
      userGates?: number[];
      targetAppId?: string;
      timeGateEnforced?: boolean;
    };
    const settings = residency.getSettings();
    const gateStatus = evaluateResonanceTimeGate({
      authIdentity: body.authIdentity?.trim() || 'guest',
      userGates: Array.isArray(body.userGates) ? body.userGates.map(Number) : [41, 30, 16, 48],
      targetAppId: body.targetAppId?.trim() || 'res-resonance-network',
      timeGateEnforced:
        typeof body.timeGateEnforced === 'boolean' ? body.timeGateEnforced : settings.timeGateEnforced,
    });
    res.json({ gateStatus, settings });
  });

  // Gate F: Live Linux 256 MB Memory Accounting & Admission Check
  app.get('/api/runtime/memory', (_req, res) => {
    res.json(residency.getMemoryTelemetry());
  });

  app.post('/api/runtime/memory/admission-check', (req, res) => {
    const requestedMb = Number((req.body as { requestedMb?: number })?.requestedMb ?? 64);
    const bytes = Math.max(0, Math.round(requestedMb * 1024 * 1024));
    res.json({
      check: residency.checkAdmission(bytes),
      telemetry: residency.getMemoryTelemetry(),
    });
  });

  // Gate E: Real Resident Lifecycle (open / mutate / checkpoint / crash-sim / close / reopen)
  app.get('/api/runtime/residents', (_req, res) => {
    res.json({
      residents: residency.listResidents(),
      telemetry: residency.getMemoryTelemetry(),
    });
  });

  app.post('/api/runtime/residents/lifecycle', (req, res) => {
    const body = (req.body ?? {}) as {
      residentId?: string;
      action?: 'open' | 'mutate' | 'checkpoint' | 'simulate-interrupted-checkpoint' | 'close' | 'reopen';
      note?: string;
      viewUpdate?: { label?: string; scrollOffset?: number; filterKey?: string };
      requestedBufferBytes?: number;
    };
    if (!body.action) {
      res.status(400).json({ error: 'action is required' });
      return;
    }
    const result = residency.executeLifecycleStep({
      residentId: body.residentId,
      action: body.action,
      note: body.note,
      viewUpdate: body.viewUpdate,
      requestedBufferBytes: body.requestedBufferBytes,
    });
    res.status(result.ok ? 200 : 429).json(result);
  });

  app.get('/api/social/stream', (_req, res) => {
    res.json(socialBridge.getStream());
  });

  app.post('/api/social/resonate', (req, res) => {
    const body = req.body as { postId?: string };
    if (!body?.postId) {
      res.status(400).json({ error: 'postId required' });
      return;
    }
    socialBridge.resonatePost(body.postId);
    res.json(socialBridge.getStream());
  });

  app.post('/api/social/connect', (req, res) => {
    const body = req.body as { creatorUid?: string };
    if (!body?.creatorUid) {
      res.status(400).json({ error: 'creatorUid required' });
      return;
    }
    socialBridge.connectCreator(body.creatorUid);
    res.json(socialBridge.getStream());
  });

  app.post('/api/social/comment', (req, res) => {
    const body = req.body as {
      postId?: string;
      authorName?: string;
      primitiveApplied?: string;
      stepTitle?: string;
      formulaNote?: string;
    };
    if (!body?.postId || !body?.stepTitle || !body?.formulaNote) {
      res.status(400).json({ error: 'postId, stepTitle, and formulaNote required' });
      return;
    }
    socialBridge.addComment(body.postId, {
      authorName: body.authorName || 'Creator',
      primitiveApplied: (body.primitiveApplied || 'P2') as 'P1',
      stepTitle: body.stepTitle,
      formulaNote: body.formulaNote,
    });
    res.json(socialBridge.getStream());
  });

  // Deterministic Resonance & Position-Play Solver (Zero-LLM)
  app.post('/api/resonance/evaluate', async (req, res) => {
    try {
      const body = req.body as {
        problemText?: string;
        creatorVector?: number[];
        demandVector?: number[];
        synthesizeHelper?: boolean;
      };
      if (!body || typeof body.problemText !== 'string' || !body.problemText.trim()) {
        res.status(400).json({ error: 'problemText is required' });
        return;
      }
      const creatorVector = Array.isArray(body.creatorVector) && body.creatorVector.length === 8
        ? body.creatorVector.map(Number)
        : [0.55, 0.35, 0.3, 0.45, 0.35, 0.3, 0.25, 0.3];
      const demandVector = Array.isArray(body.demandVector) && body.demandVector.length === 8
        ? body.demandVector.map(Number)
        : inferDemandVectorFromText(body.problemText);
      const analysis = solvePositionRecursively(creatorVector, demandVector);

      let synthesizedPlan = null;
      if (body.synthesizeHelper) {
        synthesizedPlan = await synthesizer.planAndConstruct({
          objective: body.problemText,
          mountAsService: true,
        });
      }

      res.json({
        llmUsed: false,
        analysis,
        synthesizedPlan: synthesizedPlan?.plan ?? null,
        mountedEndpoint: synthesizedPlan?.plan?.mountedEndpoint ?? null,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/resonance/register-creator', (req, res) => {
    try {
      const body = req.body as {
        uid?: string;
        handle?: string;
        primaryPrimitive?: string;
      };
      if (!body?.handle) {
        res.status(400).json({ error: 'handle is required' });
        return;
      }
      const node = hypergraph.registerConstituent({
        name: `creator-${body.handle}`,
        identity: {
          intrinsicKind: 'service',
          rootSignature: `creator:${body.uid ?? body.handle}`,
          baseTypeSignature: { input: '8d-position-vector', output: 'resonance-coupling' },
        },
        locus: 'pa-mount',
        extensions: ['an', 'is'],
        executable: false,
        properties: {
          handle: body.handle,
          primaryPrimitive: body.primaryPrimitive ?? 'P1',
        },
      });
      res.json({ ontologicalAddress: node.ontologicalAddress });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Live mounted microservice execution routes
  app.all('/api/mounted/:slug', async (req, res) => {
    try {
      const payload = req.method === 'GET' ? req.query : req.body;
      const result = await mounter.invokeMountedService(req.params.slug, payload);
      res.status(result.status).json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Mwendo Symbolic Runtime listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
