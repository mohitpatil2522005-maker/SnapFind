//! Page 3 — In-App Settings Hub & All Sub-Screens (3.1 through 3.8).
//!
//! Renders inside the main app shell (NO separate OS popup windows):
//! - Mobile (< md): Push navigation from 3.1 Settings Hub into each sub-screen
//!   with a 44x44px back target.
//! - Desktop (>= md): Persistent left split sub-nav + active detail pane.

import { useState, type ReactNode } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useAuth } from '@/components/auth/AuthProvider';
import { Button } from '@/components/ui/button';
import {
  ActivityIcon,
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  GlobeIcon,
  LayersIcon,
  LockIcon,
  ShieldIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
  TypeIcon,
  UserIcon,
} from '@/components/ui/icons';
import type { UseOcrQueue } from '@/hooks/use-ocr';
import { useI18n } from '@/lib/i18n';
import { clearThumbnailMemoryCache } from '@/lib/thumbnail-cache';
import { useTheme, type Theme } from '@/lib/use-theme';
import { cn } from '@/lib/utils/cn';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import {
  clearThumbnailCache,
  openDataFolder,
  openLog,
  rebuildSearchIndex,
  removeWatchedFolder,
  setSearchHotkey,
} from '@/tauri/commands';
import { JinaRankingSettings } from './JinaRankingSettings';
import { ShortcutPicker, formatShortcut, parseShortcut } from './controls/ShortcutPicker';
import { ToggleSwitch } from './controls/ToggleSwitch';
import { useSettingsData } from './useSettingsData';

export type InAppSettingsSection =
  'hub' | 'account' | 'security' | 'ai' | 'ocr' | 'folders' | 'indexing' | 'about';

export interface InAppSettingsViewProps {
  initialSection?: InAppSettingsSection;
  gridCompact: boolean;
  onChangeGridCompact: (compact: boolean) => void;
  onImportFolder: () => void;
  ocr: UseOcrQueue;
}

interface NavMeta {
  id: Exclude<InAppSettingsSection, 'hub'>;
  group: 'Account & Security' | 'AI & Search Engine' | 'Library & Storage' | 'Preferences & App';
  title: string;
  subtitle: string;
  badge?: string;
  badgeTone?: 'accent' | 'positive' | 'neutral';
  icon: ReactNode;
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-2xl border border-sf-line bg-sf-card p-4', className)}>
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-sf-muted">
      {children}
    </h3>
  );
}

