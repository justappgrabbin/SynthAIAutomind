import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Cpu,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from 'lucide-react';
import DriveVaultView from './components/DriveVaultView';
import HostComputerView from './components/HostComputerView';
import HypergraphView from './components/HypergraphView';
import IngestorView from './components/IngestorView';
import SelfLogicView from './components/SelfLogicView';
import SettingsModal from './components/SettingsModal';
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
  HostSettings,
  PrimitiveId,
  RuntimeOverviewSnapshot,
} from './types/runtime';

export type ActiveTab =
  | 'host'
  | 'social'
  | 'workbench'
  | 'self-builder'
  | 'ingestor'
  | 'self-logic'
  | 'hypergraph'
  | 'verify'
  | 'drive';

type PrimaryTabId = 'host' | 'social' | 'workbench' | 'verify' | 'drive';
type WorkbenchSubTab = 'self-builder' | 'ingestor' | 'self-logic' | 'hypergraph';

const PRIMARY_NAV_ITEMS: Array<{
  id: PrimaryTabId;
  label: string;
  mobileLabel: string;
  icon: typeof Cpu;
}> = [
  { id: 'host', label: 'Host OS', mobileLabel: 'Host', icon: Cpu },
  { id: 'social', label: 'Resonance Net', mobileLabel: 'Network', icon: Sparkles },
  { id: 'workbench', label: 'Workbench', mobileLabel: 'Builder', icon: Wrench },
  { id: 'verify', label: 'Verify', mobileLabel: 'Verify', icon: ShieldCheck },
  { id: 'drive', label: 'Drive Vault', mobileLabel: 'Drive', icon: HardDrive },
];

const WORKBENCH_SUBTABS: Array<{ id: WorkbenchSubTab; label: string }> = [
  { id: 'self-builder', label: 'Self-Builder' },
  { id: 'ingestor', label: 'File Ingestor' },
  { id: 'self-logic', label: 'Self-Logic (.mjs)' },
  { id: 'hypergraph', label: 'Hypergraph · 5×5 · GAS' },
];

