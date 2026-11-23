//! Header action buttons.
//!
//! The dark/light toggle and Settings are deliberately two different controls:
//! one icon button that only switches the theme, one labelled button that only
//! opens Settings, separated by a divider. A screen reader gets distinct names
//! ("Switch to dark mode" vs "Settings"), and each has its own test id so the
//! split cannot silently regress.

import type { ReactNode } from 'react';

import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { FaceIcon, GearIcon, LayersIcon, MoonIcon, SunIcon } from '@/components/ui/icons';

export interface HeaderActionsProps {
  /** The theme currently in effect. */
  isDark: boolean;
  /** Label of the mode the theme button would switch to. */
  themeTarget: string;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  groupsOpen: boolean;
  onToggleGroups: () => void;
  facesOpen: boolean;
  onToggleFaces: () => void;
  /** Capture / import buttons, rendered before the divider. */
  children?: ReactNode;
}

export function HeaderActions({
  isDark,
  themeTarget,
  onToggleTheme,
  onOpenSettings,
  groupsOpen,
  onToggleGroups,
  facesOpen,
  onToggleFaces,
  children,
}: HeaderActionsProps) {
  const { t } = useI18n();

  return (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {children}

      <Button
        size="sm"
        variant="ghost"
        aria-pressed={groupsOpen}
        data-testid="toggle-groups"
        onClick={onToggleGroups}
        title={t('groups.title')}
      >
        <LayersIcon className="size-4" />
        <span className="hidden md:inline">{t('header.groups')}</span>
      </Button>

      <Button
        size="sm"
        variant="ghost"
        aria-pressed={facesOpen}
        data-testid="toggle-faces"
        onClick={onToggleFaces}
        title={t('face.title')}
      >
        <FaceIcon className="size-4" />
        <span className="hidden md:inline">{t('header.faces')}</span>
      </Button>

      <span
        aria-hidden="true"
        className="mx-0.5 hidden h-6 w-px bg-slate-200 sm:block dark:bg-slate-700"
      />

      {/* Theme: its own button, its own icon, its own handler. */}
      <Button
        size="sm"
        variant="ghost"
        onClick={onToggleTheme}
        aria-label={t('header.theme.switchTo', { mode: themeTarget })}
        aria-pressed={isDark}
        data-testid="theme-toggle"
        title={t('header.theme.switchTo', { mode: themeTarget })}
      >
        {isDark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
        <span className="hidden sm:inline">{themeTarget}</span>
      </Button>

      {/* Settings: separate button, gear icon, always labelled. */}
      <Button
        size="sm"
        variant="secondary"
        onClick={onOpenSettings}
        aria-label={t('header.settings')}
        data-testid="open-settings"
        title={t('header.settings')}
      >
        <GearIcon className="size-4" />
        <span>{t('header.settings')}</span>
      </Button>
    </div>
  );
}
