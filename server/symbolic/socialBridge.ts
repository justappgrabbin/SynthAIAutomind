import fs from 'node:fs';
import {
  GOVERNING_PRIMES,
  inferDemandVectorFromText,
  normalizeVector8,
} from '../../src/lib/primitives.ts';
import type { PrimitiveId } from '../../src/types/runtime.ts';
import type { HypergraphStore } from './hypergraph.ts';
import type { RuntimeMounter } from './runtimeMounter.ts';
import { RUNTIME_ROOT, atomicWriteFile, resolveConfinedPath } from './storage.ts';

export interface RuntimeSocialCreator {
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

export interface RuntimeSocialComment {
  id: string;
  authorName: string;
  primitiveApplied: PrimitiveId;
  stepTitle: string;
  formulaNote: string;
  createdAt: string;
}

export interface RuntimeSocialPost {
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

interface SocialBridgeStore {
  resonatedPostIds: Record<string, number>;
  connectedCreatorIds: string[];
  commentsByPost: Record<string, RuntimeSocialComment[]>;
}

const RUNTIME_CREATOR_ARCHETYPES: RuntimeSocialCreator[] = [
  {
    uid: 'runtime-creator-amara',
    displayName: 'Amara Okafor',
    handle: 'amara-struct',
    craft: 'Distributed Systems & Bantu-SST Architecture',
    avatarUrl: '/src/assets/images/creator_avatar_architect_1796963966145.jpg',
    primaryPrimitive: 'P2',
    positionVector: normalizeVector8([0.55, 0.92, 0.58, 0.61, 0.44, 0.72, 0.48, 0.52]),
    ontologicalAddress: 'sst://pa-mount/mu:amara-struct.an-is/e01@arch02',
    bio: 'Turning ambiguous creator ideas into durable hypergraph schemas and verified API contracts.',
    resonanceScore: 38,
  },
  {
    uid: 'runtime-creator-kenji',
    displayName: 'Kenji Takahashi',
    handle: 'kenji-synth',
    craft: 'Generative Audio & Deterministic Pipelines',
    avatarUrl: '/src/assets/images/creator_avatar_maker_1796963966374.jpg',
    primaryPrimitive: 'P4',
    positionVector: normalizeVector8([0.62, 0.48, 0.64, 0.95, 0.52, 0.36, 0.55, 0.68]),
    ontologicalAddress: 'sst://pa-mount/ki:kenji-synth.is-ik/e01@make04',
    bio: 'Synthesizing real-time creative engines and modular audio-visual tools without LLM overhead.',
    resonanceScore: 54,
  },
  {
    uid: 'runtime-creator-priya',
    displayName: 'Priya Nair',
    handle: 'priya-verify',
    craft: 'Symbolic Rules, Pricing & Invariant Design',
    avatarUrl: '/src/assets/images/creator_avatar_validator_1796963966745.jpg',
    primaryPrimitive: 'P6',
    positionVector: normalizeVector8([0.46, 0.66, 0.41, 0.48, 0.61, 0.94, 0.76, 0.51]),
    ontologicalAddress: 'sst://bu-law/bu:priya-verify.ik-ul/e01@law06',
    bio: 'Helping creators lock sustainable economics, tax/pricing math, and fault-tolerant rules.',
    resonanceScore: 47,
  },
  {
    uid: 'runtime-creator-mateo',
    displayName: 'Mateo Silva',
    handle: 'mateo-flow',
    craft: 'Creator Distribution & Telemetry Routing',
    avatarUrl: '/src/assets/images/creator_avatar_navigator_1796963967451.jpg',
    primaryPrimitive: 'P3',
    positionVector: normalizeVector8([0.52, 0.44, 0.93, 0.58, 0.84, 0.39, 0.42, 0.79]),
    ontologicalAddress: 'sst://ku-flow/ku:mateo-flow.an-il/e01@flow03',
    bio: 'Connecting complementary builders and routing live telemetry streams across mounted services.',
    resonanceScore: 41,
  },
];

export class SocialBridge {
  private hypergraph: HypergraphStore;
  private mounter: RuntimeMounter;
  private storeFile: string;
  private store: SocialBridgeStore;

  constructor(hypergraph: HypergraphStore, mounter: RuntimeMounter) {
    this.hypergraph = hypergraph;
    this.mounter = mounter;
    this.storeFile = resolveConfinedPath(RUNTIME_ROOT, 'social-interactions.json');
    this.store = this.loadStore();
  }

  private loadStore(): SocialBridgeStore {
    if (fs.existsSync(this.storeFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.storeFile, 'utf8')) as Partial<SocialBridgeStore>;
        return {
          resonatedPostIds: parsed.resonatedPostIds ?? {},
          connectedCreatorIds: parsed.connectedCreatorIds ?? [],
          commentsByPost: parsed.commentsByPost ?? {},
        };
      } catch {
        // Fallback to clean state
      }
    }
    return { resonatedPostIds: {}, connectedCreatorIds: [], commentsByPost: {} };
  }