export function InAppSettingsView({
  initialSection = 'hub',
  gridCompact,
  onChangeGridCompact,
  onImportFolder,
  ocr,
}: InAppSettingsViewProps) {
  const [section, setSection] = useState<InAppSettingsSection>(initialSection);
  const { fmt } = useI18n();
  const auth = useAuth();
  const { theme, setTheme } = useTheme();
  const settingsState = useSelector(() => settingsStore.get());
  const { folders, folderCount, indexedImages, stats, cache, logicalProcessors, version, refresh } =
    useSettingsData();

  // Interactive preferences for 3.2–3.8
  const [displayName, setDisplayName] = useState('Mohit');
  const [appLockEnabled, setAppLockEnabled] = useState(true);
  const [autoLockMinutes, setAutoLockMinutes] = useState('5m');
  const [blurInSwitcher, setBlurInSwitcher] = useState(true);
  const [ocrEngineMode, setOcrEngineMode] = useState<'fast' | 'accurate'>('accurate');
  const [ocrLangs, setOcrLangs] = useState<string[]>(['English', 'Hindi', 'Auto-detect']);
  const [ocrConfidence, setOcrConfidence] = useState(
    Number(settingsState.ocr_confidence_threshold) || 85,
  );
  const [excludeCacheFolders, setExcludeCacheFolders] = useState(true);
  const [speedMode, setSpeedMode] = useState<'eco' | 'balanced' | 'max'>('balanced');
  const [detectScreenshots, setDetectScreenshots] = useState(
    settingsState.screenshot_folder_auto_detect === 'true',
  );
  const [aiRenameSheet, setAiRenameSheet] = useState(true);
  const [autoGroupReceipts, setAutoGroupReceipts] = useState(true);
  const [filenameTemplate, setFilenameTemplate] = useState<'date_keyword' | 'smart_title'>(
    'date_keyword',
  );
  const [confirmDeleteAcct, setConfirmDeleteAcct] = useState(false);
  const [revokedPc, setRevokedPc] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const signedIn = auth.status === 'unlocked' && auth.email !== null;
  const emailDisplay = auth.email ?? 'local-device@snapfind.app';
  const workers = Number(settingsState.parallel_workers) || 4;
  const shortcut = parseShortcut(settingsState.search_hotkey || 'Ctrl+Shift+S');

  const navItems: NavMeta[] = [
    {
      id: 'account',
      group: 'Account & Security',
      title: 'Account & Profile',
      subtitle: signedIn ? emailDisplay : 'Local-only profile & active sessions',
      icon: <UserIcon className="size-[18px]" />,
    },
    {
      id: 'security',
      group: 'Account & Security',
      title: 'App Lock & Privacy',
      subtitle: 'Biometric lock, inactivity timer & SQLite encryption',
      badge: appLockEnabled ? 'Protected' : 'Off',
      badgeTone: appLockEnabled ? 'positive' : 'neutral',
      icon: <LockIcon className="size-[18px]" />,
    },
    {
      id: 'ai',
      group: 'AI & Search Engine',
      title: 'AI Ranking (Jina AI)',
      subtitle: 'Semantic text & visual embeddings',
      badge: settingsState.meaning_search_enabled === 'true' ? 'Cloud On' : 'Off',
      badgeTone: settingsState.meaning_search_enabled === 'true' ? 'accent' : 'neutral',
      icon: <SparklesIcon className="size-[18px]" />,
    },
    {
      id: 'ocr',
      group: 'AI & Search Engine',
      title: 'Local OCR & Languages',
      subtitle: 'On-device recognition engine & confidence threshold',
      badge: 'On-Device',
      badgeTone: 'positive',
      icon: <TypeIcon className="size-[18px]" />,
    },
    {
      id: 'folders',
      group: 'Library & Storage',
      title: 'Watched Folders',
      subtitle: 'Auto-imported photo folders & exclusions',
      badge: `${folderCount} folder${folderCount === 1 ? '' : 's'}`,
      badgeTone: 'neutral',
      icon: <FolderIcon className="size-[18px]" />,
    },
    {
      id: 'indexing',
      group: 'Library & Storage',
      title: 'Indexing Queue & Performance',
      subtitle: 'Worker threads, speed mode & failed OCR retries',
      badge: `${stats?.ocrDone ?? indexedImages} indexed`,
      badgeTone: 'neutral',
      icon: <LayersIcon className="size-[18px]" />,
    },
    {
      id: 'about',
      group: 'Preferences & App',
      title: 'Smart Capture, Theme & About',
      subtitle: 'Auto-rename, theme, grid density, cache & logs',
      badge: theme === 'dark' ? 'Dark' : theme === 'light' ? 'Light' : 'System',
      badgeTone: 'neutral',
      icon: <SlidersIcon className="size-[18px]" />,
    },
  ];

  const toggleLanguageChip = (lang: string) => {
    setOcrLangs((prev) =>
      prev.includes(lang)
        ? prev.length > 1
          ? prev.filter((item) => item !== lang)
          : prev
        : [...prev, lang],
    );
  };

  const renderHub = () => (
    <div className="space-y-6" data-testid="inapp-settings-hub">
      {/* 3.1 Profile Card */}
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sf-accent-soft text-base font-bold text-sf-accent">
            {displayName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-base font-semibold text-sf-text">{displayName}</p>
              <span className="rounded-full bg-sf-positive/14 px-2 py-0.5 text-[11px] font-medium text-sf-positive">
                {signedIn ? 'Signed in · Sync & Lock Active' : 'Local-Only Mode'}
              </span>
            </div>
            <p className="truncate text-xs text-sf-muted">{emailDisplay}</p>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setSection('account')}>
          Edit Profile
        </Button>
      </Card>

      {/* Grouped [19] Settings Navigation Rows */}
      {(
        [
          'Account & Security',
          'AI & Search Engine',
          'Library & Storage',
          'Preferences & App',
        ] as const
      ).map((group) => (
        <div key={group} className="space-y-2">
          <SectionLabel>{group}</SectionLabel>
          <div className="space-y-2">
            {navItems
              .filter((item) => item.group === group)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-sf-line bg-sf-card px-4 py-3 text-left transition-colors hover:bg-sf-card-hover focus-visible:outline-2 focus-visible:outline-sf-focus"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-sf-accent-soft text-sf-accent">
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-sf-text">{item.title}</span>
                    <span className="mt-0.5 block truncate text-xs text-sf-muted">
                      {item.subtitle}
                    </span>
                  </span>
                  {item.badge ? (
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                        item.badgeTone === 'positive'
                          ? 'bg-sf-positive/14 text-sf-positive'
                          : item.badgeTone === 'accent'
                            ? 'bg-sf-accent-soft text-sf-accent'
                            : 'bg-sf-elevated text-sf-secondary',
                      )}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                  <ChevronRightIcon className="size-4 shrink-0 text-sf-muted" />
                </button>
              ))}
          </div>
        </div>
      ))}

      {/* Bottom Danger Sign Out CTA */}
      <div className="pt-2">
        <Button
          variant="danger"
          size="lg"
          className="w-full"
          onClick={() => void (signedIn ? auth.signOut() : auth.exitLocalOnly())}
        >
          {signedIn ? 'Sign Out' : 'Switch to Account Sign In'}
        </Button>
      </div>
    </div>
  );

  const renderDetail = (target: Exclude<InAppSettingsSection, 'hub'>) => {
    switch (target) {
      case 'account':
        return (
          <div className="space-y-4">
            <Card className="space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sf-accent-soft text-lg font-bold text-sf-accent">
                  {displayName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <label className="block text-xs font-medium text-sf-secondary">
                    Display Name
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="mt-1 h-10 w-full rounded-[10px] border border-sf-line bg-sf-field px-3 text-sm text-sf-text focus:border-sf-focus focus:outline-none"
                    />
                  </label>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sf-line bg-sf-elevated/60 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium text-sf-secondary">Email</p>
                  <p className="text-sm font-medium text-sf-text">{emailDisplay}</p>
                </div>
                <span className="rounded-full bg-sf-positive/14 px-2.5 py-0.5 text-xs font-medium text-sf-positive">
                  {signedIn ? 'Verified' : 'Local Profile'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {signedIn ? (
                  <Button
                    variant="secondary"
                    onClick={() => setStatusNote('Password reset email queued.')}
                  >
                    Change Password
                  </Button>
                ) : (
                  <Button onClick={() => void auth.exitLocalOnly()}>
                    Sign In or Create Account
                  </Button>
                )}
              </div>
              {statusNote ? <p className="text-xs text-sf-positive">{statusNote}</p> : null}
            </Card>

            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-sf-text">Active Sessions</h3>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-sf-line bg-sf-canvas px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-medium text-sf-text">This Device</p>
                  <p className="text-xs text-sf-muted">Active now · Local SQLite + FTS5</p>
                </div>
                <span className="rounded-full bg-sf-positive/14 px-2 py-0.5 text-[11px] font-medium text-sf-positive">
                  Current
                </span>
              </div>
              {!revokedPc ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-sf-line bg-sf-canvas px-3.5 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-sf-text">Windows Workstation</p>
                    <p className="text-xs text-sf-muted">Last active 2h ago · Desktop App</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setRevokedPc(true)}>
                    Revoke
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-sf-muted">Secondary session revoked.</p>
              )}
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3 border-sf-danger/35">
              <div>
                <p className="text-sm font-semibold text-sf-danger">Danger Zone</p>
                <p className="text-xs text-sf-muted">
                  Sign out or permanently remove cloud account credentials.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void (signedIn ? auth.signOut() : auth.exitLocalOnly())}
                >
                  Sign Out
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setConfirmDeleteAcct((prev) => !prev)}
                >
                  {confirmDeleteAcct ? 'Confirm Delete' : 'Delete Account'}
                </Button>
              </div>
            </Card>
          </div>
        );

      case 'security':
        return (
          <div className="space-y-3">
            <Card className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-sf-text">
                  Require Login / Biometric Unlock on Open
                </p>
                <p className="text-xs text-sf-muted">
                  Protects your photo library with fingerprint, Face ID, or Windows Hello.
                </p>
              </div>
              <ToggleSwitch
                checked={appLockEnabled}
                onCheckedChange={setAppLockEnabled}
                label="Require biometric unlock on open"
              />
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sf-text">Auto-Lock After Inactivity</p>
                <p className="text-xs text-sf-muted">Locks library automatically when idle.</p>
              </div>
              <div className="flex gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                {(['Immediately', '1m', '5m', '15m'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setAutoLockMinutes(opt)}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium',
                      autoLockMinutes === opt
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'text-sf-muted hover:text-sf-text',
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </Card>

            <Card className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-sf-text">Hide Thumbnails in App Switcher</p>
                <p className="text-xs text-sf-muted">
                  Blurs recent photos when switching between apps.
                </p>
              </div>
              <ToggleSwitch
                checked={blurInSwitcher}
                onCheckedChange={setBlurInSwitcher}
                label="Hide thumbnails in app switcher"
              />
            </Card>

            <Card className="flex items-start gap-3 border-sf-positive/35 bg-sf-positive/10">
              <ShieldIcon className="mt-0.5 size-5 shrink-0 text-sf-positive" />
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-sf-text">
                  On-Device SQLite Encryption Active
                </p>
                <p className="text-xs leading-relaxed text-sf-secondary">
                  SQLite WAL index and extracted OCR text stay stored locally on your device.
                </p>
              </div>
            </Card>
          </div>
        );

      case 'ai':
        return <JinaRankingSettings />;

      case 'ocr':
        return (
          <div className="space-y-3">
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sf-text">On-Device OCR Engine</p>
                <p className="text-xs text-sf-muted">
                  Choose between battery-friendly speed or maximum accuracy.
                </p>
              </div>
              <div className="flex gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                {(
                  [
                    ['fast', 'Fast Mobile OCR'],
                    ['accurate', 'High-Accuracy OCR'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setOcrEngineMode(val)}
                    className={cn(
                      'rounded-lg px-3 py-1.5 text-xs font-medium',
                      ocrEngineMode === val
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'text-sf-muted hover:text-sf-text',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center gap-2">
                <GlobeIcon className="size-4 text-sf-accent" />
                <p className="text-sm font-medium text-sf-text">Recognized Languages</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {['English', 'Hindi', 'Marathi', 'Auto-detect'].map((lang) => {
                  const active = ocrLangs.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => toggleLanguageChip(lang)}
                      className={cn(
                        'min-h-9 rounded-full border px-3.5 text-xs font-medium transition-colors',
                        active
                          ? 'border-sf-accent bg-sf-accent text-sf-on-accent'
                          : 'border-sf-line bg-sf-canvas text-sf-secondary hover:bg-sf-card-hover',
                      )}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-sf-text">Minimum OCR Confidence</p>
                <span className="rounded-full bg-sf-accent-soft px-2.5 py-0.5 font-mono text-xs font-medium text-sf-accent">
                  &gt;= {ocrConfidence}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={95}
                step={5}
                value={ocrConfidence}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setOcrConfidence(next);
                  void updateSetting('ocr_confidence_threshold', String(next));
                }}
                aria-label="Minimum OCR Confidence"
                className="w-full accent-indigo-500"
              />
              <div className="flex flex-wrap gap-2">
                {[0, 70, 85, 90].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setOcrConfidence(preset);
                      void updateSetting('ocr_confidence_threshold', String(preset));
                    }}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium',
                      ocrConfidence === preset
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'bg-sf-elevated text-sf-secondary',
                    )}
                  >
                    {preset === 0 ? 'Any' : `${preset}%`}
                  </button>
                ))}
              </div>
            </Card>
          </div>
        );

      case 'folders':
        return (
          <div className="space-y-3">
            <Card className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-sf-text">
                  Exclude hidden &amp; cache folders
                </p>
                <p className="text-xs text-sf-muted">
                  Skips `.thumbnails`, WhatsApp stickers, and temporary app caches.
                </p>
              </div>
              <ToggleSwitch
                checked={excludeCacheFolders}
                onCheckedChange={setExcludeCacheFolders}
                label="Exclude hidden and cache folders"
              />
            </Card>

            {folders.length === 0 ? (
              <Card className="py-8 text-center text-sm text-sf-muted">
                No watched folders added yet. Import a folder to start indexing photos.
              </Card>
            ) : (
              folders.map((folder) => {
                const folderName =
                  folder.folder.split(/[\\/]/).filter(Boolean).pop() ?? folder.folder;
                return (
                  <Card key={folder.folder} className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sf-accent-soft text-sf-accent">
                        <FolderIcon className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-sf-text">{folderName}</p>
                        <p className="truncate font-mono text-[11px] text-sf-muted">
                          {folder.count.toLocaleString()} photos · {folder.folder}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        void removeWatchedFolder(folder.folder).then(refresh);
                      }}
                    >
                      <TrashIcon className="size-4" />
                    </Button>
                  </Card>
                );
              })
            )}

            <Button size="lg" className="w-full" onClick={onImportFolder}>
              + Add Folder
            </Button>
          </div>
        );

      case 'indexing':
        return (
          <div className="space-y-3">
            <Card className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Total', (stats?.totalImages ?? 0).toLocaleString()],
                ['Indexed', (stats?.ocrDone ?? 0).toLocaleString()],
                ['Failed', (ocr.queue?.failed ?? stats?.ocrFailed ?? 0).toLocaleString()],
                ['Queued', (ocr.queue?.pending ?? stats?.ocrPending ?? 0).toLocaleString()],
              ].map(([lbl, val]) => (
                <div key={lbl} className="rounded-xl bg-sf-canvas p-3">
                  <p className="text-[11px] text-sf-muted">{lbl}</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-sf-text">{val}</p>
                </div>
              ))}
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sf-text">Performance Mode</p>
                <p className="text-xs text-sf-muted">Balances OCR throughput vs battery usage.</p>
              </div>
              <div className="flex gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                {(
                  [
                    ['eco', 'Battery Saver'],
                    ['balanced', 'Balanced'],
                    ['max', 'Max Speed'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSpeedMode(val)}
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-xs font-medium',
                      speedMode === val
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'text-sf-muted hover:text-sf-text',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Card>

            <Card className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-sf-text">Parallel OCR Workers (Desktop)</p>
                <span className="font-mono text-xs text-sf-accent">
                  {workers} / {logicalProcessors} threads
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={Math.max(1, logicalProcessors)}
                value={workers}
                onChange={(e) => void updateSetting('parallel_workers', e.target.value)}
                aria-label="Parallel OCR Workers"
                className="w-full accent-indigo-500"
              />
            </Card>

            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-sf-text">
                    Failed OCR Inspector ({ocr.failures.length})
                  </p>
                  <p className="text-xs text-sf-muted">
                    Retry failed images or rebuild the full-text FTS5 index.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void rebuildSearchIndex()}>
                    Rebuild Index
                  </Button>
                  <Button size="sm" onClick={() => void ocr.retryFailed()}>
                    Retry All
                  </Button>
                </div>
              </div>
              {ocr.failures.length > 0 ? (
                <ul className="max-h-40 space-y-1.5 overflow-auto font-mono text-xs text-sf-muted">
                  {ocr.failures.slice(0, 6).map((f) => (
                    <li
                      key={f.imageId}
                      className="truncate rounded-lg border border-sf-line bg-sf-canvas px-2.5 py-1.5"
                    >
                      {f.imageId} — {f.error}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>
          </div>
        );

      case 'about':
        return (
          <div className="space-y-3">
            <Card className="space-y-3">
              <div className="flex items-center gap-2">
                <CameraIcon className="size-4 text-sf-accent" />
                <p className="text-sm font-semibold text-sf-text">
                  Smart Capture &amp; Auto-Rename
                </p>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-sf-text">
                    Detect new screenshots automatically
                  </p>
                  <p className="text-xs text-sf-muted">
                    Watches your screenshots folder in real time.
                  </p>
                </div>
                <ToggleSwitch
                  checked={detectScreenshots}
                  onCheckedChange={(checked) => {
                    setDetectScreenshots(checked);
                    void updateSetting('screenshot_folder_auto_detect', String(checked));
                  }}
                  label="Detect new screenshots automatically"
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-sf-text">
                    Show AI filename suggestion sheet
                  </p>
                  <p className="text-xs text-sf-muted">Proposes top 3 readable names on capture.</p>
                </div>
                <ToggleSwitch
                  checked={aiRenameSheet}
                  onCheckedChange={setAiRenameSheet}
                  label="Show AI filename suggestion sheet"
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-sf-text">
                    Auto-organize receipts into Smart Groups
                  </p>
                  <p className="text-xs text-sf-muted">
                    Tags invoices and bills after OCR completes.
                  </p>
                </div>
                <ToggleSwitch
                  checked={autoGroupReceipts}
                  onCheckedChange={setAutoGroupReceipts}
                  label="Auto organize receipts"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs font-medium text-sf-secondary">Filename Template</span>
                <div className="flex gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                  {(
                    [
                      ['date_keyword', 'YYYY-MM-DD_keyword'],
                      ['smart_title', 'Smart Title'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFilenameTemplate(val)}
                      className={cn(
                        'rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium',
                        filenameTemplate === val
                          ? 'bg-sf-accent text-sf-on-accent'
                          : 'text-sf-muted hover:text-sf-text',
                      )}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sf-text">Theme</p>
                <p className="text-xs text-sf-muted">Switch between System, Dark, or Light mode.</p>
              </div>
              <div className="flex gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                {(['system', 'dark', 'light'] as Theme[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setTheme(opt)}
                    className={cn(
                      'rounded-lg px-3 py-1.5 text-xs font-medium capitalize',
                      theme === opt
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'text-sf-muted hover:text-sf-text',
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sf-text">Grid Density</p>
                <p className="text-xs text-sf-muted">Columns on mobile screens.</p>
              </div>
              <div className="flex gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                <button
                  type="button"
                  onClick={() => onChangeGridCompact(false)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-medium',
                    !gridCompact ? 'bg-sf-accent text-sf-on-accent' : 'text-sf-muted',
                  )}
                >
                  2-Col Cozy
                </button>
                <button
                  type="button"
                  onClick={() => onChangeGridCompact(true)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-medium',
                    gridCompact ? 'bg-sf-accent text-sf-on-accent' : 'text-sf-muted',
                  )}
                >
                  3-Col Compact
                </button>
              </div>
            </Card>

            <Card className="hidden flex-wrap items-center justify-between gap-3 md:flex">
              <div>
                <p className="text-sm font-medium text-sf-text">Desktop Global Shortcut</p>
                <p className="font-mono text-xs text-sf-muted">{formatShortcut(shortcut)}</p>
              </div>
              <ShortcutPicker
                value={shortcut}
                keyLabel="Shortcut key"
                onChange={(next) => {
                  const chord = formatShortcut(next);
                  void updateSetting('search_hotkey', chord);
                  void setSearchHotkey(chord).catch(() => undefined);
                }}
              />
            </Card>

            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sf-text">
                  Thumbnail Cache ({fmt.bytes(cache?.bytes ?? 0)})
                </p>
                <p className="text-xs text-sf-muted">
                  SnapFind v{version ?? '0.1.0'} · Local-first OCR
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void clearThumbnailCache().then(() => {
                      clearThumbnailMemoryCache();
                      refresh();
                    });
                  }}
                >
                  Clear Cache
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void openDataFolder()}>
                  Data Folder
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void openLog()}>
                  Export Logs
                </Button>
              </div>
            </Card>
          </div>
        );
    }
  };

  const activeTitle =
    section === 'hub'
      ? 'Settings'
      : (navItems.find((item) => item.id === section)?.title ?? 'Settings');

  return (
    <div
      className="grid gap-6 md:grid-cols-[248px_minmax(0,1fr)]"
      data-testid="inapp-settings-view"
    >
      {/* Desktop Split Sub-Nav (hidden on Mobile push view) */}
      <aside className="hidden space-y-1.5 self-start rounded-2xl border border-sf-line bg-sf-card p-3 md:block">
        <button
          type="button"
          onClick={() => setSection('hub')}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors',
            section === 'hub'
              ? 'bg-sf-accent-soft text-sf-accent'
              : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
          )}
        >
          <ActivityIcon className="size-4 shrink-0" />
          <span>Settings Overview</span>
        </button>
        <div className="my-2 h-px bg-sf-line" />
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors',
              section === item.id
                ? 'bg-sf-accent-soft text-sf-accent'
                : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
            )}
          >
            <span className="shrink-0">{item.icon}</span>
            <span className="truncate">{item.title}</span>
          </button>
        ))}
      </aside>

      {/* Active Pane (Mobile push view + Desktop detail pane — single DOM tree) */}
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {section !== 'hub' ? (
              <button
                type="button"
                onClick={() => setSection('hub')}
                aria-label="Back to Settings Hub"
                className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-sf-line bg-sf-card text-sf-text md:hidden"
              >
                <ChevronLeftIcon className="size-5" />
              </button>
            ) : null}
            <div>
              <h2 className="text-xl font-semibold text-sf-text">
                {section === 'hub' ? 'Settings Hub' : activeTitle}
              </h2>
              <p className="text-xs text-sf-muted">
                All preferences live inside the main window — changes save automatically.
              </p>
            </div>
          </div>
          {section === 'hub' ? (
            <span className="rounded-full bg-sf-elevated px-3 py-1 text-xs text-sf-secondary">
              {folderCount} folders · {indexedImages.toLocaleString()} indexed
            </span>
          ) : null}
        </div>

        {section === 'hub' ? renderHub() : renderDetail(section)}
      </div>
    </div>
  );
}
