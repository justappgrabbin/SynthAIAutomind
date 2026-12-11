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
  MessageCircle,
  Play,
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
  PrimitiveId,
  ResonanceLinkDoc,
  ResonancePostDoc,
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
  }, [loadRuntimeSocial]);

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
      {toast && (
        <div className="p-3 text-xs font-mono bg-emerald-950/60 border border-emerald-800/70 text-emerald-300 rounded-md flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Column Social Network Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Creator Profile Card & Position Compass */}
        <aside className="lg:col-span-3 space-y-5 lg:sticky lg:top-24">
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-3.5">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={profile?.displayName ?? user.displayName ?? 'Creator'}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover border border-slate-700 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center font-semibold text-base shrink-0">
                  {(profile?.displayName ?? user?.displayName ?? 'C').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-100 truncate">
                  {profile?.displayName ?? user?.displayName ?? 'Guest Creator'}
                </div>
                <div className="text-xs font-mono text-slate-400 truncate">
                  @{profile?.handle ?? 'uncalibrated'} · {myPrimaryPrimitive.code}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-300 leading-relaxed">
              {profile?.bio ?? 'Calibrate your 8 governing primitives to discover resonant creators and solve problems in front of you.'}
            </div>

            {/* Mini 8-Axis Position Radar */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <svg viewBox="0 0 128 128" className="w-24 h-24 shrink-0">
                <circle cx="64" cy="64" r="48" fill="none" stroke="#1E293B" strokeWidth="1" />
                <circle cx="64" cy="64" r="24" fill="none" stroke="#1E293B" strokeWidth="1" />
                <polygon
                  points={miniRadarPoly}
                  fill="rgba(56, 189, 248, 0.22)"
                  stroke="#38BDF8"
                  strokeWidth="1.5"
                />
              </svg>
              <div className="text-xs space-y-1 flex-1 min-w-0">
                <div className="font-semibold text-slate-100">
                  {myPrimaryPrimitive.positionRole}
                </div>
                <div className="text-slate-400 truncate">{myPrimaryPrimitive.name}</div>
                <div className="font-mono text-slate-300 tabular-nums">
                  {profile?.resonanceScore ?? 0} resonance · {firestoreLinks.length + runtimeConnectedIds.length} links
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setEditingPosition((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {editingPosition ? 'Close Position Calibrator' : 'Calibrate My Position (8 Primitives)'}
            </button>

            {editingPosition && (
              <form onSubmit={handleSaveMyPosition} className="pt-3 border-t border-slate-800 space-y-3">
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {GOVERNING_PRIMES.map((p, idx) => (
                    <div key={p.code} className="space-y-0.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-medium text-slate-200">
                          {p.code} · {p.positionRole}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400">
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
                        className="w-full accent-sky-400"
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
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded"
                    />
                    <input
                      type="text"
                      value={editCraft}
                      onChange={(e) => setEditCraft(e.target.value)}
                      placeholder="Primary Craft"
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded"
                    />
                  </>
                )}
                <button
                  type="submit"
                  disabled={savingPosition}
                  className="w-full px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
                >
                  {userUid ? (savingPosition ? 'Saving...' : 'Save Position to Profile') : 'Sign in to Save Position'}
                </button>
              </form>
            )}
          </div>

          {/* Left Quick Stream Filter */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-3 space-y-1 text-xs font-medium">
            {([
              { id: 'all', label: 'All Creator Signals' },
              { id: 'problem', label: 'Open Problems to Solve' },
              { id: 'creation', label: 'Live Creations & Tools' },
              { id: 'breakthrough', label: 'Solved Breakthroughs' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFeedFilter(item.id);
                  setCreatorFilterUid(null);
                }}
                className={`w-full text-left px-3 py-2 rounded-md transition-colors ${
                  feedFilter === item.id && !creatorFilterUid
                    ? 'bg-blue-950/70 text-sky-300 font-semibold border border-blue-800/60'
                    : 'text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </aside>

        {/* CENTER COLUMN: Active Creators Strip + Social Post Composer + Feed */}
        <section className="lg:col-span-6 space-y-5">
          {/* Active Creators Avatar Strip */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-200">
                Resonant Creators Active Now
              </span>
              {creatorFilterUid && (
                <button
                  type="button"
                  onClick={() => setCreatorFilterUid(null)}
                  className="text-xs text-sky-400 hover:underline"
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
                        selected ? 'border-sky-400' : 'border-emerald-500/70 group-hover:border-sky-400'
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
                        <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-100 flex items-center justify-center font-semibold text-sm">
                          {creator.displayName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-slate-200 max-w-16 truncate">
                      {creator.displayName.split(' ')[0]}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums">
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
            className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt="You"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-slate-700"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-semibold">
                    {(profile?.displayName ?? 'C').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <span className="text-xs font-medium text-slate-300">
                  Share a creation, open problem, or breakthrough
                </span>
              </div>

              <div className="flex items-center gap-1 p-0.5 bg-slate-950 border border-slate-800 rounded-md">
                {(['problem', 'creation', 'breakthrough'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPostKind(k)}
                    className={`px-2.5 py-1 text-xs font-medium rounded capitalize whitespace-nowrap shrink-0 ${
                      postKind === k ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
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
              className="w-full px-3 py-2 text-sm bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <textarea
              rows={2}
              value={postSummary}
              onChange={(e) => setPostSummary(e.target.value)}
              placeholder="What is in front of you right now? Describe your craft, constraint, or breakthrough..."
              className="w-full px-3 py-2 text-sm bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="font-mono">
                  Maps to {GOVERNING_PRIMES[composerPrimaryIdx].code} · {GOVERNING_PRIMES[composerPrimaryIdx].positionRole}
                </span>
                {accessToken && driveFiles.length > 0 && (
                  <select
                    value={attachedDriveId}
                    onChange={(e) => setAttachedDriveId(e.target.value)}
                    className="px-2 py-1 text-xs bg-slate-950 text-slate-200 border border-slate-700 rounded max-w-44"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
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
                  className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3.5"
                >
                  {/* Author Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {post.authorAvatarUrl ? (
                        <img
                          src={post.authorAvatarUrl}
                          alt={post.authorName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-slate-800 text-slate-100 border border-slate-700 flex items-center justify-center text-sm font-semibold shrink-0">
                          {post.authorName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm">
                          <span className="font-semibold text-slate-100">{post.authorName}</span>
                          <span className="text-xs font-mono text-slate-400">@{post.authorHandle}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                          <span className="font-mono">{post.authorPrimaryPrimitive}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{post.kind}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              post.status === 'solved'
                                ? 'text-emerald-400 font-medium'
                                : 'text-sky-400 font-medium'
                            }
                          >
                            {post.status === 'solved' ? 'Solved' : 'Open'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono text-xs tabular-nums shrink-0">
                      <div className="text-sky-400 font-semibold">
                        {Math.round(alignment.cosineResonance * 100)}% resonance
                      </div>
                      <div className="text-slate-400">Target {post.targetPrimitive}</div>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="space-y-1.5">
                    <h3 className="text-base font-semibold text-slate-100">{post.title}</h3>
                    <p className="text-sm text-slate-300 leading-relaxed">{post.summary}</p>
                  </div>

                  {/* Embedded Drive or Live Runtime Module Artifact */}
                  {post.driveFileName && (
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-md flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-300">Google Drive: {post.driveFileName}</span>
                      <button
                        type="button"
                        onClick={onOpenDriveVault}
                        className="text-sky-400 font-medium hover:underline"
                      >
                        Open in Drive Vault
                      </button>
                    </div>
                  )}

                  {post.mountedEndpoint && (
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-md space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-300 truncate">
                          Mounted Service: {post.mountedEndpoint}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleInvokeMountedFromPost(post)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3" />
                          Run Live
                        </button>
                      </div>
                      {liveOutputs[post.id] && (
                        <pre className="p-2.5 text-[11px] font-mono bg-slate-900 text-slate-100 border border-slate-800 rounded overflow-x-auto max-h-40">
                          {liveOutputs[post.id]}
                        </pre>
                      )}
                    </div>
                  )}

                  {/* Social Action Bar */}
                  <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleResonatePost(post)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                        <span className="font-mono tabular-nums">{post.resonanceCount}</span>
                        <span>Resonate</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenThreadPostId(isThreadOpen ? null : post.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          isThreadOpen
                            ? 'bg-slate-800 text-slate-100 border border-slate-700'
                            : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span className="font-mono tabular-nums">{post.solutionCount}</span>
                        <span>Steps</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenMathPostId(isMathOpen ? null : post.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          isMathOpen
                            ? 'bg-blue-600 text-white'
                            : 'text-sky-300 bg-sky-950/60 hover:bg-sky-900/70 border border-sky-800/70'
                        }`}
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>Play Position</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {accessToken && (
                        <button
                          type="button"
                          onClick={() => setPendingDriveExport(post)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-800/70 rounded-md whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Mark Solved
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Inline Recursive Position-Play Math Breakdown */}
                  {isMathOpen && (
                    <div className="p-4 bg-slate-950 border border-slate-800 rounded-md space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">
                          What This Problem Is in Relation to Your Position
                        </span>
                        <span className="font-mono text-emerald-400 font-semibold tabular-nums">
                          {Math.round(analysis.solvabilityScore * 100)}% Solvable
                        </span>
                      </div>
                      <p className="text-slate-300 leading-relaxed">{analysis.nextImmediateAction}</p>
                      <div className="space-y-1.5">
                        {analysis.recursiveTrajectory.slice(0, 3).map((step) => (
                          <div key={step.step} className="p-2.5 bg-slate-900 border border-slate-800 rounded">
                            <div className="flex justify-between font-medium text-slate-100">
                              <span>
                                Step {step.step}: {step.actionTitle}
                              </span>
                              <span className="font-mono text-emerald-400 tabular-nums">
                                ε {step.residualBefore.toFixed(2)} → {step.residualAfter.toFixed(2)}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-400 mt-0.5">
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded"
                        >
                          <Play className="w-3 h-3" />
                          {synthesizingForPost === post.id
                            ? 'Synthesizing...'
                            : 'Synthesize & Mount Executable Helper (Zero LLM)'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Solution Steps Thread */}
                  {isThreadOpen && (
                    <div className="pt-3 border-t border-slate-800 space-y-3">
                      {threadItems.length === 0 ? (
                        <div className="text-xs text-slate-400">
                          No solution steps contributed yet. Contribute the first recursive step below.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {threadItems.map((item) => (
                            <div key={item.id} className="p-3 bg-slate-950 border border-slate-800 rounded-md text-xs space-y-1">
                              <div className="flex justify-between">
                                <span className="font-semibold text-slate-100">{item.stepTitle}</span>
                                <span className="font-mono text-sky-400">{item.primitiveApplied}</span>
                              </div>
                              <div className="text-slate-300">{item.formulaNote}</div>
                              <div className="text-slate-400 font-mono">By {item.authorName}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => void handleSubmitSolutionStep(post, e)}
                        className="space-y-2"
                      >
                        <div className="grid grid-cols-3 gap-2">
                          <select
                            value={primitiveApplied}
                            onChange={(e) => setPrimitiveApplied(e.target.value as PrimitiveId)}
                            className="col-span-1 px-2 py-1.5 text-xs font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded"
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
                            className="col-span-2 px-2.5 py-1.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded"
                          />
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={formulaNote}
                            onChange={(e) => setFormulaNote(e.target.value)}
                            placeholder="Add concrete next step or relational insight..."
                            className="flex-1 px-2.5 py-1.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700 rounded"
                          />
                          <button
                            type="submit"
                            disabled={submittingStep}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded whitespace-nowrap shrink-0"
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

        {/* RIGHT COLUMN: Resonance Discovery & Position Compass */}
        <aside className="lg:col-span-3 space-y-5 lg:sticky lg:top-24">
          {/* Who to Connect With */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Creators Who Complete Your Position
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Ranked by harmonic resonance &amp; complementary governing primitives
              </p>
            </div>

            <div className="divide-y divide-slate-800">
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
                              className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-slate-800 text-slate-100 flex items-center justify-center text-xs font-semibold shrink-0">
                              {creator.displayName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {creator.displayName}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 bg-sky-950/60 hover:bg-sky-900/70 border border-sky-800/70 rounded whitespace-nowrap shrink-0"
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
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3">
            <div className="text-sm font-semibold text-slate-100">
              The 8 Governing Primitives
            </div>
            <div className="space-y-2 text-xs">
              {GOVERNING_PRIMES.map((p, idx) => (
                <div key={p.code} className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 truncate">
                    <span className="font-mono font-semibold text-sky-400">{p.code}</span> · {p.positionRole} ({p.name})
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums shrink-0">
                    {myVector[idx].toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Autonomous Self-Building Engine Quick Access */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-100">Self-Building Engine</div>
              <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                Epoch {overview?.epoch ?? 0} · Zero LLM
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 bg-slate-950 border border-slate-800 rounded">
                <div className="text-slate-400">Mounted Services</div>
                <div className="font-mono font-semibold text-slate-100 tabular-nums">
                  {overview?.mountedServices.length ?? 0}
                </div>
              </div>
              <div className="p-2 bg-slate-950 border border-slate-800 rounded">
                <div className="text-slate-400">Learned Rules</div>
                <div className="font-mono font-semibold text-slate-100 tabular-nums">
                  {overview?.rules.length ?? 0}
                </div>
              </div>
              <div className="p-2 bg-slate-950 border border-slate-800 rounded">
                <div className="text-slate-400">Constituents</div>
                <div className="font-mono font-semibold text-slate-100 tabular-nums">
                  {overview?.constituents.length ?? 0}
                </div>
              </div>
              <div className="p-2 bg-slate-950 border border-slate-800 rounded">
                <div className="text-slate-400">Ingested Repos</div>
                <div className="font-mono font-semibold text-slate-100 tabular-nums">
                  {overview?.ingestedProjects.length ?? 0}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => onNavigateTab('self-builder')}
                className="px-2.5 py-1.5 font-medium text-white bg-blue-600 hover:bg-blue-500 rounded"
              >
                Self-Builder
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('self-logic')}
                className="px-2.5 py-1.5 font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded"
              >
                Self-Logic (.mjs)
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('ingestor')}
                className="px-2.5 py-1.5 font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded"
              >
                File Ingestor
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('hypergraph')}
                className="px-2.5 py-1.5 font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded"
              >
                Hypergraph
              </button>
            </div>
            <div className="flex gap-1.5 text-xs">
              <button
                type="button"
                disabled={evolving}
                onClick={onRunEvolution}
                className="flex-1 px-2.5 py-1.5 font-medium text-sky-300 bg-sky-950/60 hover:bg-sky-900/70 border border-sky-800/70 disabled:opacity-50 rounded"
              >
                {evolving ? 'Evolving...' : 'Evolve Cycle'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('verify')}
                className="px-2.5 py-1.5 font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded"
              >
                12 Probes
              </button>
            </div>
          </div>

          {/* Google Drive Quick Status */}
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-2.5">
            <div className="text-sm font-semibold text-slate-100">Google Drive Vault</div>
            <p className="text-xs text-slate-400">
              {accessToken
                ? `${driveFiles.length} Drive file(s) synced for attachments and runtime ingestion.`
                : 'Connect Google Drive to attach creator files or export solved blueprints.'}
            </p>
            <button
              type="button"
              onClick={onOpenDriveVault}
              className="w-full px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md"
            >
              Open Drive Vault
            </button>
          </div>
        </aside>
      </div>

      {/* Confirmation Dialog for Drive Export */}
      {pendingDriveExport && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">
              Save Solution Blueprint to Google Drive?
            </h3>
            <p className="text-sm text-slate-300">
              This will create{' '}
              <span className="font-mono text-sky-300">
                resonance-{pendingDriveExport.id.slice(0, 10)}.md
              </span>{' '}
              in your Google Drive with the deterministic position math for “{pendingDriveExport.title}”.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingDriveExport(null)}
                className="px-4 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmSaveBlueprintToDrive()}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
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
