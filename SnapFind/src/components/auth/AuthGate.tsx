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
    <div className="flex min-h-full flex-col items-center justify-center gap-4 bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300">
      <AppLogo className="size-14 rounded-2xl object-contain" />
      <p role="status" className="text-sm">
        {t('auth.gateBooting')}
      </p>
    </div>
  );
}
