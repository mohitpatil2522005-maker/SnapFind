//! Empty library state aligned with Section 2 [18] Empty State Block & Screen 2.2.

import { Button } from '@/components/ui/button';
import { CameraIcon, FolderIcon } from '@/components/ui/icons';

export interface EmptyLibraryProps {
  onImportFolder: () => void;
  importing: boolean;
}

export function EmptyLibrary({ onImportFolder, importing }: EmptyLibraryProps) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-sf-line bg-sf-card px-6 py-14 text-center shadow-xs">
      <div
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-2xl bg-sf-accent-soft text-sf-accent"
      >
        <CameraIcon className="size-8" />
      </div>
      <h2 className="text-lg font-semibold text-sf-text">Find any photo by the text inside it</h2>
      <p className="max-w-md text-sm leading-relaxed text-sf-secondary">
        Import screenshots, receipts, or notes. SnapFind reads text on-device — nothing leaves your
        device.
      </p>
      <Button size="lg" onClick={() => onImportFolder()} disabled={importing}>
        <FolderIcon className="size-4" />
        {importing ? 'Importing…' : 'Import Folders'}
      </Button>
    </div>
  );
}
