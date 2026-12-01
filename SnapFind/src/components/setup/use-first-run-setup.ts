//! First-run model setup decision.
//!
//! The popup is shown once per profile. `model_setup_done` lives in the existing
//! key/value settings table (no schema migration), and a failed settings read
//! keeps the dialog closed — a browser preview or a missing backend must never
//! produce a nag screen that cannot be dismissed.

import { useCallback, useEffect, useState } from 'react';

import { getSettings, setSetting } from '@/tauri/commands';

export const MODEL_SETUP_SETTING = 'model_setup_done';

export interface FirstRunSetup {
  open: boolean;
  /** Skip, Close or Done — persist the decision and close. */
  dismiss: () => void;
}

export function useFirstRunSetup(): FirstRunSetup {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getSettings()
      .then((settings) => {
        if (!cancelled && settings[MODEL_SETUP_SETTING] !== 'true') setOpen(true);
      })
      .catch(() => {
        // No settings backend (tests/browser preview): stay closed.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dismiss = useCallback(() => {
    setOpen(false);
    void setSetting(MODEL_SETUP_SETTING, 'true').catch(() => undefined);
  }, []);

  return { open, dismiss };
}
