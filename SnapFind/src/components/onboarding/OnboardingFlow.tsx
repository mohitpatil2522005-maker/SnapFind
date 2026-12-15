//! First-run onboarding (docs/onboarding-plan.md screens 1–6, compact):
//! Welcome → Privacy → Folders → First search → Done.
//!
//! Shown once after sign-in (or local-only entry) until
//! `onboarding_completed` is set; Settings → About can replay it. The
//! folders step runs a real import through the existing command, and the
//! search step runs a real example query through the search store.

import { useEffect, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import { getSettings, importFolder, setSetting } from '@/tauri/commands';
import { runSearch, setQuery } from '@/state/search';
import { AppLogo } from '@/components/ui/icons';

const COMPLETED_KEY = 'onboarding_completed';
const STEP_KEY = 'onboarding_step';

const STEP_COUNT = 5;

export function OnboardingFlow({ onCompleted }: { onCompleted: () => void }) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [addedCount, setAddedCount] = useState<number | null>(null);
  const [folderError, setFolderError] = useState(false);
  const [busy, setBusy] = useState(false);

  // Resume where an interrupted first run left off.
  useEffect(() => {
    let alive = true;
    void getSettings()
      .then((saved) => {
        if (!alive || saved[COMPLETED_KEY] === 'true') return;
        const savedStep = Number(saved[STEP_KEY] ?? 0);
        if (Number.isFinite(savedStep) && savedStep > 0 && savedStep < STEP_COUNT) {
          setStep(savedStep);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const persistStep = (next: number): void => {
    setStep(next);
    void setSetting(STEP_KEY, String(next)).catch(() => undefined);
  };

  const finish = (): void => {
    void setSetting(COMPLETED_KEY, 'true')
      .catch(() => undefined)
      .finally(() => onCompleted());
  };

  const addFolder = async (): Promise<void> => {
    setBusy(true);
    setFolderError(false);
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const picked = await open({ directory: true, multiple: false });
      if (typeof picked !== 'string') return;
      const report = await importFolder(picked);
      setAddedCount(report.added);
    } catch {
      setFolderError(true);
    } finally {
      setBusy(false);
    }
  };

  const tryExampleSearch = (): void => {
    setQuery(t('onboarding.search.example'));
    void runSearch();
    persistStep(4);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('onboarding.welcome.title')}
      data-testid="onboarding-flow"
    >
      <div className="w-full max-w-md rounded-2xl border border-sf-line bg-sf-card p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-center gap-1.5" aria-hidden="true">
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <span
              key={index}
              className={
                index === step
                  ? 'h-2 w-6 rounded-full bg-sf-accent'
                  : 'h-2 w-2 rounded-full bg-sf-line'
              }
            />
          ))}
        </div>

        {step === 0 ? (
          <div className="space-y-3 text-center">
            <AppLogo className="mx-auto size-14 rounded-2xl" />
            <h2 className="text-xl font-semibold text-sf-text">{t('onboarding.welcome.title')}</h2>
            <p className="text-sm leading-relaxed text-sf-muted">{t('onboarding.welcome.desc')}</p>
          </div>
        ) : step === 1 ? (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-sf-text">{t('onboarding.privacy.title')}</h2>
            <p className="text-sm leading-relaxed text-sf-muted">{t('onboarding.privacy.desc')}</p>
          </div>
        ) : step === 2 ? (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-sf-text">{t('onboarding.folders.title')}</h2>
            <p className="text-sm leading-relaxed text-sf-muted">{t('onboarding.folders.desc')}</p>
            {addedCount !== null ? (
              <p role="status" className="text-sm text-sf-text">
                {t('onboarding.folders.added', { count: addedCount })}
              </p>
            ) : null}
            {folderError ? (
              <p role="alert" className="text-sm text-sf-danger">
                {t('onboarding.folders.error')}
              </p>
            ) : null}
            <button
              type="button"
              data-testid="onboarding-add-folder"
              disabled={busy}
              onClick={() => void addFolder()}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-[10px] border border-sf-line bg-sf-card px-5 text-sm font-medium text-sf-text hover:bg-sf-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus disabled:opacity-50"
            >
              {t('onboarding.folders.add')}
            </button>
          </div>
        ) : step === 3 ? (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-sf-text">{t('onboarding.search.title')}</h2>
            <p className="text-sm leading-relaxed text-sf-muted">{t('onboarding.search.desc')}</p>
            <button
              type="button"
              data-testid="onboarding-example-search"
              onClick={tryExampleSearch}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-[10px] bg-sf-accent-soft px-5 text-sm font-medium text-sf-accent hover:bg-sf-accent-soft/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus"
            >
              {t('onboarding.search.example')}
            </button>
          </div>
        ) : (
          <div className="space-y-3 text-center">
            <h2 className="text-lg font-semibold text-sf-text">{t('onboarding.done.title')}</h2>
            <p className="text-sm leading-relaxed text-sf-muted">{t('onboarding.done.desc')}</p>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={finish}
            className="min-h-11 rounded-lg px-3 text-sm font-medium text-sf-muted hover:text-sf-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus"
          >
            {t('onboarding.skip')}
          </button>
          <span className="flex items-center gap-2">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => persistStep(step - 1)}
                className="min-h-11 rounded-lg border border-sf-line bg-sf-card px-4 text-sm font-medium text-sf-text hover:bg-sf-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus"
              >
                {t('onboarding.back')}
              </button>
            ) : null}
            {step < STEP_COUNT - 1 ? (
              <button
                type="button"
                data-testid="onboarding-next"
                onClick={() => persistStep(step + 1)}
                className="inline-flex min-h-11 items-center justify-center rounded-[10px] bg-sf-accent px-5 text-sm font-semibold text-sf-on-accent hover:bg-sf-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus"
              >
                {t('onboarding.next')}
              </button>
            ) : (
              <button
                type="button"
                data-testid="onboarding-finish"
                onClick={finish}
                className="inline-flex min-h-11 items-center justify-center rounded-[10px] bg-sf-accent px-5 text-sm font-semibold text-sf-on-accent hover:bg-sf-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus"
              >
                {t('onboarding.finish')}
              </button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
