//! Settings hub: the landing page. Rows are grouped by category ("Search & AI",
//! "Library", "App") and each routes the one settings window to that section
//! (`openSettingsWindow` navigates in place). Rows are whole `<button>`s so they
//! are keyboard-reachable and entirely clickable.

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
    sections: ['visual', 'meaning', 'faces', 'ai'],
  },
  { name: 'hub.group.library', hint: 'hub.group.library.desc', sections: ['folders', 'indexing'] },
  { name: 'hub.group.app', hint: 'hub.group.app.desc', sections: ['general', 'language', 'about'] },
];

/**
 * Where the work happens: local model switches vs. the opt-in cloud ranking.
 * The badge is the fastest answer to "will my photos leave this PC?".
 */
const BADGES: Partial<Record<HubSection, { key: MessageKey; cloud: boolean }>> = {
  visual: { key: 'hub.badge.local', cloud: false },
  meaning: { key: 'hub.badge.local', cloud: false },
  faces: { key: 'hub.badge.local', cloud: false },
  ai: { key: 'hub.badge.cloud', cloud: true },
};

export function HubWindow() {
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
    ai: {
      icon: <ChipIcon />,
      title: t('section.ai'),
      description: t('ai.desc'),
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
  // - AI ranking") so the taskbar and Alt-Tab always say where you are.
  const open = (section: HubSection) => () => {
    void openSettingsWindow(section, {});
  };

  return (
    <SettingsWindowShell title={t('hub.title')} subtitle={t('hub.subtitle')}>
      <div className="mt-8 space-y-7">
        {GROUPS.map((group) => (
          <section key={group.name} className="space-y-3">
            <div className="space-y-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-sf-muted">
                {t(group.name)}
              </h2>
              <p className="text-[13px] text-sf-muted">{t(group.hint)}</p>
            </div>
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
                            ? 'pointer-events-none whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                            : 'pointer-events-none whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                        }
                      >
                        {t(badge.key)}
                      </span>
                    ) : undefined
                  }
                />
              );
            })}
          </section>
        ))}
      </div>

      <footer className="mt-8 rounded-2xl bg-sf-card px-6 py-4">
        <span className="text-[15px] text-sf-muted">{summary}</span>
      </footer>
    </SettingsWindowShell>
  );
}
