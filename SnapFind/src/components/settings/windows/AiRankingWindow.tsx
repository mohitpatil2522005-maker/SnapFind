//! AI ranking window: Jina semantic/visual index, reranker and API key.
//!
//! Registered as the `ai` settings section (see `src/tauri/settings-windows.ts`).
//! The panel itself lives in `../JinaRankingSettings.tsx` and talks to the
//! Rust commands in `src-tauri/src/commands/semantic.rs`.

import { openSettingsWindow } from '@/tauri/settings-windows';
import { JinaRankingSettings } from '../JinaRankingSettings';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';

export function AiRankingWindow(_props: SectionWindowProps) {
  return (
    <SettingsWindowShell
      title="AI ranking"
      subtitle="Semantic text and visual ranking with Jina AI. Off by default; turn on only if you are comfortable sending OCR text or thumbnails to Jina."
      onBack={() => void openSettingsWindow('hub')}
    >
      <div className="mt-8">
        <JinaRankingSettings />
      </div>
    </SettingsWindowShell>
  );
}