  private saveStore(): void {
    atomicWriteFile(this.storeFile, JSON.stringify(this.store, null, 2));
  }

  getStream(): {
    creators: RuntimeSocialCreator[];
    posts: RuntimeSocialPost[];
    connectedCreatorIds: string[];
  } {
    const mounted = this.mounter.listMountedServices();
    const rules = this.hypergraph.listRules();
    const posts: RuntimeSocialPost[] = [];

    // Surface live mounted microservices as interactive creator artifacts
    mounted.slice(0, 6).forEach((svc, idx) => {
      const creator = RUNTIME_CREATOR_ARCHETYPES[idx % RUNTIME_CREATOR_ARCHETYPES.length];
      const text = `${svc.name} ${svc.description}`;
      const demand = inferDemandVectorFromText(text);
      let bestIdx = 0;
      for (let i = 1; i < 8; i++) {
        if (demand[i] > demand[bestIdx]) bestIdx = i;
      }
      const postId = `rt-svc-${svc.slug}`;
      const extraRes = this.store.resonatedPostIds[postId] ?? 0;
      const defaultComment: RuntimeSocialComment = {
        id: `c-init-${svc.slug}`,
        authorName: 'Priya Nair',
        primitiveApplied: 'P6',
        stepTitle: 'Verified isolated execution contract',
        formulaNote: `Mounted at ${svc.endpointPath} · ${svc.invocationCount} live invocation(s)`,
        createdAt: new Date().toISOString(),
      };

      posts.push({
        id: postId,
        source: 'runtime',
        authorUid: creator.uid,
        authorName: creator.displayName,
        authorHandle: creator.handle,
        authorAvatarUrl: creator.avatarUrl,
        authorPrimaryPrimitive: creator.primaryPrimitive,
        kind: idx % 2 === 0 ? 'creation' : 'breakthrough',
        title: `Mounted Capability: ${svc.name}`,
        summary: `${svc.description}. Resolvable via ${svc.ontologicalAddress} and runnable live right from this post.`,
        demandVector: demand,
        targetPrimitive: GOVERNING_PRIMES[bestIdx].code as PrimitiveId,
        mountedEndpoint: svc.endpointPath,
        mountedSlug: svc.slug,
        ontologicalAddress: svc.ontologicalAddress,
        status: 'solved',
        resonanceCount: 6 + idx * 3 + extraRes,
        comments: [defaultComment, ...(this.store.commentsByPost[postId] ?? [])],
        createdAt: new Date(Date.now() - idx * 3600_000).toISOString(),
      });
    });

    // Surface an open creator challenge backed by learned symbolic rules
    const openProblemId = 'rt-open-pricing-resonance';
    const openText =
      'How do we pair independent music and visual creators with deterministic revenue splits and verified delivery milestones without middlemen?';
    const openDemand = inferDemandVectorFromText(openText);
    posts.unshift({
      id: openProblemId,
      source: 'runtime',
      authorUid: RUNTIME_CREATOR_ARCHETYPES[1].uid,
      authorName: RUNTIME_CREATOR_ARCHETYPES[1].displayName,
      authorHandle: RUNTIME_CREATOR_ARCHETYPES[1].handle,
      authorAvatarUrl: RUNTIME_CREATOR_ARCHETYPES[1].avatarUrl,
      authorPrimaryPrimitive: RUNTIME_CREATOR_ARCHETYPES[1].primaryPrimitive,
      kind: 'problem',
      title: 'Looking for a P6 Validator & P2 Architect for deterministic creator splits',
      summary: `${openText} Active symbolic rules (${rules.length}) handle cent-to-dollar normalization, but we need a clean milestone contract.`,
      demandVector: openDemand,
      targetPrimitive: 'P6',
      ontologicalAddress: 'sst://ku-flow/ku:creator-split.an-il/e01@open01',
      status: 'open',
      resonanceCount: 14 + (this.store.resonatedPostIds[openProblemId] ?? 0),
      comments: this.store.commentsByPost[openProblemId] ?? [],
      createdAt: new Date().toISOString(),
    });

    return {
      creators: RUNTIME_CREATOR_ARCHETYPES,
      posts,
      connectedCreatorIds: this.store.connectedCreatorIds,
    };
  }

  resonatePost(postId: string): number {
    const next = (this.store.resonatedPostIds[postId] ?? 0) + 1;
    this.store.resonatedPostIds[postId] = next;
    this.saveStore();
    return next;
  }

  connectCreator(creatorUid: string): string[] {
    if (!this.store.connectedCreatorIds.includes(creatorUid)) {
      this.store.connectedCreatorIds.push(creatorUid);
      this.saveStore();
    }
    return this.store.connectedCreatorIds;
  }

  addComment(postId: string, comment: Omit<RuntimeSocialComment, 'id' | 'createdAt'>): RuntimeSocialComment {
    const entry: RuntimeSocialComment = {
      ...comment,
      id: `cmt-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    const list = this.store.commentsByPost[postId] ?? [];
    list.push(entry);
    this.store.commentsByPost[postId] = list;
    this.saveStore();
    return entry;
  }
}
