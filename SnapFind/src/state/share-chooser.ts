//! Global trigger store for the Photographer 4-Mode Share Chooser modal.

import { observable } from '@legendapp/state';

export type ShareChooserDestination = 'cloud' | 'lan' | 'offline' | 'qr';

export interface ShareChooserState {
  open: boolean;
  paths: string[];
  title: string;
}

export const shareChooser$ = observable<ShareChooserState>({
  open: false,
  paths: [],
  title: '',
});

export function openShareChooser(paths: string[], title = ''): void {
  const cleaned = paths.filter((p) => Boolean(p && p.trim()));
  shareChooser$.paths.set(cleaned);
  shareChooser$.title.set(title);
  shareChooser$.open.set(true);
}

export function closeShareChooser(): void {
  shareChooser$.open.set(false);
}
