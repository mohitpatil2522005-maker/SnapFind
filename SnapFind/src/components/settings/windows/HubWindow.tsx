//! Settings hub: the landing page. One button-row per section; each opens its
//! own window (`openSettingsWindow`). Rows are whole `<button>`s so they are
//! keyboard-reachable and entirely clickable.

import { useI18n } from '@/lib/i18n';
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

export function HubWindow() {
  const { t } = useI18n();
  const { folderCount, indexedImages, logicalProcessors } = useSettingsData();

  const summary = t('folders.summary', {
    folders: t('folders.count', { count: folderCount }),
    images: t('folders.imagesIndexed', { count: indexedImages }),
  });

  const open =
    (
      section:
        'general' | 'folders' | 'visual' | 'meaning' | 'indexing' | 'language' | 'ai' | 'about',
    ) =>
    () => {
      void openSettingsWindow(section, { title: t('app.title') });
    };

  return (
    <SettingsWindowShell title={t('hub.title')} subtitle={t('hub.subtitle')}>
      <div className="mt-8 space-y-3">
        <SettingRow
          icon={<KeyboardIcon />}
          title={t('section.general')}
          description={t('general.shortcut.desc')}
          onClick={open('general')}
        />
        <SettingRow
          icon={<FolderIcon />}
          title={t('section.folders')}
          description={t('folders.intro')}
          onClick={open('folders')}
        />
        <SettingRow
          icon={<EyeIcon />}
          title={t('section.visual')}
          description={t('visual.toggle.desc')}
          onClick={open('visual')}
        />
        <SettingRow
          icon={<TypeIcon />}
          title={t('section.meaning')}
          description={t('meaning.toggle.desc')}
          onClick={open('meaning')}
        />
        <SettingRow
          icon={<LayersIcon />}
          title={t('section.indexing')}
          description={t('indexing.workers.desc', { count: logicalProcessors })}
          onClick={open('indexing')}
        />
        <SettingRow
          icon={<GlobeIcon />}
          title={t('section.language')}
          description={t('language.desc')}
          onClick={open('language')}
        />
        <SettingRow
          icon={<ChipIcon />}
          title={t('section.ai')}
          description={t('ai.desc')}
          onClick={open('ai')}
        />
        <SettingRow
          icon={<SearchIcon />}
          title={t('section.about')}
          description={t('about.desc')}
          onClick={open('about')}
        />
      </div>

      <footer className="mt-6 rounded-2xl bg-sf-card px-6 py-4">
        <span className="text-[15px] text-sf-muted">{summary}</span>
      </footer>
    </SettingsWindowShell>
  );
}
