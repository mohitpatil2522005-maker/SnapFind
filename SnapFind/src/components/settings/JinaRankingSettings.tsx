//! Semantic ranking settings (Jina AI).
//!
//! Wires the semantic IPC commands described in `docs/jina-semantic-search.md`
//! and `docs/semantic-search-jina.md`. The API key is write-only from the UI:
//! it is sent once to the backend and never read back.
//!
//! Three switches here send data to a third party and say so explicitly:
//! "Search by meaning" uploads the OCR text of indexed images, "Search by what
//! images look like" uploads 256 px thumbnails, and re-ranking sends query +
//! candidate text. All are off by default.
//!
//! Layout note: the panel uses the shared settings anatomy (`SettingRow` +
//! `ToggleSwitch`) instead of its own slider. The previous local switch styled
//! the *track* with `translate-x-full`, so the "on" state slid the whole pill
//! out of the card and past the window edge; the shared switch keeps its 44 px
//! track fixed and moves only the knob, which is also what every other section
//! window shows.

import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import {
  clearJinaApiKey,
  getSemanticStatus,
  pauseSemanticIndex,
  rebuildSemanticIndex,
  resumeSemanticIndex,
  setJinaApiKey,
  setSetting,
  testJinaConnection,
  startSemanticIndex,
} from '@/tauri/commands';
import { listenEmbeddingProgress } from '@/tauri/events';
import type { SemanticStatus } from '@/lib/db/types';
import { cn } from '@/lib/utils/cn';
import { EyeIcon, LayersIcon, TypeIcon } from '@/components/ui/icons';
import { SettingRow } from './controls/SettingRow';
import { SettingsButton } from './controls/SettingsButton';
import { ToggleSwitch } from './controls/ToggleSwitch';

const TEXT_MODELS = [
  { id: 'jina-embeddings-v5-text-nano', label: 'v5 Text Nano (239M, 768d)' },
  { id: 'jina-embeddings-v5-text-small', label: 'v5 Text Small (677M, 1024d)' },
];

const IMAGE_MODELS = [
  { id: 'jina-embeddings-v5-omni-nano', label: 'v5 Omni Nano (1.0B, 768d)' },
  { id: 'jina-embeddings-v5-omni-small', label: 'v5 Omni Small (1.66B, 1024d)' },
];

const RERANKER_MODELS = [
  { id: 'jina-reranker-v3.5', label: 'Reranker v3.5' },
  { id: 'jina-reranker-v3', label: 'Reranker v3' },
];

interface JinaRankingSettingsProps {
  /** Pre-seeded status so the section can render before the first fetch. */
  initialStatus?: SemanticStatus | null;
}

/** Shared card surface for this panel (same look as the other sections). */
function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'rounded-xl border border-sf-line bg-sf-card p-5 shadow-xs dark:shadow-none',
        className,
      )}
    >
      {children}
    </div>
  );
}

const FIELD_CLASS =
  'min-h-11 min-w-0 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text sm:min-h-9 ' +
  'placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-sf-accent';

