//! In-app Settings (main window): the same eleven spec pages as the standalone
//! settings window, rendered embedded so mobile users get identical pages
//! without a second OS window.
//!
//! - Mobile (< md): push navigation from the hub into each sub-screen with a
//!   44x44px back target (the embedded pages render their own cards).
//! - Desktop (>= md): persistent left sub-nav (240px) + detail pane, mirroring
//!   the tablet rail in the settings window.

import { useState, type ReactNode } from 'react';

import {
  ChevronLeftIcon,
  ChipIcon,
  EyeIcon,
  FaceIcon,
  FolderIcon,
  GlobeIcon,
  KeyboardIcon,
  LayersIcon,
  SearchIcon,
  TypeIcon,
  UserIcon,
} from '@/components/ui/icons';
import type { UseOcrQueue } from '@/hooks/use-ocr';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import type { SettingsSection } from '@/tauri/settings-windows';
import { SegmentedControl } from './controls/SegmentedControl';
import { SettingsButton } from './controls/SettingsButton';
import { HubWindow } from './windows/HubWindow';
import { VisualSearchWindow } from './windows/VisualSearchWindow';
import { MeaningSearchWindow } from './windows/MeaningSearchWindow';
import { FaceSearchWindow } from './windows/FaceSearchWindow';
import { FoldersWindow } from './windows/FoldersWindow';
import { IndexingWindow } from './windows/IndexingWindow';
import { GeneralWindow } from './windows/GeneralWindow';
import { LanguageWindow } from './windows/LanguageWindow';
import { AccountWindow } from './windows/AccountWindow';
import { AboutWindow } from './windows/AboutWindow';
import { AdvancedWindow } from './windows/AdvancedWindow';

export type InAppSettingsSection = SettingsSection;

export interface InAppSettingsViewProps {
  initialSection?: InAppSettingsSection;
  gridCompact: boolean;
  onChangeGridCompact: (compact: boolean) => void;
  ocr: UseOcrQueue;
}

interface NavItem {
  id: Exclude<SettingsSection, 'hub'>;
  label: MessageKey;
  icon: ReactNode;
}

const NAV_GROUPS: ReadonlyArray<{ heading: MessageKey; items: readonly NavItem[] }> = [
  {
    heading: 'hub.group.search',
    items: [
      { id: 'visual', label: 'section.visual', icon: <EyeIcon className="size-[18px]" /> },
      { id: 'meaning', label: 'section.meaning', icon: <TypeIcon className="size-[18px]" /> },
      { id: 'faces', label: 'section.faces', icon: <FaceIcon className="size-[18px]" /> },
    ],
  },
  {
    heading: 'hub.group.library',
    items: [
      { id: 'folders', label: 'section.folders', icon: <FolderIcon className="size-[18px]" /> },
      { id: 'indexing', label: 'section.indexing', icon: <LayersIcon className="size-[18px]" /> },
    ],
  },
  {
    heading: 'hub.group.app',
    items: [
      { id: 'general', label: 'section.general', icon: <KeyboardIcon className="size-[18px]" /> },
      { id: 'language', label: 'section.language', icon: <GlobeIcon className="size-[18px]" /> },
      { id: 'account', label: 'section.account', icon: <UserIcon className="size-[18px]" /> },
      { id: 'about', label: 'section.about', icon: <SearchIcon className="size-[18px]" /> },
    ],
  },
  {
    heading: 'hub.group.advanced',
    items: [
      { id: 'advanced', label: 'section.advanced', icon: <ChipIcon className="size-[18px]" /> },
    ],
  },
];

const SECTION_TITLES: Record<Exclude<SettingsSection, 'hub'>, MessageKey> = {
  general: 'section.general',
  folders: 'section.folders',
  visual: 'section.visual',
  meaning: 'section.meaning',
  faces: 'section.faces',
  advanced: 'section.advanced',
  account: 'section.account',
  indexing: 'section.indexing',
  language: 'section.language',
  about: 'section.about',
};

