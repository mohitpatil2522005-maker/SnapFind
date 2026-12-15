//! Upgrade dialog visibility, mirroring the copy-dialog pattern
//! (`state/copy.ts`): any surface can call `openUpgradeDialog()` — the
//! dialog itself is mounted once in the app root (`main.tsx`).

import { observable } from '@legendapp/state';

export const upgrade$ = observable({ open: false });

export function openUpgradeDialog(): void {
  upgrade$.open.set(true);
}

export function closeUpgradeDialog(): void {
  upgrade$.open.set(false);
}
