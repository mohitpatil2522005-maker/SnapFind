//! Stable focus targets: the settings hub opens a section window and points it
//! at one of these rows (`openSettingsWindow(section, { focusId })`).

export const FOCUS = {
  generalShortcut: 'general-shortcut',
  generalStartup: 'general-startup',
  foldersList: 'folders-list',
  visualToggle: 'visual-toggle',
  visualModel: 'visual-model',
  visualGpu: 'visual-gpu',
  faceToggle: 'face-toggle',
  faceEngine: 'face-engine',
  faceIndex: 'face-index',
  faceThreshold: 'face-threshold',
  faceData: 'face-data',
  meaningToggle: 'meaning-toggle',
  meaningModel: 'meaning-model',
  indexingOnedrive: 'indexing-onedrive',
  indexingWorkers: 'indexing-workers',
  indexingIndex: 'indexing-index',
  indexingCache: 'indexing-cache',
  languageUi: 'language-ui',
  about: 'about',
} as const;

export type FocusId = (typeof FOCUS)[keyof typeof FOCUS];
