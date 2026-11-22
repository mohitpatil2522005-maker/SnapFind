//! Settings hub: the landing page. Rows are grouped by category ("Search & AI",
//! "Library", "App") and each opens its own section window
//! (`openSettingsWindow`). Rows are whole `<button>`s so they are
//! keyboard-reachable and entirely clickable.

import type { ReactNode } from 'react';

import type { MessageKey } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n';
import type { SettingsSection } from '@/tauri/settings-windows';
import { openSettingsWindow } from '@/tauri/settings-windows';
import {
  ChipIcon,
  EyeIcon,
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

/** Hub categories, in display order. */
const GROUPS: ReadonlyArray<{ name: MessageKey; sections: readonly HubSection[] }> = [
  { name: 'hub.group.search', sections: ['visual', 'meaning', 'ai'] },
  { name: 'hub.group.library', sections: ['folders', 'indexing'] },
  { name: 'hub.group.app', sections: ['general', 'language', 'about'] },
];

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

  const open = (section: HubSection) => () => {
    void openSettingsWindow(section, { title: t('app.title') });
  };

  return (
    <SettingsWindowShell title={t('hub.title')} subtitle={t('hub.subtitle')}>
      <div className="mt-8 space-y-7">
        {GROUPS.map((group) => (
          <section key={group.name} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-sf-muted">
              {t(group.name)}
            </h2>
            {group.sections.map((kind) => (
              <SettingRow
                key={kind}
                icon={rows[kind].icon}
                title={rows[kind].title}
                description={rows[kind].description}
                onClick={open(kind)}
              />
            ))}
          </section>
        ))}
      </div>

      <footer className="mt-8 rounded-2xl bg-sf-card px-6 py-4">
        <span className="text-[15px] text-sf-muted">{summary}</span>
      </footer>
    </SettingsWindowShell>
  );
}
