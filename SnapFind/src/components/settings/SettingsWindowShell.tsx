//! Chrome shared by every settings window: product mark + app title in the
//! header, big page title, optional "All settings" back control (section
//! windows), and the dark canvas the settings design calls for.

import type { ReactNode } from 'react';

import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { AppLogo, ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';

export interface SettingsWindowShellProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Section windows get a back control that re-opens the hub. */
  onBack?: () => void;
  /**
   * Rendered inside the main window (mobile-first in-app Settings) instead of
   * the standalone settings window: no app header row and no page title (the
   * host owns both), settings-surface tokens still apply.
   */
  embedded?: boolean;
  children: ReactNode;
}

export function SettingsSectionHeading({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        'mb-3 mt-8 text-[11px] font-semibold uppercase tracking-[0.08em] text-sf-muted sm:text-xs',
        className,
      )}
    >
      {children}
    </h2>
  );
}

export function SettingsWindowShell({
  title,
  subtitle,
  onBack,
  embedded = false,
  children,
}: SettingsWindowShellProps) {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        'sf-settings-surface text-sf-text antialiased',
        !embedded && 'min-h-screen bg-sf-canvas',
      )}
    >
      {!embedded ? (
        <header className="mx-auto flex w-full max-w-[960px] items-center gap-3 px-4 pt-5 md:px-8 md:pt-7 lg:px-10">
          <AppLogo className="size-10 shrink-0 rounded-xl" />
          <span className="text-[18px] font-semibold tracking-tight text-sf-text">
            {t('app.title')}
          </span>
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className={cn(
                'ms-auto hidden min-h-10 items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-sf-muted md:inline-flex',
                'hover:bg-sf-card hover:text-sf-text',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
              )}
            >
              <ChevronRightIcon className="size-4 rotate-180 rtl:rotate-0" />
              {t('nav.backToHub')}
            </button>
          ) : null}
        </header>
      ) : null}

      <main
        className={cn(
          !embedded && 'mx-auto w-full max-w-[960px] px-4 pb-16 md:px-8 lg:px-10',
          embedded && 'w-full pb-10',
        )}
      >
        {!embedded ? (
          <div className="mt-6 flex items-center gap-2.5 md:mt-8">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                aria-label={t('nav.backToHub')}
                className={cn(
                  'flex size-11 shrink-0 items-center justify-center rounded-xl border border-sf-line bg-sf-card text-sf-text md:hidden',
                  'hover:bg-sf-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
                )}
              >
                <ChevronLeftIcon className="size-5 rtl:rotate-180" />
              </button>
            ) : null}
            <h1 className="text-[28px] font-bold leading-tight tracking-tight text-sf-text md:text-[32px]">
              {title}
            </h1>
          </div>
        ) : null}
        {subtitle ? (
          <p
            className={cn(
              'max-w-[72ch] text-[13px] leading-[1.45] text-sf-muted md:text-[14px]',
              !embedded && 'mt-2',
            )}
          >
            {subtitle}
          </p>
        ) : null}
        {children}
      </main>
    </div>
  );
}

/** Section window props (routed by `SettingsWindowHost`). */
export interface SectionWindowProps {
  focusId?: string | null;
  /** Render inside the main window's Settings view instead of its own window. */
  embedded?: boolean;
  /** Back-to-hub handler for embedded rendering (parent owns navigation). */
  embeddedOnBack?: () => void;
}