export function JinaRankingSettings({ initialStatus = null }: JinaRankingSettingsProps) {
  const { t, fmt } = useI18n();
  const [status, setStatus] = useState<SemanticStatus | null>(initialStatus);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [testOk, setTestOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getSemanticStatus());
    } catch {
      // The backend may not expose the semantic commands yet; keep the last
      // known status and let the section render in its default state.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listenEmbeddingProgress((payload) => {
      setProgress({ processed: payload.processed, total: payload.total });
      if (payload.status === 'done' || payload.status === 'error') {
        setProgress(null);
        void refresh();
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [refresh]);

  const saveKey = async () => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await setJinaApiKey(apiKeyInput.trim()));
      setApiKeyInput('');
      setTestMessage(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const removeKey = async () => {
    setError(null);
    try {
      setStatus(await clearJinaApiKey());
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const testKey = async () => {
    setTesting(true);
    setTestMessage(null);
    setError(null);
    try {
      const result = await testJinaConnection();
      setTestOk(result.ok);
      setTestMessage(
        result.ok
          ? t('ai.testOk', { latency: fmt.number(result.latencyMs) })
          : t('ai.testRejected', { message: result.message }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const toggle = async (key: string, value: boolean) => {
    setError(null);
    try {
      await setSetting(key, String(value));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const chooseModel = async (key: string, value: string) => {
    setError(null);
    try {
      await setSetting(key, value);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runIndexCommand = async (fn: () => Promise<SemanticStatus>) => {
    setError(null);
    try {
      setStatus(await fn());
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const keyConfigured = status?.keyConfigured ?? false;
  const totalIndexed = (status?.textIndexed ?? 0) + (status?.imageIndexed ?? 0);
  const onOff = (checked: boolean) => (checked ? t('common.on') : t('common.off'));

  return (
    <div className="space-y-3">
      {/* --- API key -------------------------------------------------------- */}
      <Card className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="jina-api-key" className="block text-sm font-medium text-sf-text">
            {t('ai.jinaKeyLabel')}
          </label>
          <p className="text-xs leading-relaxed text-sf-muted">{t('ai.jinaKeyDesc')}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            id="jina-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={keyConfigured ? t('ai.keySaved') : 'jina_...'}
            value={apiKeyInput}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setApiKeyInput(e.target.value)}
            className={cn(FIELD_CLASS, 'flex-1 font-mono')}
          />
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SettingsButton
              variant="accent"
              className="px-3 py-1.5 text-sm"
              onClick={() => void saveKey()}
              disabled={busy || !apiKeyInput.trim()}
            >
              {keyConfigured ? t('ai.replaceKey') : t('ai.saveKey')}
            </SettingsButton>
            <SettingsButton
              className="px-3 py-1.5 text-sm"
              onClick={() => void testKey()}
              disabled={testing || !keyConfigured}
            >
              {testing ? t('ai.testing') : t('ai.testConnection')}
            </SettingsButton>
            {keyConfigured && (
              <SettingsButton
                variant="ghost"
                className="px-3 py-1.5 text-sm"
                onClick={() => void removeKey()}
              >
                {t('ai.remove')}
              </SettingsButton>
            )}
          </div>
        </div>
        {testMessage && (
          <p>
            <span
              className={
                testOk
                  ? 'inline-flex rounded-full bg-sf-badge-local-bg px-2.5 py-0.5 text-[11px] font-semibold text-sf-badge-local-text'
                  : 'inline-flex rounded-full bg-sf-danger px-2.5 py-0.5 text-[11px] font-semibold text-sf-on-danger'
              }
            >
              {testMessage}
            </span>
          </p>
        )}
        {status?.lastError && <p className="text-xs text-sf-danger">{status.lastError}</p>}
      </Card>

      {/* --- Channels ------------------------------------------------------- */}
      <SettingRow
        as="div"
        icon={<TypeIcon />}
        title={t('meaning.toggle.title')}
        description={t('meaning.toggle.desc')}
        footer={
          <span className="text-xs font-medium text-sf-warning">
            {t('ai.meaningUploadWarning')}
          </span>
        }
        trailing={
          <ToggleSwitch
            checked={status?.meaningEnabled ?? false}
            disabled={!keyConfigured}
            label={t('meaning.toggle.title')}
            statusLabel={onOff(status?.meaningEnabled ?? false)}
            onCheckedChange={(checked) => void toggle('meaning_search_enabled', checked)}
          />
        }
      />

      <SettingRow
        as="div"
        icon={<EyeIcon />}
        title={t('visual.toggle.title')}
        description={t('visual.toggle.desc')}
        footer={
          <span className="text-xs font-medium text-sf-warning">{t('ai.visualUploadWarning')}</span>
        }
        trailing={
          <ToggleSwitch
            checked={status?.visualEnabled ?? false}
            disabled={!keyConfigured}
            label={t('visual.toggle.title')}
            statusLabel={onOff(status?.visualEnabled ?? false)}
            onCheckedChange={(checked) => void toggle('visual_search_enabled', checked)}
          />
        }
      />

      <SettingRow
        as="div"
        icon={<LayersIcon />}
        title={t('ai.rerankTitle')}
        description={t('ai.rerankDesc')}
        trailing={
          <ToggleSwitch
            checked={status?.rerankEnabled ?? true}
            disabled={!keyConfigured}
            label={t('ai.rerankTitle')}
            statusLabel={onOff(status?.rerankEnabled ?? true)}
            onCheckedChange={(checked) => void toggle('jina_rerank_enabled', checked)}
          />
        }
      />

      {/* --- Models (advanced, collapsed by default) ------------------------ */}
      <details
        className="group rounded-xl border border-sf-line bg-sf-card p-5 shadow-xs dark:shadow-none"
        data-testid="jina-advanced-models"
      >
        <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-sf-text">
          <span>{t('ai.advancedModels')}</span>
          <span aria-hidden="true" className="text-xs text-sf-muted group-open:hidden">
            ▾
          </span>
          <span aria-hidden="true" className="hidden text-xs text-sf-muted group-open:inline">
            ▴
          </span>
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-sf-muted">{t('ai.advancedModelsHint')}</p>
        <div className="mt-3 space-y-4">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-sf-text">{t('ai.textModelLabel')}</span>
            <select
              value={status?.textModel ?? TEXT_MODELS[0].id}
              onChange={(e) => void chooseModel('jina_text_model', e.target.value)}
              className={cn(FIELD_CLASS, 'block w-full')}
            >
              {TEXT_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-sf-text">{t('ai.imageModelLabel')}</span>
            <select
              value={status?.imageModel ?? IMAGE_MODELS[0].id}
              onChange={(e) => void chooseModel('jina_omni_model', e.target.value)}
              className={cn(FIELD_CLASS, 'block w-full')}
            >
              {IMAGE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-sf-text">{t('ai.rerankerModelLabel')}</span>
            <select
              value={status?.rerankerModel ?? RERANKER_MODELS[0].id}
              onChange={(e) => void chooseModel('jina_reranker_model', e.target.value)}
              className={cn(FIELD_CLASS, 'block w-full')}
            >
              {RERANKER_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </details>

      {/* --- Index ---------------------------------------------------------- */}
      <SettingRow
        as="div"
        icon={<LayersIcon />}
        title={t('ai.indexTitle')}
        description={
          status
            ? t('ai.indexStatus', {
                text: fmt.number(status.textIndexed),
                image: fmt.number(status.imageIndexed),
                pending: fmt.number(status.pending),
                failed: fmt.number(status.failed),
              })
            : t('ai.noIndex')
        }
        footer={
          <>
            {status && totalIndexed > 0 && (
              <span className="block text-xs text-sf-muted">{t('ai.vectorsLocal')}</span>
            )}
            {progress && (
              <span className="mt-1 block text-xs text-sf-muted">
                {t('ai.indexProgress', { processed: progress.processed, total: progress.total })}
              </span>
            )}
          </>
        }
        trailing={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {status?.isRunning ? (
              <SettingsButton
                className="px-3 py-1.5 text-sm"
                onClick={() => void runIndexCommand(pauseSemanticIndex)}
              >
                {status.isPaused ? t('ai.resumeIndex') : t('ai.pauseIndex')}
              </SettingsButton>
            ) : (
              <SettingsButton
                variant="accent"
                className="px-3 py-1.5 text-sm"
                onClick={() =>
                  void runIndexCommand(status?.isPaused ? resumeSemanticIndex : startSemanticIndex)
                }
                disabled={!keyConfigured}
              >
                {status?.isPaused ? t('ai.resumeIndex') : t('ai.buildIndex')}
              </SettingsButton>
            )}
            <SettingsButton
              variant="ghost"
              className="px-3 py-1.5 text-sm"
              onClick={() => void runIndexCommand(rebuildSemanticIndex)}
              disabled={!keyConfigured}
            >
              {t('ai.rebuildIndex')}
            </SettingsButton>
          </div>
        }
      />

      {error && (
        <p role="alert" className="text-xs text-sf-danger">
          {error}
        </p>
      )}
    </div>
  );
}
