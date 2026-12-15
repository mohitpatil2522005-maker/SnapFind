//! Settings hub: the landing page. Rows are grouped by category ("Search &
//! AI", "Library", "App", "Advanced options") and each routes the one settings
//! window to that section (`openSettingsWindow` navigates in place). Rows are
//! whole `<button>`s so they are keyboard-reachable and entirely clickable.

import type { ReactNode } from 'react';

import type { MessageKey } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n';
import type { SettingsSection } from '@/tauri/settings-windows';
import { openSettingsWindow } from '@/tauri/settings-windows';
import {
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
import { SettingsWindowShell } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { useSettingsData } from '../useSettingsData';

type HubSection = Exclude<SettingsSection, 'hub'>;

/** Hub categories, in display order, each with a one-line explanation. */
const GROUPS: ReadonlyArray<{
  name: MessageKey;
  hint: MessageKey;
  sections: readonly HubSection[];
}> = [
  {
    name: 'hub.group.search',
    hint: 'hub.group.search.desc',
    sections: ['visual', 'meaning', 'faces'],
  },
  { name: 'hub.group.library', hint: 'hub.group.library.desc', sections: ['folders', 'indexing'] },
  {
    name: 'hub.group.app',
    hint: 'hub.group.app.desc',
    sections: ['general', 'language', 'account', 'about'],
  },
  {
    name: 'hub.group.advanced',
    hint: 'hub.group.advanced.desc',
    sections: ['advanced'],
  },
];

/**
 * Where the work happens: local model switches vs. the opt-in cloud ranking.
 * The badge is the fastest answer to "will my photos leave this PC?".
 */
const BADGES: Partial<Record<HubSection, { key: MessageKey; cloud: boolean }>> = {
  visual: { key: 'hub.badge.local', cloud: false },
  meaning: { key: 'hub.badge.local', cloud: false },
  faces: { key: 'hub.badge.local', cloud: false },
  advanced: { key: 'hub.badge.optional', cloud: true },
};

export interface HubWindowProps {
  /** Rendered inside the main window's in-app Settings (no window chrome). */
  embedded?: boolean;
  /** Section navigation for embedded rendering (parent owns the route). */
  onNavigateSection?: (section: HubSection) => void;
}

export function HubWindow({ embedded = false, onNavigateSection }: HubWindowProps = {}) {
  const { t } = useI18n();
  const { folderCount, indexedImages, logicalProcessors } = useSettingsData();

  const rows: Record<HubSection, { icon: ReactNode; title: string; description: string }> = {
    general: {
      icon: <KeyboardIcon />,
      title: t('section.general'),
      description: t('general.shortcut.desc'),
    },
    folders: {
      icon: <FolderIcon />,
      title: t('section.folders'),
      description: t('folders.intro'),
    },
    visual: {
      icon: <EyeIcon />,
      title: t('section.visual'),
      description: t('visual.toggle.desc'),
    },
    meaning: {
      icon: <TypeIcon />,
      title: t('section.meaning'),
      description: t('meaning.toggle.desc'),
    },
    faces: {
      icon: <FaceIcon />,
      title: t('section.faces'),
      description: t('face.subtitle'),
    },
    advanced: {
      icon: <ChipIcon />,
      title: t('section.advanced'),
      description: t('hub.group.advanced.desc'),
    },
    account: {
      icon: <UserIcon />,
      title: t('section.account'),
      description: t('account.subtitle'),
    },
    indexing: {
      icon: <LayersIcon />,
      title: t('section.indexing'),
      description: t('indexing.workers.desc', { count: logicalProcessors }),
    },
    language: {
      icon: <GlobeIcon />,
      title: t('section.language'),
      description: t('language.desc'),
    },
    about: {
      icon: <SearchIcon />,
      title: t('section.about'),
      description: t('about.desc'),
    },
  };

  const summary = t('folders.summary', {
    folders: t('folders.count', { count: folderCount }),
    images: t('folders.imagesIndexed', { count: indexedImages }),
  });

  // No title override: the window title follows the section ("SnapFind Settings
  // - Advanced") so the taskbar and Alt-Tab always say where you are.
  const open = (section: HubSection) => () => {
    if (onNavigateSection) {
      onNavigateSection(section);
    } else {
      void openSettingsWindow(section, {});
    }
  };

  return (
    <SettingsWindowShell embedded={embedded} title={t('hub.title')} subtitle={t('hub.subtitle')}>
      <div className="mt-8 space-y-8">
        {GROUPS.map((group) => (
          <section key={group.name} className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-sf-muted sm:text-xs">
                {t(group.name)}
              </h2>
              <p className="text-[13px] leading-[1.45] text-sf-muted">{t(group.hint)}</p>
            </div>
            <div className="space-y-4">
              {group.sections.map((kind) => {
                const badge = BADGES[kind];
                return (
                  <SettingRow
                    key={kind}
                    icon={rows[kind].icon}
                    title={rows[kind].title}
                    description={rows[kind].description}
                    onClick={open(kind)}
                    badge={
                      badge ? (
                        <span
                          data-testid={`badge-${kind}`}
                          className={
                            badge.cloud
                              ? 'pointer-events-none whitespace-nowrap rounded-full bg-sf-badge-optional-bg px-2.5 py-0.5 text-[11px] font-semibold text-sf-badge-optional-text'
                              : 'pointer-events-none whitespace-nowrap rounded-full bg-sf-badge-local-bg px-2.5 py-0.5 text-[11px] font-semibold text-sf-badge-local-text'
                          }
                        >
                          {t(badge.key)}
                        </span>
                      ) : undefined
                    }
                  />
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <footer className="mt-8 rounded-xl border border-sf-line bg-sf-card px-5 py-4 shadow-xs dark:shadow-none">
        <span className="text-[14px] text-sf-muted">{summary}</span>
      </footer>
    </SettingsWindowShell>
  );
}
