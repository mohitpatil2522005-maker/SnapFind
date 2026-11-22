//! Main settings modal. Opens as a full settings window with section
//! navigation. Mirrors Glimpse Settings layout: General, Folders, Visual
//! Search, Search by Meaning, Indexing, About.

import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { settings, loadSettings } from '@/state/settings';
import { GeneralSettings } from './GeneralSettings';
import { FolderSettings } from './FolderSettings';
import { JinaRankingSettings } from './JinaRankingSettings';
import { VisualSearchSettings } from './VisualSearchSettings';
import { MeaningSearchSettings } from './MeaningSearchSettings';
import { JinaRankingSettings } from './JinaRankingSettings';
import { IndexingSettings } from './IndexingSettings';
import { AboutSettings } from './AboutSettings';

type SectionId =
  | 'general'
  | 'folders'
  | 'jina'
  | 'visual'
  | 'meaning'
  | 'ai'
  | 'indexing'
  | 'about';

const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'folders', label: 'Folders' },
  { id: 'jina', label: 'AI Ranking (Jina AI)' },
  { id: 'visual', label: 'Visual search' },
  { id: 'meaning', label: 'Search by meaning' },
  { id: 'ai', label: 'AI ranking' },
  { id: 'indexing', label: 'Indexing' },
  { id: 'about', label: 'About' },
];

export function SettingsModal() {
  const s = settings.get();
  const [open, setOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionId>('general');

  useEffect(() => {
    void loadSettings();
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Settings
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-w-[900px] max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Configure how SnapFind indexes and searches your images.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-1 overflow-hidden">
          {/* Section navigation */}
          <nav className="w-64 border-r border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/50 flex-shrink-0">
            <div className="p-4 space-y-1">
              {SECTIONS.map((section) => (
                <Button
                  key={section.id}
                  variant={
                    activeSection === section.id ? 'secondary' : 'ghost'
                  }
                  size="sm"
                  className="w-full text-left justify-start"
                  onClick={() => setActiveSection(section.id)}
                >
                  {section.label}
                </Button>
              ))}
            </div>
          </nav>

          {/* Section content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {activeSection === 'general' && <GeneralSettings settings={s} />}
            {activeSection === 'folders' && <FolderSettings />}
            {activeSection === 'jina' && <JinaRankingSettings />}
            {activeSection === 'visual' && <VisualSearchSettings settings={s} />}
            {activeSection === 'meaning' && (
              <MeaningSearchSettings settings={s} />
            )}
            {activeSection === 'ai' && <JinaRankingSettings />}
            {activeSection === 'indexing' && <IndexingSettings settings={s} />}
            {activeSection === 'about' && <AboutSettings />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}