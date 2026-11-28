//! Header action buttons.
//!
//! The main window header is one compact toolbar: every action is a square,
//! icon-only button with an accessible name and a native tooltip. Labelled
//! buttons used to wrap onto three rows at desktop width and onto four rows on
//! a phone, so the header is deliberately icon-only at every size.
//!
//! The dark/light toggle and Settings are still two different controls: one
//! icon button that only switches the theme, one that only opens Settings,
//! separated by a divider. A screen reader gets distinct names ("Switch to dark
//! mode" vs "Settings"), and each has its own test id so the split cannot
//! silently regress.

import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { Button, type ButtonProps } from '@/components/ui/button';
import { FaceIcon, GearIcon, LayersIcon, MoonIcon, SunIcon } from '@/components/ui/icons';

export interface HeaderIconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children'
> {
  /** Accessible name *and* tooltip: the button itself only shows an icon. */
  label: string;
  variant?: ButtonProps['variant'];
  /** Toggle state, for the view buttons that switch a panel on and off. */
  pressed?: boolean;
  children: ReactNode;
}

/**
 * Square, icon-only header button. `label` becomes both the accessible name
 * and the hover tooltip, so hiding the text never hides the name. The button is
 * 32px on a phone (so all nine controls fit one row) and 36px from `sm` up.
 */
export function HeaderIconButton({
  label,
  variant = 'ghost',
  pressed,
  className,
  title,
  children,
  ...rest
}: HeaderIconButtonProps) {
  return (
    <Button
      size="sm"
      variant={variant}
      aria-label={label}
      aria-pressed={pressed}
      title={title ?? label}
      className={cn('size-8 shrink-0 px-0 sm:size-9', className)}
      {...rest}
    >
      {children}
    </Button>
  );
}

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
    <div className="ml-auto flex flex-wrap items-center justify-end gap-1 sm:gap-2">
      {children}

      <span
        aria-hidden="true"
        className="mx-0.5 hidden h-6 w-px shrink-0 bg-slate-200 sm:block dark:bg-slate-700"
      />

      <HeaderIconButton
        data-testid="toggle-groups"
        label={t('header.groups')}
        pressed={groupsOpen}
        onClick={onToggleGroups}
      >
        <LayersIcon className="size-4" />
      </HeaderIconButton>

      <HeaderIconButton
        data-testid="toggle-faces"
        label={t('header.faces')}
        pressed={facesOpen}
        onClick={onToggleFaces}
      >
        <FaceIcon className="size-4" />
      </HeaderIconButton>

      <span
        aria-hidden="true"
        className="mx-0.5 hidden h-6 w-px shrink-0 bg-slate-200 sm:block dark:bg-slate-700"
      />

      {/* Theme: its own button, its own icon, its own handler. */}
      <HeaderIconButton
        data-testid="theme-toggle"
        label={t('header.theme.switchTo', { mode: themeTarget })}
        pressed={isDark}
        onClick={onToggleTheme}
      >
        {isDark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
      </HeaderIconButton>

      {/* Settings: separate button, cog glyph, its own handler. */}
      <HeaderIconButton
        data-testid="open-settings"
        label={t('header.settings')}
        variant="secondary"
        onClick={onOpenSettings}
      >
        <GearIcon className="size-4" />
      </HeaderIconButton>
    </div>
  );
}
