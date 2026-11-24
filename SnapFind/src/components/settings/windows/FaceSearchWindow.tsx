//! Face search settings window: the opt-in switch, the two model files
//! (download / load / unload), the local indexer and the privacy note.
//!
//! Why a settings surface as well as the People view: the model files are ~39 MB
//! and the index can be rebuilt any time, so the place users look for "where do
//! I turn this on / is the model installed?" belongs with the other AI options.
//! Nothing is downloaded automatically — an already-downloaded model *is*
//! loaded automatically by the library window at start-up
//! (`autoLoadFaceEngine`), which is the "already installed, just use it" path
//! without a trip to the download button. This window reads the same files and
//! offers an explicit Load/Unload, but does not build a second engine: each
//! webview would hold its own ~40 MB of ONNX sessions.

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n, type MessageKey } from '@/lib/i18n';
import { setSetting } from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import {
  clearFaceIndex,
  downloadFaceModels,
  faces$,
  loadFaceEngine,
  loadPeople,
  refreshFaceModels,
  rebuildPeople,
  refreshFaceStatus,
  requestFaceEngineLoad,
  setFaceSearchEnabled,
  startFaceScan,
  stopFaceScan,
  unloadFaceEngine,
} from '@/state/faces';
import { FaceIcon, ModelIcon, LayersIcon, DownloadIcon, TrashIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SettingsButton } from '../controls/SettingsButton';
import { ProgressBar } from '../controls/ProgressBar';
import { ToggleSwitch } from '../controls/ToggleSwitch';

const DEFAULT_THRESHOLD = 0.36;

function parseThreshold(value: number | undefined): number {
  return Number.isFinite(value) ? Math.min(0.7, Math.max(0.2, value as number)) : DEFAULT_THRESHOLD;
}

