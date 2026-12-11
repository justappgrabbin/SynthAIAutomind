import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  CloudUpload,
  Compass,
  Link2,
  LockKeyhole,
  MessageCircle,
  Play,
  Power,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { createDriveFile, type DriveFileItem } from '../lib/drive';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  GOVERNING_PRIMES,
  computeResonanceBetweenCreators,
  inferDemandVectorFromText,
  normalizeVector8,
  solvePositionRecursively,
} from '../lib/primitives';
import type { ActiveTab } from '../App';
import type {
  CreatorProfileDoc,
  HostSettings,
  PrimitiveId,
  ResidentRecord,
  ResonanceLinkDoc,
  ResonancePostDoc,
  ResonanceTimeGateStatus,
  RuntimeOverviewSnapshot,
  SolutionStepDoc,
} from '../types/runtime';

interface RuntimeSocialCreator {
  uid: string;
  displayName: string;
  handle: string;
  craft: string;
  avatarUrl: string;
  primaryPrimitive: PrimitiveId;
  positionVector: number[];
  ontologicalAddress: string;
  bio: string;
  resonanceScore: number;
}

interface RuntimeSocialComment {
  id: string;
  authorName: string;
  primitiveApplied: PrimitiveId;
  stepTitle: string;
  formulaNote: string;
  createdAt: string;
}

interface RuntimeSocialPost {
  id: string;
  source: 'runtime';
  authorUid: string;
  authorName: string;
  authorHandle: string;
  authorAvatarUrl: string;
  authorPrimaryPrimitive: PrimitiveId;
  kind: 'problem' | 'creation' | 'breakthrough';
  title: string;
  summary: string;
  demandVector: number[];
  targetPrimitive: PrimitiveId;
  mountedEndpoint?: string;
  mountedSlug?: string;
  ontologicalAddress: string;
  status: 'open' | 'solved';
  resonanceCount: number;
  comments: RuntimeSocialComment[];
  createdAt: string;
}

interface UnifiedPost {
  id: string;
  source: 'firestore' | 'runtime';
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatarUrl?: string;
  authorPrimaryPrimitive: PrimitiveId;
  kind: 'problem' | 'creation' | 'breakthrough';
  title: string;
  summary: string;
  demandVector: number[];
  targetPrimitive: PrimitiveId;
  status: 'open' | 'solved';
  resonanceCount: number;
  solutionCount: number;
  driveFileId?: string;
  driveFileName?: string;
  mountedEndpoint?: string;
  mountedSlug?: string;
  ontologicalAddress?: string;
  runtimeComments?: RuntimeSocialComment[];
  rawFirestore?: ResonancePostDoc;
}

interface SocialNetworkViewProps {
  user: User | null;
  profile: CreatorProfileDoc | null;
  accessToken: string | null;
  driveFiles: DriveFileItem[];
  overview: RuntimeOverviewSnapshot | null;
  evolving: boolean;
  settings: HostSettings;
  onRunEvolution: () => void;
  onRuntimeMutated: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onSaveProfile: (patch: {
    displayName: string;
    handle: string;
    craft: string;
    bio: string;
    primaryPrimitive: PrimitiveId;
    positionVector: number[];
  }) => Promise<void>;
  onRequireSignIn: () => void;
  onOpenDriveVault: () => void;
}

const DEFAULT_VECTOR = [0.62, 0.34, 0.28, 0.45, 0.31, 0.25, 0.22, 0.26];