export function InAppSettingsView({
  initialSection = 'hub',
  gridCompact,
  onChangeGridCompact,
  ocr,
}: InAppSettingsViewProps) {
  const { t } = useI18n();
  const [section, setSection] = useState<InAppSettingsSection>(initialSection);
  const goHub = (): void => setSection('hub');

  const renderDetail = (target: Exclude<SettingsSection, 'hub'>) => {
    const embedded = { embedded: true, embeddedOnBack: goHub };
    switch (target) {
      case 'visual':
        return <VisualSearchWindow {...embedded} />;
      case 'meaning':
        return <MeaningSearchWindow {...embedded} />;
      case 'faces':
        return <FaceSearchWindow {...embedded} />;
      case 'folders':
        return <FoldersWindow {...embedded} />;
      case 'indexing':
        return (
          <>
            <IndexingWindow {...embedded} />
            {ocr.failures.length > 0 ? (
              <div className="mt-3 space-y-3 rounded-2xl border border-sf-line bg-sf-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-sf-text">
                      Failed OCR Inspector ({ocr.failures.length})
                    </p>
                    <p className="text-xs text-sf-muted">
                      Retry failed images or rebuild the full-text FTS5 index.
                    </p>
                  </div>
                  <SettingsButton onClick={() => void ocr.retryFailed()}>Retry All</SettingsButton>
                </div>
                <ul className="max-h-40 space-y-1.5 overflow-auto font-mono text-xs text-sf-muted">
                  {ocr.failures.slice(0, 6).map((failure) => (
                    <li
                      key={failure.imageId}
                      className="truncate rounded-lg border border-sf-line bg-sf-field px-2.5 py-1.5"
                      title={failure.error}
                    >
                      {failure.filePath.split(/[\\/]/).pop()} — {failure.error}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        );
      case 'general':
        return <GeneralWindow {...embedded} />;
      case 'language':
        return <LanguageWindow {...embedded} />;
      case 'account':
        return <AccountWindow {...embedded} />;
      case 'about':
        return <AboutWindow {...embedded} />;
      case 'advanced':
        return <AdvancedWindow {...embedded} />;
    }
  };

  return (
    <div
      className="grid gap-6 md:grid-cols-[248px_minmax(0,1fr)]"
      data-testid="inapp-settings-view"
    >
      {/* Desktop split sub-nav (hidden on the mobile push view) */}
      <aside className="hidden space-y-4 self-start rounded-2xl border border-sf-line bg-sf-card p-3 md:block">
        <button
          type="button"
          onClick={goHub}
          className={cn(
            'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium transition-colors',
            section === 'hub'
              ? 'bg-sf-accent-soft text-sf-accent'
              : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
          )}
        >
          <LayersIcon className="size-4 shrink-0" />
          <span>{t('hub.title')}</span>
        </button>
        {NAV_GROUPS.map((group) => (
          <div key={group.heading} className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-sf-muted">
              {t(group.heading)}
            </p>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                aria-current={section === item.id ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium transition-colors',
                  section === item.id
                    ? 'bg-sf-accent-soft text-sf-accent'
                    : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
                )}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{t(item.label)}</span>
              </button>
            ))}
          </div>
        ))}
      </aside>

      {/* Active pane: mobile push view + desktop detail (single DOM tree) */}
      <div className="min-w-0">
        <div className="mb-4 flex items-center gap-3">
          {section !== 'hub' ? (
            <button
              type="button"
              onClick={goHub}
              aria-label={t('nav.backToHub')}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-sf-line bg-sf-card text-sf-text hover:bg-sf-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent md:hidden"
            >
              <ChevronLeftIcon className="size-5 rtl:rotate-180" />
            </button>
          ) : null}
          <h2 className="text-xl font-semibold text-sf-text md:text-2xl">
            {section === 'hub' ? t('hub.title') : t(SECTION_TITLES[section])}
          </h2>
        </div>

        {section === 'hub' ? (
          <div data-testid="inapp-settings-hub">
            <HubWindow embedded onNavigateSection={setSection} />
            {/* Library grid density is a main-window preference, not a settings
                window page — kept here so mobile users can still reach it. */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sf-line bg-sf-card px-5 py-4">
              <div>
                <p className="text-[15px] font-semibold text-sf-text">Grid Density</p>
                <p className="mt-1 text-[13px] leading-[1.45] text-sf-muted">
                  Columns on mobile screens.
                </p>
              </div>
              <SegmentedControl
                ariaLabel="Grid Density"
                value={gridCompact ? 'compact' : 'cozy'}
                onChange={(value) => onChangeGridCompact(value === 'compact')}
                options={[
                  { value: 'cozy', label: '2-Col Cozy' },
                  { value: 'compact', label: '3-Col Compact' },
                ]}
              />
            </div>
          </div>
        ) : (
          renderDetail(section)
        )}
      </div>
    </div>
  );
}
