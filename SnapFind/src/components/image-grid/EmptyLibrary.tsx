//! Empty library state: import CTA.

import { open } from '@tauri-apps/plugin-dialog';
import { Button } from '@/components/ui/button';

export interface EmptyLibraryProps {
  onImportFolder: (path: string) => void;
  importing: boolean;
}

export function EmptyLibrary({ onImportFolder, importing }: EmptyLibraryProps) {
  async function chooseFolder() {
    const selected = await open({
      directory: true,
      multiple: false,
      title: 'Choose a folder to index',
    });
    if (typeof selected === 'string') {
      onImportFolder(selected);
    }
  }

  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-slate-300 px-6 py-16 text-center dark:border-slate-700">
      <div aria-hidden="true" className="text-5xl">
        📷
      </div>
      <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
        Find any image by what&apos;s written in it
      </h2>
      <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
        Import a folder of screenshots, receipts or photos. SnapFind reads the text on-device and
        makes it searchable — nothing ever leaves your computer.
      </p>
      <Button onClick={() => void chooseFolder()} disabled={importing}>
        {importing ? 'Importing…' : 'Import your first folder'}
      </Button>
    </div>
  );
}
