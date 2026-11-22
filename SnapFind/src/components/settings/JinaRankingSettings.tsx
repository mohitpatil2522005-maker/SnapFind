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
import { SettingsSection } from './SettingsSection';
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
        result.ok ? `Key works (${result.latencyMs} ms).` : `Key rejected: ${result.message}`,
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
    <SettingsSection
      title="AI ranking"
      description="Reorder search results by how well they actually answer the query, using Jina's embedding and reranking models."
    >
      <div className="space-y-4">
        {/* --- API key -------------------------------------------------------- */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <Label className="text-sm font-medium" htmlFor="jina-api-key">
            Jina API key
          </Label>
          <p className="text-xs text-slate-500 mb-3">
            Get one at jina.ai/api-dashboard/key-manager. The key is stored on this PC only and is
            never shown again after saving.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="jina-api-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={keyConfigured ? 'Key saved' : 'jina_...'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={saveKey} disabled={busy || !apiKeyInput.trim()}>
                {keyConfigured ? 'Replace key' : 'Save key'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={testKey}
                disabled={testing || !keyConfigured}
              >
                {testing ? 'Testing…' : 'Test connection'}
              </Button>
              {keyConfigured && (
                <Button size="sm" variant="ghost" onClick={removeKey}>
                  Remove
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
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <Label className="text-sm font-medium">
                Search the text in images by what it means
              </Label>
              <p className="text-xs text-slate-500">
                "invoice" also finds "receipt" and "factura"; "sign in" finds "log on". Works across
                100+ languages.
              </p>
              <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                The text read from your images is uploaded to Jina to build this index. Images
                themselves are not uploaded.
              </p>
            </div>
            <AiSwitch
              checked={status?.meaningEnabled ?? false}
              disabled={!keyConfigured}
              label="Search the text in images by what it means"
              onCheckedChange={(checked) => void toggle('meaning_search_enabled', checked)}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <Label className="text-sm font-medium">Search by what images look like</Label>
              <p className="text-xs text-slate-500">
                Finds "network diagram" or "bar chart" even when the image contains no such words.
              </p>
              <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                Small thumbnails of your images are uploaded to Jina to build the visual index.
              </p>
            </div>
            <AiSwitch
              checked={status?.visualEnabled ?? false}
              disabled={!keyConfigured}
              label="Search by what images look like"
              onCheckedChange={(checked) => void toggle('visual_search_enabled', checked)}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Re-rank the top results</Label>
              <p className="text-xs text-slate-500">
                Sends the query and the best candidates' text to the Jina reranker for a second
                opinion. Uses the same text as the meaning index.
              </p>
            </div>
            <AiSwitch
              checked={status?.rerankEnabled ?? true}
              disabled={!keyConfigured}
              label="Re-rank the top results"
              onCheckedChange={(checked) => void toggle('jina_rerank_enabled', checked)}
            />
          </div>
        </div>

        {/* --- Models --------------------------------------------------------- */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <label className="block">
            <span className="text-sm font-medium">Text embedding model</span>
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
            <span className="text-sm font-medium">Image embedding model</span>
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
            <span className="text-sm font-medium">Reranker model</span>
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

        {/* --- Index ---------------------------------------------------------- */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label className="text-sm font-medium">Meaning index</Label>
              <p className="text-xs text-slate-500">
                {status
                  ? `${status.textIndexed} text and ${status.imageIndexed} image vectors · ${status.pending} pending · ${status.failed} failed`
                  : 'No index yet.'}
              </p>
            </div>
            <div className="flex gap-2">
              {status?.isRunning ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void runIndexCommand(pauseSemanticIndex)}
                >
                  {status.isPaused ? 'Resume' : 'Pause'}
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() =>
                    void runIndexCommand(
                      status?.isPaused ? resumeSemanticIndex : startSemanticIndex,
                    )
                  }
                  disabled={!keyConfigured}
                >
                  {status?.isPaused ? 'Resume' : 'Build index'}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void runIndexCommand(rebuildSemanticIndex)}
                disabled={!keyConfigured}
              >
                Rebuild
              </Button>
            </div>
          </div>
          {status && totalIndexed > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              Vectors are stored locally in the SnapFind database. Rebuilding re-sends the content
              for changed images only.
            </p>
          )}
          {progress && (
            <p className="mt-2 text-xs text-slate-500">
              Indexing {progress.processed} of {progress.total}…
            </p>
          )}
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      </div>
    </SettingsSection>
  );
}
