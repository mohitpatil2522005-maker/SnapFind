//! Hash/label router for the settings SPA (docs/settings-windows-plan.md §3):
//! the settings window boots this bundle; the host decides what to render from
//! `location.hash` (`#/settings/<section>[/<focusId>]`), falling back to the
//! webview label (`settings` → hub, `settings-<section>` → section). Unknown
//! or missing routes render the hub.
//!
//! Sections are routes, not windows: the library window asks an already-open
//! settings window to switch section through `settings://navigate`, and the
//! host keeps the OS title in step with the route. Windows mount their own
//! `I18nProvider` (see `main.tsx`) so every open window flips language together.

import { useEffect, useState, type ReactNode } from 'react';

import { useI18n, type MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import {
  listenSettingsNavigate,
  openSettingsWindow,
  parseSettingsRoute,
  setCurrentSettingsTitle,
  type SettingsRoute,
  type SettingsSection,
} from '@/tauri/settings-windows';
import { loadSettings } from '@/state/settings';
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
import { HubWindow } from './windows/HubWindow';
import { GeneralWindow } from './windows/GeneralWindow';
import { FoldersWindow } from './windows/FoldersWindow';
import { VisualSearchWindow } from './windows/VisualSearchWindow';
import { MeaningSearchWindow } from './windows/MeaningSearchWindow';
import { FaceSearchWindow } from './windows/FaceSearchWindow';
import { IndexingWindow } from './windows/IndexingWindow';
import { LanguageWindow } from './windows/LanguageWindow';
import { AboutWindow } from './windows/AboutWindow';
import { AdvancedWindow } from './windows/AdvancedWindow';
import { AccountWindow } from './windows/AccountWindow';

const TABLET_RAIL_GROUPS: ReadonlyArray<{
  heading: MessageKey;
  items: ReadonlyArray<{ id: Exclude<SettingsSection, 'hub'>; label: MessageKey; icon: ReactNode }>;
}> = [
  {
    heading: 'hub.group.search',
    items: [
      { id: 'visual', label: 'section.visual', icon: <EyeIcon className="size-4" /> },
      { id: 'meaning', label: 'section.meaning', icon: <TypeIcon className="size-4" /> },
      { id: 'faces', label: 'section.faces', icon: <FaceIcon className="size-4" /> },
    ],
  },
  {
    heading: 'hub.group.library',
    items: [
      { id: 'folders', label: 'section.folders', icon: <FolderIcon className="size-4" /> },
      { id: 'indexing', label: 'section.indexing', icon: <LayersIcon className="size-4" /> },
    ],
  },
  {
    heading: 'hub.group.app',
    items: [
      { id: 'general', label: 'section.general', icon: <KeyboardIcon className="size-4" /> },
      { id: 'language', label: 'section.language', icon: <GlobeIcon className="size-4" /> },
      { id: 'account', label: 'section.account', icon: <UserIcon className="size-4" /> },
      { id: 'about', label: 'section.about', icon: <SearchIcon className="size-4" /> },
    ],
  },
  {
    heading: 'hub.group.advanced',
    items: [{ id: 'advanced', label: 'section.advanced', icon: <ChipIcon className="size-4" /> }],
  },
];

function TabletSettingsRail({
  active,
  collapsed,
  onToggleCollapse,
}: {
  active: SettingsSection;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t('hub.title')}
      className={cn(
        'sf-settings-surface hidden shrink-0 flex-col border-e border-sf-line bg-sf-card p-3 transition-[width] duration-200 md:flex lg:hidden',
        collapsed ? 'w-[72px]' : 'w-[240px]',
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        {!collapsed ? (
          <button
            type="button"
            onClick={() => void openSettingsWindow('hub')}
            className={cn(
              'truncate text-start text-sm font-semibold text-sf-text hover:text-sf-accent',
              active === 'hub' && 'text-sf-accent',
            )}
          >
            {t('hub.title')}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand settings rail' : 'Collapse settings rail'}
          className="ms-auto flex size-9 items-center justify-center rounded-lg text-sf-muted hover:bg-sf-card-hover hover:text-sf-text"
        >
          <ChevronLeftIcon
            className={cn('size-4 transition-transform', collapsed && 'rotate-180')}
          />
        </button>
      </div>

      <nav className="space-y-4 overflow-y-auto">
        {TABLET_RAIL_GROUPS.map((group) => (
          <div key={group.heading} className="space-y-1">
            {!collapsed ? (
              <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-sf-muted">
                {t(group.heading)}
              </p>
            ) : null}
            {group.items.map((item) => {
              const selected = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void openSettingsWindow(item.id)}
                  title={collapsed ? t(item.label) : undefined}
                  aria-current={selected ? 'page' : undefined}
                  className={cn(
                    'flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-medium transition-colors',
                    collapsed && 'justify-center px-0',
                    selected
                      ? 'bg-sf-accent-soft text-sf-accent'
                      : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
                  )}
                >
                  <span className="shrink-0">{item.icon}</span>
                  {!collapsed ? <span className="truncate">{t(item.label)}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

function SectionRouter({ route }: { route: SettingsRoute }) {
  switch (route.kind) {
    case 'general':
      return <GeneralWindow focusId={route.focusId ?? null} />;
    case 'folders':
      return <FoldersWindow focusId={route.focusId ?? null} />;
    case 'visual':
      return <VisualSearchWindow focusId={route.focusId ?? null} />;
    case 'meaning':
      return <MeaningSearchWindow focusId={route.focusId ?? null} />;
    case 'faces':
      return <FaceSearchWindow focusId={route.focusId ?? null} />;
    case 'indexing':
      return <IndexingWindow focusId={route.focusId ?? null} />;
    case 'language':
      return <LanguageWindow focusId={route.focusId ?? null} />;
    case 'about':
      return <AboutWindow focusId={route.focusId ?? null} />;
    case 'advanced':
      return <AdvancedWindow focusId={route.focusId ?? null} />;
    case 'account':
      return <AccountWindow focusId={route.focusId ?? null} />;
    case 'hub':
      return <HubWindow />;
  }
}

export function SettingsWindowHost() {
  const [route, setRoute] = useState<SettingsRoute | null>(() =>
    parseSettingsRoute(window.location.hash),
  );
  const [railCollapsed, setRailCollapsed] = useState(false);

  useEffect(() => {
    // Hydrate settings once on mount (hub + sections both need them).
    void loadSettings();
    const onHashChange = () => {
      setRoute(parseSettingsRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);

    // The library window can ask this window to show another section instead of
    // opening a second settings window.
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSettingsNavigate((hash) => {
      if (window.location.hash !== hash) window.location.hash = hash;
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Taskbar/Alt-Tab name follows the visible section ("SnapFind Settings - …").
  useEffect(() => {
    void setCurrentSettingsTitle(route?.kind ?? 'hub');
  }, [route?.kind]);

  const activeKind: SettingsSection = route?.kind ?? 'hub';

  return (
    <div className="sf-settings-surface flex min-h-screen bg-sf-canvas">
      <TabletSettingsRail
        active={activeKind}
        collapsed={railCollapsed}
        onToggleCollapse={() => setRailCollapsed((prev) => !prev)}
      />
      <div className="min-w-0 flex-1">
        {route ? <SectionRouter route={route} /> : <HubWindow />}
      </div>
    </div>
  );
}