export default function SocialNetworkView({
  user,
  profile,
  accessToken,
  driveFiles,
  overview,
  evolving,
  settings,
  onRunEvolution,
  onRuntimeMutated,
  onNavigateTab,
  onSaveProfile,
  onRequireSignIn,
  onOpenDriveVault,
}: SocialNetworkViewProps) {
  const userUid = user?.uid ?? null;

  // Backend runtime social bridge state
  const [runtimeCreators, setRuntimeCreators] = useState<RuntimeSocialCreator[]>([]);
  const [runtimePosts, setRuntimePosts] = useState<RuntimeSocialPost[]>([]);
  const [runtimeConnectedIds, setRuntimeConnectedIds] = useState<string[]>([]);

  // Firestore live social state
  const [firestorePosts, setFirestorePosts] = useState<ResonancePostDoc[]>([]);
  const [firestoreCreators, setFirestoreCreators] = useState<CreatorProfileDoc[]>([]);
  const [firestoreLinks, setFirestoreLinks] = useState<ResonanceLinkDoc[]>([]);
  const [solutionsByPost, setSolutionsByPost] = useState<Record<string, SolutionStepDoc[]>>({});

  // Feed filters & composer
  const [feedFilter, setFeedFilter] = useState<'all' | 'problem' | 'creation' | 'breakthrough'>('all');
  const [creatorFilterUid, setCreatorFilterUid] = useState<string | null>(null);
  const [postKind, setPostKind] = useState<'problem' | 'creation' | 'breakthrough'>('problem');
  const [postTitle, setPostTitle] = useState('');
  const [postSummary, setPostSummary] = useState('');
  const [attachedDriveId, setAttachedDriveId] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Expanded drawers inside feed posts
  const [openThreadPostId, setOpenThreadPostId] = useState<string | null>(null);
  const [openMathPostId, setOpenMathPostId] = useState<string | null>(null);
  const [stepTitle, setStepTitle] = useState('');
  const [formulaNote, setFormulaNote] = useState('');
  const [primitiveApplied, setPrimitiveApplied] = useState<PrimitiveId>('P2');
  const [submittingStep, setSubmittingStep] = useState(false);

  // Live mounted execution output inside social cards
  const [liveOutputs, setLiveOutputs] = useState<Record<string, string>>({});
  const [synthesizingForPost, setSynthesizingForPost] = useState<string | null>(null);

  // Position editor modal
  const [editingPosition, setEditingPosition] = useState(false);
  const [rawWeights, setRawWeights] = useState<number[]>(profile?.positionVector ?? DEFAULT_VECTOR);
  const [editDisplayName, setEditDisplayName] = useState(profile?.displayName ?? '');
  const [editHandle, setEditHandle] = useState(profile?.handle ?? '');
  const [editCraft, setEditCraft] = useState(profile?.craft ?? 'Systems & Media Creator');
  const [editBio, setEditBio] = useState(profile?.bio ?? '');
  const [savingPosition, setSavingPosition] = useState(false);

  // Drive export confirmation modal
  const [pendingDriveExport, setPendingDriveExport] = useState<UnifiedPost | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Resident App RAM state + 13x2 Astronomical Resonance Time-Gate inside AutoMind Host
  const [appResident, setAppResident] = useState<ResidentRecord | null>(null);
  const [timeGate, setTimeGate] = useState<ResonanceTimeGateStatus | null>(null);
  const [residentBusy, setResidentBusy] = useState(false);

  useEffect(() => {
    if (profile) {
      setRawWeights(profile.positionVector);
      setEditDisplayName(profile.displayName);
      setEditHandle(profile.handle);
      setEditCraft(profile.craft);
      setEditBio(profile.bio);
    }
  }, [profile]);

  const myVector = useMemo(() => normalizeVector8(rawWeights), [rawWeights]);
  const myPrimaryIdx = useMemo(() => {
    let best = 0;
    for (let i = 1; i < 8; i++) {
      if (myVector[i] > myVector[best]) best = i;
    }
    return best;
  }, [myVector]);
  const myPrimaryPrimitive = GOVERNING_PRIMES[myPrimaryIdx];

  const loadHostResonanceStatus = useCallback(async () => {
    try {
      const [resRes, gateRes] = await Promise.all([
        fetch('/api/runtime/residents'),
        fetch('/api/resonance/time-gate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            authIdentity: profile?.handle ?? userUid ?? 'guest',
            userGates: [41, 30, 16, 48, 1],
            targetAppId: 'res-resonance-network',
            timeGateEnforced: settings.timeGateEnforced,
          }),
        }),
      ]);
      if (resRes.ok) {
        const d = (await resRes.json()) as { residents?: ResidentRecord[] };
        const found = (d.residents ?? []).find((r) => r.id === 'res-resonance-network') ?? null;
        setAppResident(found);
      }
      if (gateRes.ok) {
        const g = (await gateRes.json()) as { gateStatus?: ResonanceTimeGateStatus };
        setTimeGate(g.gateStatus ?? null);
      }
    } catch {
      // Ignore
    }
  }, [profile?.handle, userUid, settings.timeGateEnforced]);

  const handleToggleResidentMemory = async (action: 'close' | 'reopen') => {
    setResidentBusy(true);
    try {
      const res = await fetch('/api/runtime/residents/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ residentId: 'res-resonance-network', action }),
      });
      if (res.ok) {
        const data = await res.json();
        setToast(data.message ?? null);
        await loadHostResonanceStatus();
      }
    } finally {
      setResidentBusy(false);
    }
  };

  const loadRuntimeSocial = useCallback(async () => {
    try {
      const res = await fetch('/api/social/stream');
      if (res.ok) {
        const data = (await res.json()) as {
          creators: RuntimeSocialCreator[];
          posts: RuntimeSocialPost[];
          connectedCreatorIds: string[];
        };
        setRuntimeCreators(data.creators ?? []);
        setRuntimePosts(data.posts ?? []);
        setRuntimeConnectedIds(data.connectedCreatorIds ?? []);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void loadRuntimeSocial();
    void loadHostResonanceStatus();
  }, [loadRuntimeSocial, loadHostResonanceStatus]);

  // Firestore listeners (gated on signed-in user)
  useEffect(() => {
    if (!userUid) {
      setFirestorePosts([]);
      setFirestoreCreators([]);
      setFirestoreLinks([]);
      return;
    }
    const postsQ = query(
      collection(db, 'resonance_posts'),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsubPosts = onSnapshot(
      postsQ,
      (snap) => {
        setFirestorePosts(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ResonancePostDoc, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'resonance_posts')
    );

    const creatorsQ = query(
      collection(db, 'creators'),
      where('visibility', '==', 'public'),
      orderBy('resonanceScore', 'desc'),
      limit(30)
    );
    const unsubCreators = onSnapshot(
      creatorsQ,
      (snap) => {
        setFirestoreCreators(snap.docs.map((d) => d.data() as CreatorProfileDoc));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'creators')
    );

    const linksQ = query(
      collection(db, 'resonance_links'),
      where('fromUid', '==', userUid),
      limit(40)
    );
    const unsubLinks = onSnapshot(
      linksQ,
      (snap) => {
        setFirestoreLinks(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ResonanceLinkDoc, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'resonance_links')
    );

    return () => {
      unsubPosts();
      unsubCreators();
      unsubLinks();
    };
  }, [userUid]);

  // Subscribe to solutions when opening a Firestore post thread
  useEffect(() => {
    if (!userUid || !openThreadPostId || openThreadPostId.startsWith('rt-')) return;
    const q = query(
      collection(db, 'resonance_posts', openThreadPostId, 'solutions'),
      where('postId', '==', openThreadPostId),
      orderBy('createdAt', 'asc'),
      limit(25)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSolutionsByPost((prev) => ({
          ...prev,
          [openThreadPostId]: snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SolutionStepDoc, 'id'>),
          })),
        }));
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `resonance_posts/${openThreadPostId}/solutions`)
    );
    return unsub;
  }, [userUid, openThreadPostId]);

  const composerDemand = useMemo(
    () => inferDemandVectorFromText(`${postTitle} ${postSummary}`),
    [postTitle, postSummary]
  );
  const composerPrimaryIdx = useMemo(() => {
    let best = 0;
    for (let i = 1; i < 8; i++) {
      if (composerDemand[i] > composerDemand[best]) best = i;
    }
    return best;
  }, [composerDemand]);

  const unifiedCreators = useMemo(() => {
    const fsCreators = firestoreCreators.map((c) => ({
      uid: c.uid,
      displayName: c.displayName,
      handle: c.handle,
      craft: c.craft,
      avatarUrl: '',
      primaryPrimitive: c.primaryPrimitive,
      positionVector: c.positionVector,
      ontologicalAddress: c.ontologicalAddress,
      bio: c.bio,
      resonanceScore: c.resonanceScore,
      source: 'firestore' as const,
    }));
    const rtCreators = runtimeCreators.map((c) => ({
      ...c,
      source: 'runtime' as const,
    }));
    const combined = [...fsCreators, ...rtCreators];
    return combined.map((c) => ({
      creator: c,
      metrics: computeResonanceBetweenCreators(myVector, c.positionVector),
    }));
  }, [firestoreCreators, runtimeCreators, myVector]);

  const unifiedPosts = useMemo<UnifiedPost[]>(() => {
    const fromFirestore: UnifiedPost[] = firestorePosts.map((p) => {
      const matchedCreator = firestoreCreators.find((c) => c.uid === p.authorId);
      return {
        id: p.id,
        source: 'firestore',
        authorId: p.authorId,
        authorName: p.authorName,
        authorHandle: matchedCreator?.handle ?? p.authorName.toLowerCase().replace(/\s+/g, '-'),
        authorPrimaryPrimitive: p.authorPrimaryPrimitive,
        kind: p.kind,
        title: p.title,
        summary: p.summary,
        demandVector: p.demandVector,
        targetPrimitive: p.targetPrimitive,
        status: p.status,
        resonanceCount: p.resonanceCount,
        solutionCount: p.solutionCount,
        driveFileId: p.driveFileId,
        driveFileName: p.driveFileName,
        rawFirestore: p,
      };
    });

    const fromRuntime: UnifiedPost[] = runtimePosts.map((p) => ({
      id: p.id,
      source: 'runtime',
      authorId: p.authorUid,
      authorName: p.authorName,
      authorHandle: p.authorHandle,
      authorAvatarUrl: p.authorAvatarUrl,
      authorPrimaryPrimitive: p.authorPrimaryPrimitive,
      kind: p.kind,
      title: p.title,
      summary: p.summary,
      demandVector: p.demandVector,
      targetPrimitive: p.targetPrimitive,
      status: p.status,
      resonanceCount: p.resonanceCount,
      solutionCount: p.comments.length,
      mountedEndpoint: p.mountedEndpoint,
      mountedSlug: p.mountedSlug,
      ontologicalAddress: p.ontologicalAddress,
      runtimeComments: p.comments,
    }));

    return [...fromFirestore, ...fromRuntime].filter((post) => {
      if (feedFilter !== 'all' && post.kind !== feedFilter) return false;
      if (creatorFilterUid && post.authorId !== creatorFilterUid) return false;
      return true;
    });
  }, [firestorePosts, firestoreCreators, runtimePosts, feedFilter, creatorFilterUid]);

  // Mini 8-axis SVG radar points for left sidebar profile card
  const miniRadarPoly = useMemo(() => {
    const cx = 64;
    const cy = 64;
    const rMax = 48;
    return myVector
      .map((val, idx) => {
        const angle = (Math.PI * 2 * idx) / 8 - Math.PI / 2;
        const r = Math.max(8, Math.min(1, val) * rMax);
        return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
      })
      .join(' ');
  }, [myVector]);

  async function handlePublishPost(e: React.FormEvent) {
    e.preventDefault();
    if (!userUid || !profile) {
      onRequireSignIn();
      return;
    }
    if (postTitle.trim().length < 3 || postSummary.trim().length < 3) return;
    setPublishing(true);
    try {
      const targetPrimitive = GOVERNING_PRIMES[composerPrimaryIdx].code as PrimitiveId;
      const driveMatch = driveFiles.find((f) => f.id === attachedDriveId);
      const postRef = doc(collection(db, 'resonance_posts'));
      const batch = writeBatch(db);
      const payload: Record<string, unknown> = {
        authorId: userUid,
        authorName: profile.displayName,
        authorPrimaryPrimitive: profile.primaryPrimitive,
        kind: postKind,
        title: postTitle.trim().slice(0, 140),
        summary: postSummary.trim().slice(0, 1200),
        demandVector: composerDemand,
        targetPrimitive,
        visibility: 'public',
        status: 'open',
        resonanceCount: 0,
        solutionCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (driveMatch) {
        payload.driveFileId = driveMatch.id;
        payload.driveFileName = driveMatch.name;
      }
      batch.set(postRef, payload);
      await batch.commit();
      setPostTitle('');
      setPostSummary('');
      setAttachedDriveId('');
      setToast('Published to Resonance Feed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'resonance_posts');
    } finally {
      setPublishing(false);
    }
  }

  async function handleResonatePost(post: UnifiedPost) {
    if (post.source === 'runtime') {
      const res = await fetch('/api/social/resonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post.id }),
      });
      if (res.ok) {
        const data = await res.json();
        setRuntimePosts(data.posts ?? []);
      }
      return;
    }
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    try {
      await updateDoc(doc(db, 'resonance_posts', post.id), {
        resonanceCount: post.resonanceCount + 1,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `resonance_posts/${post.id}`);
    }
  }

  async function handleConnectCreator(target: typeof unifiedCreators[number]['creator'], metrics: typeof unifiedCreators[number]['metrics']) {
    if (target.source === 'runtime') {
      const res = await fetch('/api/social/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ creatorUid: target.uid }),
      });
      if (res.ok) {
        const data = await res.json();
        setRuntimeConnectedIds(data.connectedCreatorIds ?? []);
      }
      return;
    }
    if (!userUid || target.uid === userUid) {
      if (!userUid) onRequireSignIn();
      return;
    }
    try {
      const linkId = `${userUid}_${target.uid}`.slice(0, 120);
      const batch = writeBatch(db);
      batch.set(doc(db, 'resonance_links', linkId), {
        fromUid: userUid,
        toUid: target.uid,
        toName: target.displayName,
        resonanceScore: metrics.cosineResonance,
        complementarityScore: metrics.complementarity,
        sharedPrimitive: metrics.sharedStrongestPrimitive.code,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'creators', target.uid), {
        resonanceScore: target.resonanceScore + 1,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'resonance_links');
    }
  }

  async function handleSubmitSolutionStep(post: UnifiedPost, e: React.FormEvent) {
    e.preventDefault();
    if (stepTitle.trim().length < 3 || formulaNote.trim().length < 3) return;
    setSubmittingStep(true);
    try {
      if (post.source === 'runtime') {
        const res = await fetch('/api/social/comment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: post.id,
            authorName: profile?.displayName ?? user?.displayName ?? 'Creator',
            primitiveApplied,
            stepTitle: stepTitle.trim(),
            formulaNote: formulaNote.trim(),
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setRuntimePosts(data.posts ?? []);
        }
      } else if (userUid && profile && post.rawFirestore) {
        const analysis = solvePositionRecursively(myVector, post.demandVector);
        const matchedStep = analysis.recursiveTrajectory.find(
          (s) => s.primitive.code === primitiveApplied
        );
        const batch = writeBatch(db);
        const solRef = doc(collection(db, 'resonance_posts', post.id, 'solutions'));
        batch.set(solRef, {
          postId: post.id,
          authorId: userUid,
          authorName: profile.displayName,
          primitiveApplied,
          stepTitle: stepTitle.trim().slice(0, 140),
          formulaNote: formulaNote.trim().slice(0, 800),
          residualDelta: matchedStep?.leverageGain ?? 0.12,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'resonance_posts', post.id), {
          solutionCount: post.solutionCount + 1,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        onRequireSignIn();
        return;
      }
      setStepTitle('');
      setFormulaNote('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `resonance_posts/${post.id}/solutions`);
    } finally {
      setSubmittingStep(false);
    }
  }

  async function handleInvokeMountedFromPost(post: UnifiedPost) {
    if (!post.mountedEndpoint) return;
    const res = await fetch(post.mountedEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          { node: 'creator-stream', value: 24, latency_ms: 30, price_cents: 2500, qty: 2 },
          { node: 'edge-route', value: 58, latency_ms: 92, price_cents: 1500, qty: 1 },
        ],
      }),
    });
    const data = await res.json();
    setLiveOutputs((prev) => ({
      ...prev,
      [post.id]: JSON.stringify(data.output ?? data, null, 2),
    }));
  }

  async function handleSynthesizeHelperForPost(post: UnifiedPost) {
    setSynthesizingForPost(post.id);
    try {
      const res = await fetch('/api/resonance/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemText: `${post.title} ${post.summary}`,
          creatorVector: myVector,
          demandVector: post.demandVector,
          synthesizeHelper: true,
        }),
      });
      const data = await res.json();
      if (data.mountedEndpoint) {
        setToast(`Compiled & mounted live helper at ${data.mountedEndpoint} (zero LLM)`);
        await loadRuntimeSocial();
        onRuntimeMutated();
      }
    } finally {
      setSynthesizingForPost(null);
    }
  }

  async function confirmSaveBlueprintToDrive() {
    if (!pendingDriveExport || !accessToken) return;
    const analysis = solvePositionRecursively(myVector, pendingDriveExport.demandVector);
    const md = [
      `# ${pendingDriveExport.title}`,
      `Creator: ${pendingDriveExport.authorName} (${pendingDriveExport.authorPrimaryPrimitive})`,
      `Solvability: ${Math.round(analysis.solvabilityScore * 100)}%`,
      '',
      pendingDriveExport.summary,
      '',
      '## Position-Play Guidance',
      analysis.nextImmediateAction,
      '',
      '## Recursive Convergence Steps',
      ...analysis.recursiveTrajectory.map(
        (s) => `- Step ${s.step} (${s.primitive.code}): ${s.actionTitle} | ${s.formulaUpdate}`
      ),
    ].join('\n');

    const created = await createDriveFile(accessToken, {
      name: `resonance-${pendingDriveExport.id.slice(0, 10)}.md`,
      content: md,
      mimeType: 'text/markdown',
    });
    setToast(`Saved "${created.name}" to Google Drive.`);
    setPendingDriveExport(null);
  }

  async function handleSaveMyPosition(e: React.FormEvent) {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setSavingPosition(true);
    try {
      const cleanHandle =
        (editHandle || editDisplayName || 'creator')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32) || 'creator';
      await onSaveProfile({
        displayName: editDisplayName.trim() || 'Creator',
        handle: cleanHandle,
        craft: editCraft.trim() || 'Creator',
        bio: editBio.trim(),
        primaryPrimitive: myPrimaryPrimitive.code as PrimitiveId,
        positionVector: myVector,
      });
      setEditingPosition(false);
      setToast(`Updated your position to ${myPrimaryPrimitive.code} (${myPrimaryPrimitive.positionRole}).`);
    } finally {
      setSavingPosition(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* AutoMind Resident Program Bar + 13x2 Transit Time-Gate */}
      <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[#F3EEF9]">Resonance Network (Resident App Inside AutoMind Host)</span>
            <span className={`font-mono ${appResident?.inMemoryResident ? 'text-[#34D399]' : 'text-[#7E6C99]'}`}>
              {appResident?.inMemoryResident
                ? `In RAM (${Math.round((appResident.activeBufferBytes || 0) / 1024)} KiB)`
                : 'Unloaded (Checkpointed on Disk)'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#B8A8CF]">
            <LockKeyhole className="w-3.5 h-3.5 text-[#C77DFF] shrink-0" />
            <span className="break-words">
              13×2 Transit Sun Gate {timeGate?.currentTransitSunGate ?? '—'} · Earth Gate {timeGate?.currentTransitEarthGate ?? '—'} · Coherence{' '}
              {timeGate ? `${(timeGate.transitCoherence * 100).toFixed(1)}%` : '—'}
            </span>
            <span className={timeGate?.accessGrantedByResonance ? 'text-[#34D399]' : 'text-amber-300'}>
              [{timeGate?.timeGateEnforced ? 'Time-Gate Enforced' : 'Advisory'} · Auth {userUid ? 'Signed In' : 'Guest'}]
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
          {appResident?.inMemoryResident ? (
            <button
              type="button"
              disabled={residentBusy}
              onClick={() => void handleToggleResidentMemory('close')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-amber-200 bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded-md"
            >
              <Power className="w-3.5 h-3.5" />
              Unload RAM
            </button>
          ) : (
            <button
              type="button"
              disabled={residentBusy}
              onClick={() => void handleToggleResidentMemory('reopen')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded-md"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reconstruct RAM
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigateTab('host')}
            className="inline-flex items-center justify-center px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#B8A8CF] hover:text-[#F3EEF9] bg-[#161221] border border-[#2D2240] rounded-xl sm:rounded-md"
          >
            Host OS
          </button>
        </div>
      </div>

      {toast && (
        <div className="p-3 text-xs font-mono bg-emerald-950/60 border border-emerald-800/70 text-[#34D399] rounded-md flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Column Social Network Grid (Feed First on Mobile, 3-Column on Desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* LEFT COLUMN (2nd on mobile, 1st on desktop): Creator Profile Card & Position Compass */}
        <aside className="order-2 lg:order-1 lg:col-span-3 space-y-4 sm:space-y-5 lg:sticky lg:top-24 min-w-0">
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-3.5">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={profile?.displayName ?? user.displayName ?? 'Creator'}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover border border-[#2D2240] shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-[#7B2CBF] text-[#F3EEF9] flex items-center justify-center font-semibold text-base shrink-0">
                  {(profile?.displayName ?? user?.displayName ?? 'C').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#F3EEF9] truncate">
                  {profile?.displayName ?? user?.displayName ?? 'Guest Creator'}
                </div>
                <div className="text-xs font-mono text-[#9E8BB8] truncate">
                  @{profile?.handle ?? 'uncalibrated'} · {myPrimaryPrimitive.code}
                </div>
              </div>
            </div>

            <div className="text-xs text-[#B8A8CF] leading-relaxed">
              {profile?.bio ?? 'Calibrate your 8 governing primitives to discover resonant creators and solve problems in front of you.'}
            </div>

            {/* Mini 8-Axis Position Radar */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#2D2240]">
              <svg viewBox="0 0 128 128" className="w-24 h-24 shrink-0">
                <circle cx="64" cy="64" r="48" fill="none" stroke="#2D2240" strokeWidth="1" />
                <circle cx="64" cy="64" r="24" fill="none" stroke="#2D2240" strokeWidth="1" />
                <polygon
                  points={miniRadarPoly}
                  fill="rgba(157, 78, 221, 0.28)"
                  stroke="#C77DFF"
                  strokeWidth="1.5"
                />
              </svg>
              <div className="text-xs space-y-1 flex-1 min-w-0">
                <div className="font-semibold text-[#F3EEF9]">
                  {myPrimaryPrimitive.positionRole}
                </div>
                <div className="text-[#9E8BB8] truncate">{myPrimaryPrimitive.name}</div>
                <div className="font-mono text-[#B8A8CF] tabular-nums">
                  {profile?.resonanceScore ?? 0} resonance · {firestoreLinks.length + runtimeConnectedIds.length} links
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setEditingPosition((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded-md transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {editingPosition ? 'Close Position Calibrator' : 'Calibrate My Position (8 Primitives)'}
            </button>

            {editingPosition && (
              <form onSubmit={handleSaveMyPosition} className="pt-3 border-t border-[#2D2240] space-y-3">
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {GOVERNING_PRIMES.map((p, idx) => (
                    <div key={p.code} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-medium text-[#E5DAF5]">
                          {p.code} · {p.positionRole}
                        </span>
                        <span className="font-mono tabular-nums text-[#9E8BB8]">
                          {myVector[idx].toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={rawWeights[idx] ?? 0.3}
                        onChange={(e) => {
                          const next = [...rawWeights];
                          next[idx] = Number(e.target.value);
                          setRawWeights(next);
                        }}
                        className="w-full h-7 accent-[#C77DFF] cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
                {userUid && (
                  <>
                    <input
                      type="text"
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      placeholder="Display Name"
                      className="w-full px-3 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded"
                    />
                    <input
                      type="text"
                      value={editCraft}
                      onChange={(e) => setEditCraft(e.target.value)}
                      placeholder="Primary Craft"
                      className="w-full px-3 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded"
                    />
                  </>
                )}
                <button
                  type="submit"
                  disabled={savingPosition}
                  className="w-full px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded-md"
                >
                  {userUid ? (savingPosition ? 'Saving...' : 'Save Position to Profile') : 'Sign in to Save Position'}
                </button>
              </form>
            )}
          </div>

          {/* Left Quick Stream Filter */}
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-3 grid grid-cols-2 lg:grid-cols-1 gap-1.5 lg:gap-1 text-xs font-medium">
            {([
              { id: 'all', label: 'All Signals' },
              { id: 'problem', label: 'Open Problems' },
              { id: 'creation', label: 'Live Creations' },
              { id: 'breakthrough', label: 'Breakthroughs' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFeedFilter(item.id);
                  setCreatorFilterUid(null);
                }}
                className={`w-full text-center lg:text-left px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl sm:rounded-md transition-colors ${
                  feedFilter === item.id && !creatorFilterUid
                    ? 'bg-[#7B2CBF]/25 text-[#E0AAFF] font-semibold border border-[#9D4EDD]/60'
                    : 'text-[#B8A8CF] hover:bg-[#161221] border border-transparent'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </aside>

        {/* CENTER COLUMN (1st on mobile, 2nd on desktop): Active Creators Strip + Social Post Composer + Feed */}
        <section className="order-1 lg:order-2 lg:col-span-6 space-y-4 sm:space-y-5 min-w-0">
          {/* Active Creators Avatar Strip */}
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-3.5 sm:p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-[#E5DAF5]">
                Resonant Creators Active Now
              </span>
              {creatorFilterUid && (
                <button
                  type="button"
                  onClick={() => setCreatorFilterUid(null)}
                  className="text-xs text-[#C77DFF] hover:underline"
                >
                  Show all creators
                </button>
              )}
            </div>
            <div className="flex items-center gap-4 overflow-x-auto pb-1">
              {unifiedCreators.map(({ creator, metrics }) => {
                const selected = creatorFilterUid === creator.uid;
                return (
                  <button
                    key={creator.uid}
                    type="button"
                    onClick={() =>
                      setCreatorFilterUid(selected ? null : creator.uid)
                    }
                    className="flex flex-col items-center gap-1.5 shrink-0 group"
                  >
                    <div
                      className={`p-0.5 rounded-full border-2 transition-colors ${
                        selected ? 'border-[#C77DFF]' : 'border-emerald-500/70 group-hover:border-[#C77DFF]'
                      }`}
                    >
                      {creator.avatarUrl ? (
                        <img
                          src={creator.avatarUrl}
                          alt={creator.displayName}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-[#161221] text-[#F3EEF9] flex items-center justify-center font-semibold text-sm">
                          {creator.displayName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-[#E5DAF5] max-w-16 truncate">
                      {creator.displayName.split(' ')[0]}
                    </div>
                    <div className="text-[10px] font-mono text-[#9E8BB8] tabular-nums">
                      {creator.primaryPrimitive} · {Math.round(metrics.cosineResonance * 100)}%
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Social Post Composer */}
          <form
            onSubmit={handlePublishPost}
            className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt="You"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-[#2D2240]"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#7B2CBF] text-[#F3EEF9] flex items-center justify-center text-xs font-semibold">
                    {(profile?.displayName ?? 'C').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <span className="text-xs font-medium text-[#B8A8CF]">
                  Share a creation, open problem, or breakthrough
                </span>
              </div>

              <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md">
                {(['problem', 'creation', 'breakthrough'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPostKind(k)}
                    className={`px-2.5 py-2 sm:py-1 min-h-[38px] sm:min-h-0 text-xs font-medium rounded-lg sm:rounded capitalize whitespace-nowrap shrink-0 text-center ${
                      postKind === k ? 'bg-[#161221] text-[#F3EEF9]' : 'text-[#9E8BB8] hover:text-[#E5DAF5]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              value={postTitle}
              onChange={(e) => setPostTitle(e.target.value)}
              placeholder="Headline (e.g. Need a P6 Validator for creator revenue split math)"
              className="w-full px-3.5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-base sm:text-sm bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
            />
            <textarea
              rows={2}
              value={postSummary}
              onChange={(e) => setPostSummary(e.target.value)}
              placeholder="What is in front of you right now? Describe your craft, constraint, or breakthrough..."
              className="w-full px-3.5 py-2.5 sm:py-2 text-base sm:text-sm bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded-md focus:outline-none focus:ring-2 focus:ring-[#9D4EDD]"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#9E8BB8]">
                <span className="font-mono">
                  Maps to {GOVERNING_PRIMES[composerPrimaryIdx].code} · {GOVERNING_PRIMES[composerPrimaryIdx].positionRole}
                </span>
                {accessToken && driveFiles.length > 0 && (
                  <select
                    value={attachedDriveId}
                    onChange={(e) => setAttachedDriveId(e.target.value)}
                    className="px-2.5 py-2 sm:py-1 min-h-[44px] sm:min-h-0 text-xs bg-[#09070F] text-[#E5DAF5] border border-[#2D2240] rounded-xl sm:rounded max-w-44"
                  >
                    <option value="">Attach Drive file...</option>
                    {driveFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="submit"
                disabled={publishing}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {userUid ? (publishing ? 'Posting...' : 'Post to Feed') : 'Sign in to Post'}
              </button>
            </div>
          </form>

          {/* Social Stream Feed */}
          <div className="space-y-4">
            {unifiedPosts.map((post) => {
              const alignment = computeResonanceBetweenCreators(
                myVector,
                post.demandVector,
                post.demandVector
              );
              const analysis = solvePositionRecursively(myVector, post.demandVector);
              const isThreadOpen = openThreadPostId === post.id;
              const isMathOpen = openMathPostId === post.id;
              const threadItems =
                post.source === 'runtime'
                  ? post.runtimeComments ?? []
                  : solutionsByPost[post.id] ?? [];

              return (
                <article
                  key={post.id}
                  className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-3.5"
                >
                  {/* Author Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {post.authorAvatarUrl ? (
                        <img
                          src={post.authorAvatarUrl}
                          alt={post.authorName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-[#2D2240] shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#161221] text-[#F3EEF9] border border-[#2D2240] flex items-center justify-center text-sm font-semibold shrink-0">
                          {post.authorName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm">
                          <span className="font-semibold text-[#F3EEF9]">{post.authorName}</span>
                          <span className="text-xs font-mono text-[#9E8BB8]">@{post.authorHandle}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9E8BB8]">
                          <span className="font-mono">{post.authorPrimaryPrimitive}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{post.kind}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              post.status === 'solved'
                                ? 'text-emerald-400 font-medium'
                                : 'text-[#C77DFF] font-medium'
                            }
                          >
                            {post.status === 'solved' ? 'Solved' : 'Open'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono text-xs tabular-nums shrink-0">
                      <div className="text-[#C77DFF] font-semibold">
                        {Math.round(alignment.cosineResonance * 100)}% resonance
                      </div>
                      <div className="text-[#9E8BB8]">Target {post.targetPrimitive}</div>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="space-y-1.5">
                    <h3 className="text-base font-semibold text-[#F3EEF9]">{post.title}</h3>
                    <p className="text-sm text-[#B8A8CF] leading-relaxed">{post.summary}</p>
                  </div>

                  {/* Embedded Drive or Live Runtime Module Artifact */}
                  {post.driveFileName && (
                    <div className="p-3 bg-[#09070F] border border-[#2D2240] rounded-md flex items-center justify-between text-xs">
                      <span className="font-mono text-[#B8A8CF]">Google Drive: {post.driveFileName}</span>
                      <button
                        type="button"
                        onClick={onOpenDriveVault}
                        className="text-[#C77DFF] font-medium hover:underline"
                      >
                        Open in Drive Vault
                      </button>
                    </div>
                  )}

                  {post.mountedEndpoint && (
                    <div className="p-3 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-[#B8A8CF] truncate">
                          Mounted Service: {post.mountedEndpoint}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleInvokeMountedFromPost(post)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3" />
                          Run Live
                        </button>
                      </div>
                      {liveOutputs[post.id] && (
                        <pre className="p-2.5 text-[11px] font-mono bg-[#0F0C16] text-[#F3EEF9] border border-[#2D2240] rounded overflow-x-auto max-h-40">
                          {liveOutputs[post.id]}
                        </pre>
                      )}
                    </div>
                  )}

                  {/* Social Action Bar */}
                  <div className="pt-2 border-t border-[#2D2240] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => void handleResonatePost(post)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#B8A8CF] hover:bg-[#161221] rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#C77DFF]" />
                        <span className="font-mono tabular-nums">{post.resonanceCount}</span>
                        <span>Resonate</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenThreadPostId(isThreadOpen ? null : post.id)}
                        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          isThreadOpen
                            ? 'bg-[#161221] text-[#F3EEF9] border border-[#2D2240]'
                            : 'text-[#B8A8CF] hover:bg-[#161221]'
                        }`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span className="font-mono tabular-nums">{post.solutionCount}</span>
                        <span>Steps</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenMathPostId(isMathOpen ? null : post.id)}
                        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          isMathOpen
                            ? 'bg-[#7B2CBF] text-[#F3EEF9]'
                            : 'text-[#E0AAFF] bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 border border-[#9D4EDD]/50'
                        }`}
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>Play Position</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {accessToken && (
                        <button
                          type="button"
                          onClick={() => setPendingDriveExport(post)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#B8A8CF] hover:bg-[#161221] rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          Save Blueprint
                        </button>
                      )}
                      {post.source === 'firestore' &&
                        userUid === post.authorId &&
                        post.status !== 'solved' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDoc(doc(db, 'resonance_posts', post.id), {
                                status: 'solved',
                                updatedAt: serverTimestamp(),
                              });
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-800/70 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Mark Solved
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Inline Recursive Position-Play Math Breakdown */}
                  {isMathOpen && (
                    <div className="p-4 bg-[#09070F] border border-[#2D2240] rounded-md space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#F3EEF9]">
                          What This Problem Is in Relation to Your Position
                        </span>
                        <span className="font-mono text-emerald-400 font-semibold tabular-nums">
                          {Math.round(analysis.solvabilityScore * 100)}% Solvable
                        </span>
                      </div>
                      <p className="text-[#B8A8CF] leading-relaxed">{analysis.nextImmediateAction}</p>
                      <div className="space-y-1.5">
                        {analysis.recursiveTrajectory.slice(0, 3).map((step) => (
                          <div key={step.step} className="p-2.5 bg-[#0F0C16] border border-[#2D2240] rounded">
                            <div className="flex justify-between font-medium text-[#F3EEF9]">
                              <span>
                                Step {step.step}: {step.actionTitle}
                              </span>
                              <span className="font-mono text-emerald-400 tabular-nums">
                                ε {step.residualBefore.toFixed(2)} → {step.residualAfter.toFixed(2)}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-[#9E8BB8] mt-0.5">
                              {step.formulaUpdate}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={synthesizingForPost === post.id}
                          onClick={() => void handleSynthesizeHelperForPost(post)}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded"
                        >
                          <Play className="w-3 h-3" />
                          {synthesizingForPost === post.id
                            ? 'Synthesizing...'
                            : 'Synthesize & Mount Helper (Zero LLM)'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Solution Steps Thread */}
                  {isThreadOpen && (
                    <div className="pt-3 border-t border-[#2D2240] space-y-3">
                      {threadItems.length === 0 ? (
                        <div className="text-xs text-[#9E8BB8]">
                          No solution steps contributed yet. Contribute the first recursive step below.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {threadItems.map((item) => (
                            <div key={item.id} className="p-3 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded-md text-xs space-y-1">
                              <div className="flex justify-between gap-2">
                                <span className="font-semibold text-[#F3EEF9]">{item.stepTitle}</span>
                                <span className="font-mono text-[#C77DFF] shrink-0">{item.primitiveApplied}</span>
                              </div>
                              <div className="text-[#B8A8CF]">{item.formulaNote}</div>
                              <div className="text-[#9E8BB8] font-mono">By {item.authorName}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => void handleSubmitSolutionStep(post, e)}
                        className="space-y-2"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={primitiveApplied}
                            onChange={(e) => setPrimitiveApplied(e.target.value as PrimitiveId)}
                            className="sm:col-span-1 px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-mono bg-[#09070F] text-[#F3EEF9] border border-[#2D2240] rounded-xl sm:rounded"
                          >
                            {GOVERNING_PRIMES.map((p) => (
                              <option key={p.code} value={p.code}>
                                {p.code} · {p.positionRole}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={stepTitle}
                            onChange={(e) => setStepTitle(e.target.value)}
                            placeholder="Step title..."
                            className="sm:col-span-2 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded"
                          />
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={formulaNote}
                            onChange={(e) => setFormulaNote(e.target.value)}
                            placeholder="Add concrete next step or relational insight..."
                            className="flex-1 px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs bg-[#09070F] text-[#F3EEF9] placeholder:text-[#7E6C99] border border-[#2D2240] rounded-xl sm:rounded"
                          />
                          <button
                            type="submit"
                            disabled={submittingStep}
                            className="w-full sm:w-auto px-4 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded whitespace-nowrap shrink-0"
                          >
                            {submittingStep ? 'Adding...' : 'Add Step'}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN (3rd on mobile, 3rd on desktop): Resonance Discovery & Position Compass */}
        <aside className="order-3 lg:order-3 lg:col-span-3 space-y-4 sm:space-y-5 lg:sticky lg:top-24 min-w-0">
          {/* Who to Connect With */}
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F3EEF9]">
                Creators Who Complete Your Position
              </h2>
              <p className="text-xs text-[#9E8BB8] mt-0.5">
                Ranked by harmonic resonance &amp; complementary governing primitives
              </p>
            </div>

            <div className="divide-y divide-[#2D2240]">
              {unifiedCreators
                .filter(({ creator }) => creator.uid !== userUid)
                .sort((a, b) => b.metrics.combinedAlignment - a.metrics.combinedAlignment)
                .slice(0, 5)
                .map(({ creator, metrics }) => {
                  const isConnected =
                    runtimeConnectedIds.includes(creator.uid) ||
                    firestoreLinks.some((l) => l.toUid === creator.uid);
                  const coversText = metrics.complementaryPair.partnerCovers
                    .slice(0, 2)
                    .map((p) => p.code)
                    .join(', ');

                  return (
                    <div key={creator.uid} className="py-3 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {creator.avatarUrl ? (
                            <img
                              src={creator.avatarUrl}
                              alt={creator.displayName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover border border-[#2D2240] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[#161221] text-[#F3EEF9] flex items-center justify-center text-xs font-semibold shrink-0">
                              {creator.displayName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F3EEF9] truncate">
                              {creator.displayName}
                            </div>
                            <div className="text-[11px] text-[#9E8BB8] truncate">
                              {creator.primaryPrimitive} · {Math.round(metrics.cosineResonance * 100)}% res
                              {coversText ? ` · Covers ${coversText}` : ''}
                            </div>
                          </div>
                        </div>

                        {isConnected ? (
                          <span className="text-[11px] font-medium text-emerald-400 shrink-0">
                            Connected
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleConnectCreator(creator, metrics)}
                            className="inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1 min-h-[44px] sm:min-h-0 text-xs sm:text-[11px] font-medium text-[#E0AAFF] bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 border border-[#9D4EDD]/50 rounded-xl sm:rounded whitespace-nowrap shrink-0"
                          >
                            <Link2 className="w-3 h-3" />
                            Connect
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* 8 Governing Primitives Reference */}
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-3">
            <div className="text-sm font-semibold text-[#F3EEF9]">
              The 8 Governing Primitives
            </div>
            <div className="space-y-2 text-xs">
              {GOVERNING_PRIMES.map((p, idx) => (
                <div key={p.code} className="flex items-center justify-between gap-2">
                  <span className="text-[#B8A8CF] truncate">
                    <span className="font-mono font-semibold text-[#C77DFF]">{p.code}</span> · {p.positionRole} ({p.name})
                  </span>
                  <span className="font-mono text-[#9E8BB8] tabular-nums shrink-0">
                    {myVector[idx].toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Autonomous Self-Building Engine Quick Access */}
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#F3EEF9]">Self-Building Engine</div>
              <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                Epoch {overview?.epoch ?? 0} · Zero LLM
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded">
                <div className="text-[#9E8BB8]">Mounted Services</div>
                <div className="font-mono font-semibold text-[#F3EEF9] tabular-nums">
                  {overview?.mountedServices.length ?? 0}
                </div>
              </div>
              <div className="p-2.5 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded">
                <div className="text-[#9E8BB8]">Learned Rules</div>
                <div className="font-mono font-semibold text-[#F3EEF9] tabular-nums">
                  {overview?.rules.length ?? 0}
                </div>
              </div>
              <div className="p-2.5 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded">
                <div className="text-[#9E8BB8]">Constituents</div>
                <div className="font-mono font-semibold text-[#F3EEF9] tabular-nums">
                  {overview?.constituents.length ?? 0}
                </div>
              </div>
              <div className="p-2.5 bg-[#09070F] border border-[#2D2240] rounded-xl sm:rounded">
                <div className="text-[#9E8BB8]">Ingested Repos</div>
                <div className="font-mono font-semibold text-[#F3EEF9] tabular-nums">
                  {overview?.ingestedProjects.length ?? 0}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => onNavigateTab('self-builder')}
                className="px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded"
              >
                Self-Builder
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('self-logic')}
                className="px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
              >
                Self-Logic (.mjs)
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('ingestor')}
                className="px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
              >
                File Ingestor
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('hypergraph')}
                className="px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
              >
                Hypergraph
              </button>
            </div>
            <div className="grid grid-cols-2 sm:flex gap-2 text-xs">
              <button
                type="button"
                disabled={evolving}
                onClick={onRunEvolution}
                className="flex-1 px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 font-medium text-[#E0AAFF] bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 border border-[#9D4EDD]/50 disabled:opacity-50 rounded-xl sm:rounded"
              >
                {evolving ? 'Evolving...' : 'Evolve Cycle'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('verify')}
                className="px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded"
              >
                19 Probes
              </button>
            </div>
          </div>

          {/* Google Drive Quick Status */}
          <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl sm:rounded-lg p-4 sm:p-5 space-y-2.5">
            <div className="text-sm font-semibold text-[#F3EEF9]">Google Drive Vault</div>
            <p className="text-xs text-[#9E8BB8]">
              {accessToken
                ? `${driveFiles.length} Drive file(s) synced for attachments and runtime ingestion.`
                : 'Connect Google Drive to attach creator files or export solved blueprints.'}
            </p>
            <button
              type="button"
              onClick={onOpenDriveVault}
              className="w-full px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded-md"
            >
              Open Drive Vault
            </button>
          </div>
        </aside>
      </div>

      {/* Confirmation Dialog / Bottom Sheet for Drive Export */}
      {pendingDriveExport && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPendingDriveExport(null)}
        >
          <div
            className="max-w-md w-full bg-[#0F0C16] border border-[#2D2240] rounded-t-3xl sm:rounded-lg p-5 sm:p-6 pb-8 sm:pb-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[#3D2E54] mx-auto sm:hidden" />
            <h3 className="text-base font-semibold text-[#F3EEF9]">
              Save Solution Blueprint to Google Drive?
            </h3>
            <p className="text-sm text-[#B8A8CF]">
              This will create{' '}
              <span className="font-mono text-[#E0AAFF]">
                resonance-{pendingDriveExport.id.slice(0, 10)}.md
              </span>{' '}
              in your Google Drive with the deterministic position math for “{pendingDriveExport.title}”.
            </p>
            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setPendingDriveExport(null)}
                className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#E5DAF5] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-xl sm:rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmSaveBlueprintToDrive()}
                className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] rounded-xl sm:rounded-md"
              >
                Confirm Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
