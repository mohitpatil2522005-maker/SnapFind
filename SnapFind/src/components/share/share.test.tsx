import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSignIn = vi.fn();
const mockSignOut = vi.fn();
const mockGetAuthConfig = vi.fn();

vi.mock('@/lib/supabase', () => ({
  startOAuth: async () => undefined,
  AuthNotConfiguredError: class AuthNotConfiguredError extends Error {},
  getAuthConfig: (...args: unknown[]) => mockGetAuthConfig(...args),
  getSupabase: async () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' }, access_token: 'tok' } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithOAuth: async () => ({}),
      signOut: async () => ({}),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
          single: async () => ({
            data: { trial_ends_at: new Date(Date.now() + 2 * 86400000).toISOString() },
          }),
        }),
      }),
    }),
  }),
}));

vi.mock('@/tauri/share', () => ({
  getSupabaseConfig: async () => ({ url: 'https://demo.supabase.co', anonKey: 'anon' }),
  getLanShareStatus: async () => ({
    running: false,
    url: null,
    lanIp: null,
    port: null,
    title: '',
    studioName: null,
    pinRequired: false,
    fileCount: 0,
    expiresAtMs: null,
    selections: [],
  }),
  startLanShare: vi.fn(),
  stopLanShare: vi.fn(),
  exportOfflineHtmlGallery: vi.fn(),
  collectFolderForGallery: vi.fn(),
  deleteGalleryWithStorage: vi.fn(),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(),
}));

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: { toCanvas: vi.fn() },
}));

import { I18nProvider } from '@/lib/i18n';
import { AuthProvider } from '@/components/auth/AuthProvider';
import { LoginScreen } from './LoginScreen';
import { SharePage } from './SharePage';
import { ShareChooserDialog } from './ShareChooserDialog';
import { GalleryQr } from './GalleryQr';
import { GallerySelections } from './GallerySelections';

function renderLocalized(ui: React.ReactNode) {
  return render(<I18nProvider locale="en">{ui}</I18nProvider>);
}

describe('share', () => {
  beforeEach(() => {
    mockSignIn.mockReset();
    mockSignOut.mockReset();
    mockGetAuthConfig.mockReset();
    mockGetAuthConfig.mockResolvedValue({
      configured: true,
      url: 'https://demo.supabase.co',
      anonKey: 'anon',
    });
  });

  it('renders login buttons and optional local share shortcut', () => {
    const onLocal = vi.fn();
    renderLocalized(<LoginScreen onUseLocalShare={onLocal} />);
    expect(screen.getByText('Continue with Google')).toBeInTheDocument();
    expect(screen.getByText('Continue with GitHub')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Studio Wi-Fi Share / Offline Pendrive →'));
    expect(onLocal).toHaveBeenCalledTimes(1);
  });

  it('renders SharePage with Cloud Gallery, Studio Wi-Fi Share, and Offline Pendrive tabs', async () => {
    renderLocalized(
      <AuthProvider>
        <SharePage initialPaths={['/photos/a.jpg', '/photos/b.cr2']} />
      </AuthProvider>,
    );

    expect(screen.getByRole('tab', { name: 'Cloud Gallery' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Studio Wi-Fi Share' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Offline Pendrive' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Studio Wi-Fi Share' }));
    await waitFor(() =>
      expect(screen.getByText('Studio Local Wi-Fi Browser Share')).toBeInTheDocument(),
    );
    expect(screen.getByText('Review selected photos (2)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Offline Pendrive' }));
    expect(screen.getByText('Offline Pendrive HTML Gallery')).toBeInTheDocument();
    expect(screen.getByText('Export offline gallery folder')).toBeInTheDocument();
  });

  it('ShareChooserDialog renders all 4 photographer sharing modes and invokes callback', () => {
    const onSelectMode = vi.fn();
    renderLocalized(
      <ShareChooserDialog
        open
        paths={['/a.jpg', '/b.jpg', '/c.cr3']}
        onSelectMode={onSelectMode}
      />,
    );

    expect(screen.getByText('Share 3 photos')).toBeInTheDocument();
    expect(screen.getByText('Cloud Gallery')).toBeInTheDocument();
    expect(screen.getByText('Studio Wi-Fi Share')).toBeInTheDocument();
    expect(screen.getByText('Offline Pendrive')).toBeInTheDocument();
    expect(screen.getByText('Share via QR')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Studio Wi-Fi Share'));
    expect(onSelectMode).toHaveBeenCalledWith('lan', ['/a.jpg', '/b.jpg', '/c.cr3'], '');
  });

  it('GalleryQr shows share URL, Copy Link, Copy WhatsApp message, and Download QR PNG', () => {
    renderLocalized(
      <GalleryQr
        url="https://demo.supabase.co/functions/v1/gallery?slug=wed-1234"
        title="Aarav Wedding"
        studioName="Patil Studio"
        pinHint="4821"
      />,
    );
    expect(
      screen.getByText('https://demo.supabase.co/functions/v1/gallery?slug=wed-1234'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy WhatsApp message' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download QR PNG' })).toBeInTheDocument();
  });

  it('GallerySelections renders empty state and client selections cleanly', () => {
    const { rerender } = renderLocalized(
      <GallerySelections galleryId="g1" galleryTitle="Wedding" accessToken="tok" selections={[]} />,
    );
    expect(screen.getByText(/No client selections yet/i)).toBeInTheDocument();

    rerender(
      <I18nProvider locale="en">
        <GallerySelections
          galleryId="g1"
          galleryTitle="Wedding"
          accessToken="tok"
          selections={[
            {
              visitorFingerprint: 'fp-1',
              clientName: 'Priya',
              selectedAt: '2026-03-01T10:00:00Z',
              photos: [
                {
                  photoId: 'p1',
                  filename: 'IMG_101.JPG',
                  storagePath: 'g1/IMG_101.JPG',
                  chapterName: 'Reception',
                  updatedAt: '2026-03-01T10:00:00Z',
                },
              ],
            },
          ]}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('Priya')).toBeInTheDocument();
    expect(screen.getByText('IMG_101.JPG')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export selections CSV' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Copy selected originals to folder' }),
    ).toBeInTheDocument();
  });
});