const DEFAULT_SETTINGS: HostSettings = {
  activeInterfaceView: 'os',
  baseConvention: '6-base',
  houseSideMode: '12-house',
  timeGateEnforced: false,
  updatedAt: '',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<PrimaryTabId>('host');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchSubTab>('self-builder');

  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<CreatorProfileDoc | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [overview, setOverview] = useState<RuntimeOverviewSnapshot | null>(null);
  const [settings, setSettings] = useState<HostSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [evolving, setEvolving] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const navigateTab = useCallback((tab: ActiveTab) => {
    if (tab === 'self-builder' || tab === 'ingestor' || tab === 'self-logic' || tab === 'hypergraph') {
      setWorkbenchTab(tab);
      setActiveTab('workbench');
    } else {
      setActiveTab(tab);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const fetchRuntimeOverview = useCallback(async () => {
    try {
      const [ovRes, setRes] = await Promise.all([
        fetch('/api/runtime/overview'),
        fetch('/api/runtime/settings'),
      ]);
      if (ovRes.ok) {
        const data = (await ovRes.json()) as RuntimeOverviewSnapshot;
        setOverview(data);
      }
      if (setRes.ok) {
        const sData = (await setRes.json()) as { settings?: HostSettings };
        if (sData.settings) setSettings(sData.settings);
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  const handleUpdateSettings = useCallback(async (patch: Partial<Omit<HostSettings, 'updatedAt'>>) => {
    setSavingSettings(true);
    try {
      const res = await fetch('/api/runtime/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { settings?: HostSettings };
        if (data.settings) setSettings(data.settings);
      }
    } finally {
      setSavingSettings(false);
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
    <div className="min-h-screen bg-[#07060B] text-[#F3EEF9] overflow-x-hidden">
      {/* Compact Phone Header (52px, <=15% combined with 60px bottom tabs) & 3-Zone Desktop Header */}
      <header className="bg-[#0F0C16]/95 backdrop-blur-md border-b border-[#2D2240] sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 h-[52px] md:h-16 flex items-center justify-between gap-4 md:gap-8">
          <a
            href="#host"
            onClick={(e) => {
              e.preventDefault();
              navigateTab('host');
            }}
            className="text-base md:text-lg font-bold tracking-tight text-[#F3EEF9] font-display whitespace-nowrap shrink-0"
          >
            AutoMind OS
          </a>

          {/* Desktop Navigation (hidden on phones; bottom tab bar serves phones) */}
          <nav className="hidden md:flex items-center gap-6 overflow-x-auto">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[#C77DFF] text-[#F3EEF9]'
                      : 'border-transparent text-[#B8A8CF] hover:text-[#F3EEF9]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Compact Mobile & Desktop Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Host Settings"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[34px] min-w-[40px] md:min-w-0 px-2.5 py-1.5 text-xs font-medium text-[#B8A8CF] hover:text-[#F3EEF9] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-lg md:rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#C77DFF]" />
              <span className="hidden sm:inline capitalize">{settings.activeInterfaceView}</span>
            </button>

            {!authReady ? (
              <span className="text-xs text-[#7E6C99] whitespace-nowrap">...</span>
            ) : user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-2 min-h-[40px] md:min-h-[34px] px-3 py-1.5 text-xs font-medium text-[#F3EEF9] bg-[#161221] hover:bg-[#221A33] border border-[#2D2240] rounded-lg md:rounded-md transition-colors whitespace-nowrap shrink-0 max-w-[140px] sm:max-w-none"
              >
                {user.photoURL && (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                )}
                <span className="truncate">
                  {profile?.displayName?.split(' ')[0] ?? user.displayName?.split(' ')[0] ?? 'Sign out'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleGoogleSignIn()}
                className="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[34px] px-3.5 py-1.5 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-lg md:rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {signingIn ? 'Signing in...' : 'Sign in'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Responsive Content Container (extra bottom clearance for phone bottom navigation) */}
      <main className="max-w-[1440px] mx-auto px-3.5 pt-4 pb-24 md:px-6 md:py-7 space-y-5 md:space-y-6">
        {authError && (
          <div className="p-3 text-xs text-rose-300 bg-rose-950/60 border border-rose-800/70 rounded-xl md:rounded-md">
            {authError}
          </div>
        )}

        {activeTab === 'host' && (
          <HostComputerView
            overview={overview}
            settings={settings}
            authIdentity={profile?.handle ?? user?.uid ?? 'guest'}
            onOpenSettings={() => setSettingsOpen(true)}
            onUpdateSettings={handleUpdateSettings}
            onNavigateTab={navigateTab}
            onRunEvolution={() => void handleRunEvolution()}
            evolving={evolving}
          />
        )}

        {activeTab === 'social' && (
          <SocialNetworkView
            user={user}
            profile={profile}
            accessToken={accessToken}
            driveFiles={driveFiles}
            overview={overview}
            evolving={evolving}
            settings={settings}
            onRunEvolution={() => void handleRunEvolution()}
            onRuntimeMutated={() => void fetchRuntimeOverview()}
            onNavigateTab={navigateTab}
            onSaveProfile={handleSaveProfile}
            onRequireSignIn={() => void handleGoogleSignIn()}
            onOpenDriveVault={() => navigateTab('drive')}
          />
        )}

        {activeTab === 'workbench' && (
          <div className="space-y-5 md:space-y-6">
            <div className="bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg p-3.5 md:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                {WORKBENCH_SUBTABS.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setWorkbenchTab(sub.id)}
                    className={`min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-medium rounded-xl sm:rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      workbenchTab === sub.id
                        ? 'bg-[#7B2CBF] text-[#F3EEF9]'
                        : 'bg-[#161221] text-[#B8A8CF] hover:text-[#F3EEF9] border border-[#2D2240]'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={evolving}
                onClick={() => void handleRunEvolution()}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#F3EEF9] bg-[#7B2CBF] hover:bg-[#9D4EDD] disabled:opacity-50 rounded-xl sm:rounded-md whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${evolving ? 'animate-spin' : ''}`} />
                {evolving ? 'Evolving...' : 'Run Evolution Cycle'}
              </button>
            </div>

            {overview ? (
              <>
                {workbenchTab === 'self-builder' && (
                  <WorkspaceView
                    overview={overview}
                    onRefresh={fetchRuntimeOverview}
                    onUpdateOverview={setOverview}
                  />
                )}
                {workbenchTab === 'ingestor' && (
                  <IngestorView overview={overview} onUpdateOverview={setOverview} />
                )}
                {workbenchTab === 'self-logic' && (
                  <SelfLogicView overview={overview} onUpdateOverview={setOverview} />
                )}
                {workbenchTab === 'hypergraph' && <HypergraphView overview={overview} />}
              </>
            ) : (
              <div className="h-64 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg animate-pulse" />
            )}
          </div>
        )}

        {activeTab === 'verify' &&
          (overview ? (
            <VerificationView overview={overview} onUpdateOverview={setOverview} />
          ) : (
            <div className="h-64 bg-[#0F0C16] border border-[#2D2240] rounded-2xl md:rounded-lg animate-pulse" />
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

      {/* Fixed Phone Bottom Thumb Navigation (<=60px height, 44px+ hitboxes, desktop hidden) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0F0C16]/95 backdrop-blur-md border-t border-[#2D2240] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-[60px] items-center">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`flex flex-col items-center justify-center min-h-[48px] w-full gap-1 transition-colors ${
                  isActive ? 'text-[#C77DFF]' : 'text-[#9E8BB8] active:text-[#F3EEF9]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        saving={savingSettings}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
      />
    </div>
  );
}