export function FaceSearchWindow({ focusId }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t, fmt } = useI18n();

  const enabled = useSelector(() => faces$.enabled.get());
  const status = useSelector(() => faces$.status.get());
  const models = useSelector(() => faces$.models.get());
  const engineLoading = useSelector(() => faces$.engineLoading.get());
  const engineReady = useSelector(() => faces$.engineReady.get());
  const scanning = useSelector(() => faces$.scanning.get());
  const sessionScanned = useSelector(() => faces$.sessionScanned.get());
  const sessionFaces = useSelector(() => faces$.sessionFaces.get());
  const people = useSelector(() => faces$.people.get());
  const error = useSelector(() => faces$.error.get());
  const notice = useSelector(() => faces$.notice.get());

  const [draftThreshold, setDraftThreshold] = useState(DEFAULT_THRESHOLD);
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);

  useEffect(() => {
    void refreshFaceStatus();
    // Read what is on disk. The ONNX sessions are *not* built here: the library
    // window loads them at start-up, and a second copy in this webview would
    // take another ~40 MB. "Load models" (or turning the switch on) builds them
    // in this window only when the user asks for it.
    void refreshFaceModels();
  }, []);

  useEffect(() => {
    if (enabled) void loadPeople();
  }, [enabled]);

  useEffect(() => {
    if (status) setDraftThreshold(parseThreshold(status.threshold));
  }, [status]);

  // Two-step delete (Tauri webviews have no window.confirm) must expire.
  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  const scanned = status?.scannedImages ?? 0;
  const total = status?.totalImages ?? 0;
  const pending = status?.pendingImages ?? 0;
  const progress = total > 0 ? scanned / total : 0;

  const formatSize = (bytes: number): string => {
    if (bytes <= 0) return t('face.models.file.missing');
    const mb = bytes / (1024 * 1024);
    return `${fmt.number(mb, { maximumFractionDigits: mb >= 10 ? 0 : 1 })}\u00A0MB`;
  };

  const engineLabel = engineLoading
    ? t('face.models.loading')
    : engineReady
      ? t('face.models.loaded')
      : models.ready
        ? t('face.models.installed')
        : models.checked
          ? t('face.models.download')
          : t('face.models.checking');

  const fileLine = (name: string, installed: boolean, bytes: number): string =>
    `${name} · ${installed ? formatSize(bytes) : t('face.models.file.missing')}`;

  const modelDescription = models.downloading
    ? t('face.models.downloading')
    : models.ready
      ? t('face.engine.desc')
      : models.checked
        ? t('face.models.desc')
        : t('face.models.checking');

  return (
    <SettingsWindowShell
      title={t('section.faces')}
      subtitle={t('face.subtitle')}
      onBack={() => void openSettingsWindow('hub')}
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          as="div"
          icon={<FaceIcon />}
          testId={FOCUS.faceToggle}
          title={t('face.enable')}
          description={t('face.disabledHint')}
          footer={<span className="block text-xs text-sf-muted">{t('face.privacy')}</span>}
          children={
            <ToggleSwitch
              checked={enabled}
              label={t('face.enable')}
              statusLabel={enabled ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) => void setFaceSearchEnabled(checked)}
            />
          }
        />

        <SettingRow
          as="div"
          icon={<ModelIcon />}
          testId={FOCUS.faceEngine}
          title={t('face.engine.title')}
          description={modelDescription}
          footer={
            <>
              {models.files ? (
                <span className="block text-xs text-sf-muted" data-testid="face-model-files">
                  {fileLine(
                    t('face.models.file.detector'),
                    models.files.detector.installed,
                    models.files.detector.bytes,
                  )}
                  {' · '}
                  {fileLine(
                    t('face.models.file.recognizer'),
                    models.files.recognizer.installed,
                    models.files.recognizer.bytes,
                  )}
                </span>
              ) : null}
              {models.downloading || (!models.ready && models.progress > 0) ? (
                <span className="mt-2 block max-w-[520px]">
                  <ProgressBar
                    value={models.downloadedBytes}
                    max={Math.max(1, models.totalBytes)}
                    label={engineLabel}
                  />
                </span>
              ) : null}
              {models.ready ? (
                <span className="mt-2 block text-xs text-sf-muted">
                  {t('face.engine.autoload')}
                </span>
              ) : null}
              <span className="mt-2 block text-xs text-sf-muted">{t('face.models.license')}</span>
              {models.error ? (
                <span className="mt-2 block text-xs text-sf-danger">{models.error}</span>
              ) : null}
            </>
          }
          children={
            <span className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-xs text-sf-muted" data-testid="face-engine-status">
                {engineLabel}
              </span>
              {!models.ready ? (
                <SettingsButton
                  variant="accent"
                  icon={<DownloadIcon className="size-4" />}
                  disabled={models.downloading}
                  data-testid="face-download-models"
                  onClick={() => void downloadFaceModels()}
                >
                  {models.downloading ? t('face.models.downloading') : t('face.models.download')}
                </SettingsButton>
              ) : engineReady ? (
                <SettingsButton data-testid="face-unload-models" onClick={unloadFaceEngine}>
                  {t('face.models.unload')}
                </SettingsButton>
              ) : (
                <SettingsButton
                  variant="accent"
                  disabled={engineLoading}
                  data-testid="face-load-models"
                  onClick={() => {
                    void loadFaceEngine();
                    // The People view runs in the library window, which has its
                    // own ONNX sessions. Ask it to build them too, otherwise
                    // "Load models" here would not make face search work.
                    void requestFaceEngineLoad();
                  }}
                >
                  {engineLoading ? t('face.models.loading') : t('face.models.load')}
                </SettingsButton>
              )}
            </span>
          }
        />

        <SettingRow
          as="div"
          icon={<LayersIcon />}
          testId={FOCUS.faceIndex}
          title={t('face.scan.title')}
          description={
            enabled
              ? `${t('face.scan.progress', { scanned, total })} · ${t('face.scan.faces', {
                  count: status?.faces ?? 0,
                })} · ${t('face.scan.pending', { count: pending })}`
              : t('face.disabledHint')
          }
          footer={
            <>
              <span className="block max-w-[520px]">
                <ProgressBar
                  value={Math.round(progress * 1000)}
                  max={1000}
                  label={t('face.scan.progress', { scanned, total })}
                />
              </span>
              <span className="mt-1 block text-xs text-sf-muted">
                {scanning || engineLoading
                  ? t('face.scan.running', { scanned: sessionScanned, faces: sessionFaces })
                  : models.ready
                    ? t('face.scan.idle')
                    : t('face.modelsNeeded')}
              </span>
            </>
          }
          children={
            <span className="flex flex-wrap items-center justify-end gap-2">
              <SettingsButton
                disabled={!enabled || (!scanning && !models.ready)}
                data-testid="face-scan"
                onClick={() => (scanning ? stopFaceScan() : void startFaceScan())}
              >
                {scanning ? t('face.scan.stop') : t('face.scan.start')}
              </SettingsButton>
              <SettingsButton
                disabled={!enabled || scanning || people.length === 0 || rebuilding}
                data-testid="face-regroup"
                onClick={() => {
                  setRebuilding(true);
                  void rebuildPeople().finally(() => setRebuilding(false));
                }}
              >
                {t('face.people.rebuild')}
              </SettingsButton>
            </span>
          }
        />

        <SettingRow
          as="div"
          icon={<FaceIcon />}
          testId={FOCUS.faceThreshold}
          title={t('face.threshold.label')}
          description={t('face.threshold.hint')}
          footer={
            <span className="block text-xs text-sf-muted">
              {t('face.people.title', { count: status?.people ?? 0 })}
            </span>
          }
          children={
            <span className="flex flex-wrap items-center justify-end gap-2">
              <input
                type="range"
                min={0.2}
                max={0.7}
                step={0.01}
                value={draftThreshold}
                disabled={!enabled || savingThreshold}
                aria-label={t('face.threshold.label')}
                data-testid="face-threshold"
                onChange={(event) => setDraftThreshold(Number(event.target.value))}
                className="w-40 accent-sf-accent"
              />
              <span className="tabular-nums text-xs text-sf-muted">
                {draftThreshold.toFixed(2)}
              </span>
              <SettingsButton
                disabled={
                  !enabled ||
                  savingThreshold ||
                  draftThreshold === parseThreshold(status?.threshold)
                }
                data-testid="face-apply-threshold"
                onClick={() => {
                  setSavingThreshold(true);
                  void setSetting('face_person_threshold', draftThreshold.toFixed(2))
                    .then(() => rebuildPeople())
                    .then(() => refreshFaceStatus())
                    .finally(() => setSavingThreshold(false));
                }}
              >
                {t('face.threshold.apply')}
              </SettingsButton>
            </span>
          }
        />

        <SettingRow
          as="div"
          icon={<TrashIcon />}
          testId={FOCUS.faceData}
          title={t('face.clear.button')}
          description={t('face.clear.desc')}
          children={
            <SettingsButton
              variant="danger"
              data-testid="face-clear-index"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                setConfirmClear(false);
                void clearFaceIndex();
              }}
            >
              {confirmClear ? t('face.clear.confirm') : t('face.clear.button')}
            </SettingsButton>
          }
        />
      </div>

      {notice ? (
        <p className="mt-6 rounded-xl bg-sf-card px-4 py-3 text-sm text-sf-text" role="status">
          {t(notice as MessageKey)}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 rounded-xl bg-sf-card px-4 py-3 text-sm text-sf-danger" role="alert">
          {error}
        </p>
      ) : null}
    </SettingsWindowShell>
  );
}
