//! Launch gate for every window.
//!
//! The gate is the only place that decides whether the app is reachable. It is
//! mounted in `main.tsx` around both the library shell and the settings SPA, so
//! a settings window cannot be used to bypass the launch sign-in. Local-only
//! mode is a first-class unlocked state: the library works without an account
//! and Settings → Account can add one later.

import type { ReactNode } from 'react';

import { useI18n } from '@/lib/i18n';
import { AppLogo } from '@/components/ui/icons';
import { AuthScreen } from './AuthScreen';
import { useAuth } from './AuthProvider';

export function AuthGate({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  if (status === 'unlocked' || status === 'local_only') return <>{children}</>;
  if (status === 'booting') return <BootPanel />;
  return <AuthScreen />;
}

function BootPanel() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 bg-sf-canvas px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-sf-text">
      <div className="flex size-16 items-center justify-center rounded-2xl border border-sf-line bg-sf-card shadow-sm">
        <AppLogo className="size-11 rounded-xl object-contain" />
      </div>
      <div className="space-y-1 text-center">
        <p className="text-lg font-semibold tracking-tight text-sf-text">SnapFind</p>
        <p className="text-xs font-medium text-sf-muted">
          Private On-Device Photo &amp; Text Search
        </p>
      </div>
      <div className="flex items-center gap-2 text-xs text-sf-muted" role="status">
        <span className="size-3.5 animate-spin rounded-full border-2 border-sf-accent border-t-transparent" />
        <span>{t('auth.gateBooting')}</span>
      </div>
    </div>
  );
}
