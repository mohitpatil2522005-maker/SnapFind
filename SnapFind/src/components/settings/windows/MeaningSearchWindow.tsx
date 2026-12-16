//! Search by meaning window: the semantic text-search toggle, the text
//! embedding model download row, and the on-device EmbeddingGemma index
//! (offline counterpart to the Jina text channel).

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import {
  buildLocalMeaningIndex,
  clearLocalMeaning,
  embedMeaningQuery,
  localMeaning$,
  refreshLocalMeaningStatus,
  stopLocalMeaningIndexing,
} from '@/state/local-meaning';
import { searchLocalMeaning, type LocalMeaningMatch } from '@/tauri/commands';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import {
  MODEL_REGISTRY,
  cancelModelDownload,
  modelDownloads,
  modelState,
  startModelDownload,
} from '@/state/model-downloads';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { TypeIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SettingsButton } from '../controls/SettingsButton';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import { ModelDownloadCard } from '../controls/ModelDownloadCard';

const EMBEDDING_MODEL_ID = MODEL_REGISTRY[1].id;

function MeaningThumb({ imageId }: { imageId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void loadThumbnail(imageId).then((dataUrl) => {
      if (alive) setUrl(dataUrl);
    });
    return () => {
      alive = false;
    };
  }, [imageId]);
  return url ? (
    <img src={url} alt="" className="h-16 w-16 rounded-lg object-cover" />
  ) : (
    <span className="block h-16 w-16 rounded-lg bg-sf-elevated" aria-hidden="true" />
  );
}

/**
 * On-device EmbeddingGemma index (webview inference, Rust cosine ranking):
 * the offline counterpart to the Jina text channel above. Vectors live in
 * local_meaning_embeddings; the model file comes from the download card.
 */
function LocalMeaningRow() {
  const { t } = useI18n();
  const local = useSelector(() => localMeaning$.get());
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<LocalMeaningMatch[] | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);

  useEffect(() => {
    void refreshLocalMeaningStatus();
  }, []);

  const status = local.status;
  const indexing = local.phase === 'indexing' || local.phase === 'loading';
  const description = status?.modelInstalled
    ? t('meaning.local.desc', {
        indexed: status.indexed,
        total: status.total,
      })
    : t('meaning.local.needModel');

  const runSearch = (): void => {
    if (!query.trim()) return;
    setSearchBusy(true);
    void embedMeaningQuery(query.trim())
      .then((embedding) => searchLocalMeaning(embedding, 24))
      .then(setMatches)
      .catch(() => setMatches([]))
      .finally(() => setSearchBusy(false));
  };

  return (
    <SettingRow
      as="div"
      icon={<TypeIcon />}
      testId="meaning-local-index"
      title={t('meaning.local.title')}
      description={description}
      footer={
        <span className="flex w-full flex-col gap-2">
          {local.error ? (
            <span role="alert" className="text-xs text-sf-danger">
              {local.error}
            </span>
          ) : null}
          {indexing ? (
            <span role="status" className="text-xs text-sf-muted">
              {t('meaning.local.building', { processed: local.processed })}
            </span>
          ) : null}
          <span className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') runSearch();
              }}
              placeholder={t('meaning.local.searchPlaceholder')}
              aria-label={t('meaning.local.searchPlaceholder')}
              disabled={!status?.modelInstalled || indexing}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
            />
            <SettingsButton
              variant="accent"
              disabled={!status?.modelInstalled || indexing || searchBusy || !query.trim()}
              onClick={runSearch}
            >
              {t('meaning.local.search')}
            </SettingsButton>
          </span>
          {matches ? (
            matches.length > 0 ? (
              <span className="flex flex-wrap gap-2" data-testid="local-meaning-results">
                {matches.map((match) => (
                  <MeaningThumb key={match.imageId} imageId={match.imageId} />
                ))}
              </span>
            ) : (
              <span className="text-xs text-sf-muted">{t('meaning.local.noMatches')}</span>
            )
          ) : null}
        </span>
      }
    >
      {indexing ? (
        <SettingsButton variant="danger" onClick={() => stopLocalMeaningIndexing()}>
          {t('meaning.local.stop')}
        </SettingsButton>
      ) : (
        <span className="flex items-center gap-2">
          <SettingsButton
            variant="accent"
            data-testid="local-meaning-build"
            disabled={!status?.modelInstalled}
            onClick={() => void buildLocalMeaningIndex()}
          >
            {t('meaning.local.build')}
          </SettingsButton>
          {(status?.indexed ?? 0) > 0 ? (
            <SettingsButton variant="ghost" onClick={() => void clearLocalMeaning()}>
              {t('meaning.local.clear')}
            </SettingsButton>
          ) : null}
        </span>
      )}
    </SettingRow>
  );
}

export function MeaningSearchWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const models = useSelector(() => modelDownloads.get());

  const meaningEnabled = state.meaning_search_enabled === 'true';
  const model = models[EMBEDDING_MODEL_ID] ?? modelState(EMBEDDING_MODEL_ID);

  return (
    <SettingsWindowShell
      title={t('section.meaning')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          as="div"
          icon={<TypeIcon />}
          testId={FOCUS.meaningToggle}
          title={t('meaning.toggle.title')}
          description={t('meaning.toggle.desc')}
          footer={<span className="text-xs text-sf-muted">{t('settings.sharedToggle')}</span>}
          children={
            <ToggleSwitch
              checked={meaningEnabled}
              label={t('meaning.toggle.title')}
              statusLabel={meaningEnabled ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) =>
                void updateSetting('meaning_search_enabled', String(checked))
              }
            />
          }
        />

        <ModelDownloadCard
          focusId={FOCUS.meaningModel}
          model={model}
          onDownload={() => void startModelDownload(EMBEDDING_MODEL_ID)}
          onCancel={() => cancelModelDownload(EMBEDDING_MODEL_ID)}
        />

        <LocalMeaningRow />
      </div>
    </SettingsWindowShell>
  );
}
