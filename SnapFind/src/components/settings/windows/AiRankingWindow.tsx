//! AI ranking window: Jina semantic/visual index, reranker and API key.
//!
//! Registered as the `ai` settings section (see `src/tauri/settings-windows.ts`).
//! The panel itself lives in `../JinaRankingSettings.tsx` and talks to the
//! Rust commands in `src-tauri/src/commands/semantic.rs`.

import { useI18n } from '@/lib/i18n';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { JinaRankingSettings } from '../JinaRankingSettings';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';

export function AiRankingWindow(_props: SectionWindowProps) {
  const { t } = useI18n();
  return (
    <SettingsWindowShell
      title={t('ai.title')}
      subtitle={t('ai.subtitle')}
      onBack={() => void openSettingsWindow('hub')}
    >
      <div className="mt-8">
        <JinaRankingSettings />
      </div>
    </SettingsWindowShell>
  );
}
