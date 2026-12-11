import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { RefreshCw } from 'lucide-react';
import DriveVaultView from './components/DriveVaultView';
import HypergraphView from './components/HypergraphView';
import IngestorView from './components/IngestorView';
import SelfLogicView from './components/SelfLogicView';
import SocialNetworkView from './components/SocialNetworkView';
import VerificationView from './components/VerificationView';
import WorkspaceView from './components/WorkspaceView';
import { listDriveFiles, type DriveFileItem } from './lib/drive';
import {
  OperationType,
  db,
  googleSignIn,
  handleFirestoreError,
  initAuth,
  logout,
} from './lib/firebase';
import { normalizeVector8 } from './lib/primitives';
import type {
  CreatorProfileDoc,
  PrimitiveId,
  RuntimeOverviewSnapshot,
} from './types/runtime';

export type ActiveTab =
  | 'social'
  | 'self-builder'
  | 'ingestor'
  | 'self-logic'
  | 'hypergraph'
  | 'verify'
  | 'drive';

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'social', label: 'Social' },
  { id: 'self-builder', label: 'Self-Builder' },
  { id: 'ingestor', label: 'File Ingestor' },
  { id: 'self-logic', label: 'Self-Logic' },
  { id: 'hypergraph', label: 'Hypergraph' },
  { id: 'verify', label: 'Verify' },
  { id: 'drive', label: 'Drive Vault' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('social');

  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<CreatorProfileDoc | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [overview, setOverview] = useState<RuntimeOverviewSnapshot | null>(null);
  const [evolving, setEvolving] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const fetchRuntimeOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/runtime/overview');
      if (res.ok) {
        const data = (await res.json()) as RuntimeOverviewSnapshot;
        setOverview(data);
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  const ensureCreatorDocuments = useCallback(
    async (firebaseUser: User, hasDriveToken: boolean) => {
      const uid = firebaseUser.uid;
      const creatorRef = doc(db, 'creators', uid);
      const privateRef = doc(db, 'users_private', uid);

      try {
        const snap = await getDoc(creatorRef);
        if (snap.exists()) {
          setProfile(snap.data() as CreatorProfileDoc);
        } else {
          const baseName = firebaseUser.displayName?.trim() || 'Creator';
          const handle =
            baseName
              .toLowerCase()
              .replace(/[^a-z0-9_-]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 28) || `creator-${uid.slice(0, 6).toLowerCase()}`;

          let ontologicalAddress = `sst://pa-mount/mu:${handle}.an-is/e01@creator`;
          try {
            const addrRes = await fetch('/api/resonance/register-creator', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ uid, handle, primaryPrimitive: 'P1' }),
            });
            if (addrRes.ok) {
              const addrData = (await addrRes.json()) as { ontologicalAddress?: string };
              if (addrData.ontologicalAddress) ontologicalAddress = addrData.ontologicalAddress;
            }
          } catch {
            // Fallback address preserved
          }

          const newProfile: CreatorProfileDoc = {
            uid,
            displayName: baseName.slice(0, 80),
            handle,
            craft: 'Systems & Media Creator',
            primaryPrimitive: 'P1',
            positionVector: normalizeVector8([0.62, 0.34, 0.28, 0.45, 0.31, 0.25, 0.22, 0.26]),
            ontologicalAddress,
            bio: 'Playing my relational position across the finite governing primitives.',
            visibility: 'public',
            resonanceScore: 0,
            solvedCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(creatorRef, newProfile);
          setProfile(newProfile);
        }

        if (firebaseUser.email) {
          await setDoc(
            privateRef,
            {
              uid,
              email: firebaseUser.email,
              driveConnected: hasDriveToken,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `creators/${uid}`);
      }
    },
    []
  );

  useEffect(() => {
    void fetchRuntimeOverview();
    const unsub = initAuth(({ user: authUser, accessToken: token }) => {
      setUser(authUser);
      setAccessToken(token);
      setAuthReady(true);
      if (authUser) {
        void ensureCreatorDocuments(authUser, Boolean(token));
      } else {
        setProfile(null);
      }
    });
    return unsub;
  }, [fetchRuntimeOverview, ensureCreatorDocuments]);

  useEffect(() => {
    if (accessToken) {
      void listDriveFiles(accessToken)
        .then(setDriveFiles)
        .catch(() => {
          // Handled inside DriveVaultView if user opens Drive tab
        });
    }
  }, [accessToken]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setAccessToken(res.accessToken || null);
      await ensureCreatorDocuments(res.user, Boolean(res.accessToken));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    await logout();
    setUser(null);
    setAccessToken(null);
    setProfile(null);
    setDriveFiles([]);
  }

  async function handleSaveProfile(patch: {
    displayName: string;
    handle: string;
    craft: string;
    bio: string;
    primaryPrimitive: PrimitiveId;
    positionVector: number[];
  }) {
    if (!user) return;
    const creatorRef = doc(db, 'creators', user.uid);
    try {
      let ontologicalAddress =
        profile?.ontologicalAddress ?? `sst://pa-mount/mu:${patch.handle}.an-is/e01@creator`;
      try {
        const addrRes = await fetch('/api/resonance/register-creator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uid: user.uid,
            handle: patch.handle,
            primaryPrimitive: patch.primaryPrimitive,
          }),
        });
        if (addrRes.ok) {
          const data = (await addrRes.json()) as { ontologicalAddress?: string };
          if (data.ontologicalAddress) ontologicalAddress = data.ontologicalAddress;
        }
      } catch {
        // Keep current address
      }

      await updateDoc(creatorRef, {
        displayName: patch.displayName,
        handle: patch.handle,
        craft: patch.craft,
        bio: patch.bio,
        primaryPrimitive: patch.primaryPrimitive,
        positionVector: patch.positionVector,
        ontologicalAddress,
        updatedAt: serverTimestamp(),
      });

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              ...patch,
              ontologicalAddress,
            }
          : null
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `creators/${user.uid}`);
    }
  }

  async function handleRunEvolution() {
    setEvolving(true);
    try {
      const res = await fetch('/api/runtime/evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.overview) setOverview(data.overview);
    } finally {
      setEvolving(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-slate-900/95 backdrop-blur-md border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#social"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('social');
            }}
            className="text-lg font-bold tracking-tight text-slate-100 font-display whitespace-nowrap shrink-0"
          >
            Automind Resonance
          </a>

          <nav className="flex items-center gap-5 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-sky-400 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            {!authReady ? (
              <span className="text-xs text-slate-400">Checking session...</span>
            ) : user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {user.photoURL && (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover"
                  />
                )}
                <span>Sign out ({profile?.displayName ?? user.displayName ?? 'Creator'})</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleGoogleSignIn()}
                className="inline-flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                {signingIn ? 'Signing in...' : 'Sign in with Google'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-6 py-7 space-y-6">
        {authError && (
          <div className="p-3 text-xs text-rose-300 bg-rose-950/60 border border-rose-800/70 rounded-md">
            {authError}
          </div>
        )}

        {activeTab === 'social' && (
          <SocialNetworkView
            user={user}
            profile={profile}
            accessToken={accessToken}
            driveFiles={driveFiles}
            overview={overview}
            evolving={evolving}
            onRunEvolution={() => void handleRunEvolution()}
            onRuntimeMutated={() => void fetchRuntimeOverview()}
            onNavigateTab={setActiveTab}
            onSaveProfile={handleSaveProfile}
            onRequireSignIn={() => void handleGoogleSignIn()}
            onOpenDriveVault={() => setActiveTab('drive')}
          />
        )}

        {activeTab === 'self-builder' &&
          (overview ? (
            <div className="space-y-6">
              <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-base font-semibold text-slate-100">
                    Autonomous Self-Constructing Symbolic Runtime
                  </h1>
                  <p className="text-xs text-slate-400">
                    Deterministic TypeScript synthesis, isolated subprocess compiler, fault recovery, mounted microservices, and semantic router (zero LLM)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={evolving}
                  onClick={() => void handleRunEvolution()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${evolving ? 'animate-spin' : ''}`} />
                  {evolving ? 'Evolving...' : 'Run Evolution Cycle'}
                </button>
              </div>
              <WorkspaceView
                overview={overview}
                onRefresh={fetchRuntimeOverview}
                onUpdateOverview={setOverview}
              />
            </div>
          ) : (
            <div className="h-64 bg-slate-900 border border-slate-800 rounded-lg animate-pulse" />
          ))}

        {activeTab === 'ingestor' &&
          (overview ? (
            <IngestorView overview={overview} onUpdateOverview={setOverview} />
          ) : (
            <div className="h-64 bg-slate-900 border border-slate-800 rounded-lg animate-pulse" />
          ))}

        {activeTab === 'self-logic' &&
          (overview ? (
            <SelfLogicView overview={overview} onUpdateOverview={setOverview} />
          ) : (
            <div className="h-64 bg-slate-900 border border-slate-800 rounded-lg animate-pulse" />
          ))}

        {activeTab === 'hypergraph' &&
          (overview ? (
            <HypergraphView overview={overview} />
          ) : (
            <div className="h-64 bg-slate-900 border border-slate-800 rounded-lg animate-pulse" />
          ))}

        {activeTab === 'verify' &&
          (overview ? (
            <VerificationView overview={overview} onUpdateOverview={setOverview} />
          ) : (
            <div className="h-64 bg-slate-900 border border-slate-800 rounded-lg animate-pulse" />
          ))}

        {activeTab === 'drive' && (
          <DriveVaultView
            accessToken={accessToken}
            isSignedIn={Boolean(user)}
            onRequestGoogleSignIn={handleGoogleSignIn}
            onFilesLoaded={setDriveFiles}
            onIngestedToRuntime={fetchRuntimeOverview}
          />
        )}
      </main>
    </div>
  );
}
