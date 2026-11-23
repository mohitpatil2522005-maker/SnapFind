//! Semantic ranking settings (Jina AI).
//!
//! Wires the semantic IPC commands described in `docs/jina-semantic-search.md`
//! and `docs/semantic-search-jina.md`. The API key is write-only from the UI:
//! it is sent once to the backend and never read back.
//!
//! Two switches here send data to a third party and say so explicitly:
//! "Search by meaning" uploads the OCR text of indexed images, and "Search by
//! what images look like" uploads 256 px thumbnails. Both are off by default.

import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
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

/**
 * Local switch.
 *
 * The shared `src/components/ui/switch.tsx` primitive is mid-refactor: the
 * committed Radix version takes `onCheckedChange`, the in-flight native
 * version takes `onChange`. Rather than depend on whichever shape wins, this
 * section renders its own checkbox with the same look, so the panel works
 * either way. Replace with the shared `Switch` once its prop API is stable.
 */
function AiSwitch({
  checked,
  disabled,
  onCheckedChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
}) {
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onCheckedChange(event.target.checked);
  };

  return (
    <label className="inline-flex items-center cursor-pointer rounded-full border-2 border-transparent transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-indigo-500 focus-within:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={handleChange}
        className="sr-only peer"
      />
      <span
        className={`inline-block h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 peer-focus-visible:ring-offset-2 ${
          checked ? 'translate-x-full bg-indigo-600' : 'bg-slate-200 dark:bg-slate-700'
        }`}
      >
        <span className="sr-only">{label}</span>
      </span>
    </label>
  );
}

export function JinaRankingSettings({ initialStatus = null }: JinaRankingSettingsProps) {
  const { t, fmt } = useI18n();
  const [status, setStatus] = useState<SemanticStatus | null>(initialStatus);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<string | null>(null);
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
    void listenEmbeddingProgress((payload) => {
      setProgress({ processed: payload.processed, total: payload.total });
      if (payload.status === 'done' || payload.status === 'error') {
        setProgress(null);
        void refresh();
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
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

  return (
    <div className="space-y-4">
      {/* --- API key -------------------------------------------------------- */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <Label className="text-sm font-medium" htmlFor="jina-api-key">
          {t('ai.jinaKeyLabel')}
        </Label>
        <p className="text-xs text-slate-500 mb-3">{t('ai.jinaKeyDesc')}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            id="jina-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={keyConfigured ? t('ai.keySaved') : 'jina_...'}
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={saveKey} disabled={busy || !apiKeyInput.trim()}>
              {keyConfigured ? t('ai.replaceKey') : t('ai.saveKey')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={testKey}
              disabled={testing || !keyConfigured}
            >
              {testing ? t('ai.testing') : t('ai.testConnection')}
            </Button>
            {keyConfigured && (
              <Button size="sm" variant="ghost" onClick={removeKey}>
                {t('ai.remove')}
              </Button>
            )}
          </div>
        </div>
        {testMessage && (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{testMessage}</p>
        )}
        {status?.lastError && (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{status.lastError}</p>
        )}
      </div>

      {/* --- Channels ------------------------------------------------------- */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <Label className="text-sm font-medium">{t('meaning.toggle.title')}</Label>
            <p className="text-xs text-slate-500">{t('meaning.toggle.desc')}</p>
            <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
              {t('ai.meaningUploadWarning')}
            </p>
          </div>
          <AiSwitch
            checked={status?.meaningEnabled ?? false}
            disabled={!keyConfigured}
            label={t('meaning.toggle.title')}
            onCheckedChange={(checked) => void toggle('meaning_search_enabled', checked)}
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <Label className="text-sm font-medium">{t('visual.toggle.title')}</Label>
            <p className="text-xs text-slate-500">{t('visual.toggle.desc')}</p>
            <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
              {t('ai.visualUploadWarning')}
            </p>
          </div>
          <AiSwitch
            checked={status?.visualEnabled ?? false}
            disabled={!keyConfigured}
            label={t('visual.toggle.title')}
            onCheckedChange={(checked) => void toggle('visual_search_enabled', checked)}
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <Label className="text-sm font-medium">{t('ai.rerankTitle')}</Label>
            <p className="text-xs text-slate-500">{t('ai.rerankDesc')}</p>
          </div>
          <AiSwitch
            checked={status?.rerankEnabled ?? true}
            disabled={!keyConfigured}
            label={t('ai.rerankTitle')}
            onCheckedChange={(checked) => void toggle('jina_rerank_enabled', checked)}
          />
        </div>
      </div>

      {/* --- Models (advanced, collapsed by default) ------------------------ */}
      <details
        className="group rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
        data-testid="jina-advanced-models"
      >
        <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
          <span>{t('ai.advancedModels')}</span>
          <span className="text-xs text-slate-400 group-open:hidden">▾</span>
          <span className="hidden text-xs text-slate-400 group-open:inline">▴</span>
        </summary>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {t('ai.advancedModelsHint')}
        </p>
        <div className="mt-3 space-y-4">
          <label className="block">
            <span className="text-sm font-medium">{t('ai.textModelLabel')}</span>
            <select
              value={status?.textModel ?? TEXT_MODELS[0].id}
              onChange={(e) => void chooseModel('jina_text_model', e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {TEXT_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium">{t('ai.imageModelLabel')}</span>
            <select
              value={status?.imageModel ?? IMAGE_MODELS[0].id}
              onChange={(e) => void chooseModel('jina_omni_model', e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {IMAGE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium">{t('ai.rerankerModelLabel')}</span>
            <select
              value={status?.rerankerModel ?? RERANKER_MODELS[0].id}
              onChange={(e) => void chooseModel('jina_reranker_model', e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Label className="text-sm font-medium">{t('ai.indexTitle')}</Label>
            <p className="text-xs text-slate-500">
              {status
                ? t('ai.indexStatus', {
                    text: fmt.number(status.textIndexed),
                    image: fmt.number(status.imageIndexed),
                    pending: fmt.number(status.pending),
                    failed: fmt.number(status.failed),
                  })
                : t('ai.noIndex')}
            </p>
          </div>
          <div className="flex gap-2">
            {status?.isRunning ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runIndexCommand(pauseSemanticIndex)}
              >
                {status.isPaused ? t('ai.resumeIndex') : t('ai.pauseIndex')}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() =>
                  void runIndexCommand(status?.isPaused ? resumeSemanticIndex : startSemanticIndex)
                }
                disabled={!keyConfigured}
              >
                {status?.isPaused ? t('ai.resumeIndex') : t('ai.buildIndex')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void runIndexCommand(rebuildSemanticIndex)}
              disabled={!keyConfigured}
            >
              {t('ai.rebuildIndex')}
            </Button>
          </div>
        </div>
        {status && totalIndexed > 0 && (
          <p className="mt-2 text-xs text-slate-500">{t('ai.vectorsLocal')}</p>
        )}
        {progress && (
          <p className="mt-2 text-xs text-slate-500">
            {t('ai.indexProgress', { processed: progress.processed, total: progress.total })}
          </p>
        )}
      </div>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}
