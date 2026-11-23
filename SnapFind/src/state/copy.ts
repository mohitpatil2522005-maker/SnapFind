//! Copy state: the "copy photos to a folder" flow (Legend-State).
//!
//! The backend copies originals byte for byte and never moves them, so this
//! store only tracks the UI: chosen destination, overwrite preference, the
//! confirmation step for system folders, and the per-file report.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { CopyReport } from '@/lib/db/types';

interface CopyState {
  open: boolean;
  ids: string[];
  destination: string | null;
  overwrite: boolean;
  busy: boolean;
  error: string | null;
  /** Last completed copy (summary shown in the dialog). */
  report: CopyReport | null;
  /** The destination is a system folder / drive root: ask before copying. */
  needsConfirmation: boolean;
  restrictedReason: CopyReport['restrictedReason'];
}

export const copy$ = observable<CopyState>({
  open: false,
  ids: [],
  destination: null,
  overwrite: false,
  busy: false,
  error: null,
  report: null,
  needsConfirmation: false,
  restrictedReason: null,
});

/** Open the dialog for the given photo ids. */
export function openCopyDialog(ids: string[], destination?: string): void {
  copy$.open.set(true);
  copy$.ids.set([...ids]);
  copy$.busy.set(false);
  copy$.error.set(null);
  copy$.report.set(null);
  copy$.needsConfirmation.set(false);
  copy$.restrictedReason.set(null);
  if (destination) {
    copy$.destination.set(destination);
  }
}

/** Close and forget the previous run (the destination is remembered). */
export function closeCopyDialog(): void {
  copy$.open.set(false);
  copy$.ids.set([]);
  copy$.busy.set(false);
  copy$.error.set(null);
  copy$.report.set(null);
  copy$.needsConfirmation.set(false);
  copy$.restrictedReason.set(null);
}

export function setCopyDestination(destination: string): void {
  copy$.destination.set(destination);
  copy$.needsConfirmation.set(false);
  copy$.restrictedReason.set(null);
  copy$.report.set(null);
}

export function setCopyOverwrite(overwrite: boolean): void {
  copy$.overwrite.set(overwrite);
}

/**
 * Run the copy. `allowSystemDirs` is only ever true after the user pressed
 * "Copy anyway" in the confirmation step.
 */
export async function runCopy(allowSystemDirs = false): Promise<void> {
  const ids = copy$.ids.get();
  const destination = copy$.destination.get();
  if (ids.length === 0 || !destination || copy$.busy.get()) return;

  copy$.busy.set(true);
  copy$.error.set(null);
  try {
    const report = await commands.copyImages({
      ids,
      destination,
      overwrite: copy$.overwrite.get(),
      allowSystemDirs,
    });
    if (report.requiresConfirmation) {
      copy$.needsConfirmation.set(true);
      copy$.restrictedReason.set(report.restrictedReason);
      copy$.report.set(null);
      return;
    }
    copy$.needsConfirmation.set(false);
    copy$.restrictedReason.set(null);
    copy$.report.set(report);
  } catch (err) {
    copy$.error.set(toAppError(err).userMessage);
  } finally {
    copy$.busy.set(false);
  }
}

/** Confirm a system destination and copy after all. */
export function confirmSystemCopy(): Promise<void> {
  return runCopy(true);
}

/** Back out of the system-folder confirmation. */
export function cancelSystemCopy(): void {
  copy$.needsConfirmation.set(false);
  copy$.restrictedReason.set(null);
}
