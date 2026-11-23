//! "Copy look-alike photos into folders" flow (Legend-State).
//!
//! The user starts from a visual search result; the backend first *plans* how
//! those matches split into look-alike folders (dry run), then copies each
//! group into its own sub-folder of the chosen destination. Originals are only
//! ever read, and system destinations need an explicit confirmation.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { CopyGroupsReport, SimilarFoldersPlan } from '@/lib/db/types';

interface GroupCopyState {
  open: boolean;
  imageIds: string[];
  destination: string | null;
  overwrite: boolean;
  planning: boolean;
  plan: SimilarFoldersPlan | null;
  planError: string | null;
  busy: boolean;
  error: string | null;
  report: CopyGroupsReport | null;
  needsConfirmation: boolean;
  restrictedReason: CopyGroupsReport['restrictedReason'];
}

export const groupCopy$ = observable<GroupCopyState>({
  open: false,
  imageIds: [],
  destination: null,
  overwrite: false,
  planning: false,
  plan: null,
  planError: null,
  busy: false,
  error: null,
  report: null,
  needsConfirmation: false,
  restrictedReason: null,
});

function resetRun(): void {
  groupCopy$.plan.set(null);
  groupCopy$.planError.set(null);
  groupCopy$.planning.set(false);
  groupCopy$.busy.set(false);
  groupCopy$.error.set(null);
  groupCopy$.report.set(null);
  groupCopy$.needsConfirmation.set(false);
  groupCopy$.restrictedReason.set(null);
}

/** Open the dialog for the photos currently shown as visual matches. */
export function openGroupCopy(imageIds: string[]): void {
  groupCopy$.open.set(true);
  groupCopy$.imageIds.set([...imageIds]);
  resetRun();
  void loadPlan();
}

export function closeGroupCopy(): void {
  groupCopy$.open.set(false);
  groupCopy$.imageIds.set([]);
  resetRun();
}

/** Ask the backend how these photos would be split (dry run). */
export async function loadPlan(): Promise<void> {
  const ids = groupCopy$.imageIds.get();
  if (ids.length === 0) return;
  groupCopy$.planning.set(true);
  groupCopy$.planError.set(null);
  try {
    groupCopy$.plan.set(await commands.planSimilarFolders(ids));
  } catch (err) {
    groupCopy$.plan.set(null);
    groupCopy$.planError.set(toAppError(err).userMessage);
  } finally {
    groupCopy$.planning.set(false);
  }
}

export function setGroupDestination(destination: string): void {
  groupCopy$.destination.set(destination);
  groupCopy$.needsConfirmation.set(false);
  groupCopy$.restrictedReason.set(null);
  groupCopy$.report.set(null);
}

export function setGroupOverwrite(overwrite: boolean): void {
  groupCopy$.overwrite.set(overwrite);
}

/**
 * Copy every planned folder. `allowSystemDirs` is only true after the user
 * pressed "Copy anyway" in the confirmation step.
 */
export async function runGroupCopy(allowSystemDirs = false): Promise<void> {
  const destination = groupCopy$.destination.get();
  let plan = groupCopy$.plan.get();
  if (!destination || groupCopy$.busy.get()) return;
  if (!plan) {
    await loadPlan();
    plan = groupCopy$.plan.get();
  }
  if (!plan || plan.folders.length === 0) return;

  groupCopy$.busy.set(true);
  groupCopy$.error.set(null);
  try {
    const report = await commands.copyImageGroups({
      groups: plan.folders,
      destination,
      overwrite: groupCopy$.overwrite.get(),
      allowSystemDirs,
    });
    if (report.requiresConfirmation) {
      groupCopy$.needsConfirmation.set(true);
      groupCopy$.restrictedReason.set(report.restrictedReason);
      groupCopy$.report.set(null);
      return;
    }
    groupCopy$.needsConfirmation.set(false);
    groupCopy$.restrictedReason.set(null);
    groupCopy$.report.set(report);
  } catch (err) {
    groupCopy$.error.set(toAppError(err).userMessage);
  } finally {
    groupCopy$.busy.set(false);
  }
}

export function confirmGroupCopy(): Promise<void> {
  return runGroupCopy(true);
}

export function cancelGroupConfirm(): void {
  groupCopy$.needsConfirmation.set(false);
  groupCopy$.restrictedReason.set(null);
}
