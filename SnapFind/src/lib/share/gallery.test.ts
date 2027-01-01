import { describe, expect, it } from 'vitest';

import {
  buildGalleryShareUrl,
  buildSelectedFilenamesList,
  buildSelectionsCsv,
  buildWhatsAppShareMessage,
  computeExpiryIso,
  countUniqueSelectedPhotos,
  filenameFromPath,
  galleryStatus,
  generateUniqueSlug,
  isSupportedGalleryFile,
  parseQrJoinInput,
  type GallerySelectionGroup,
} from './gallery';

describe('gallery helpers', () => {
  it('generates unique URL-safe slugs even for identical titles', () => {
    const a = generateUniqueSlug('Wedding Shoot!', 'ab12');
    const b = generateUniqueSlug('Wedding Shoot!', 'cd34');
    expect(a).toBe('wedding-shoot-ab12');
    expect(b).toBe('wedding-shoot-cd34');
    expect(a).not.toBe(b);
  });

  it('falls back to "gallery" slug for non-ASCII / punctuation-only titles', () => {
    expect(generateUniqueSlug('🎉✨', 'x9z1')).toBe('gallery-x9z1');
  });

  it('builds gallery share URL with safely encoded slug', () => {
    expect(buildGalleryShareUrl('https://abc.supabase.co///', 'wedding & haldi #1')).toBe(
      'https://abc.supabase.co/functions/v1/gallery?slug=wedding%20%26%20haldi%20%231',
    );
  });

  it('classifies gallery lifecycle status accurately', () => {
    const now = Date.UTC(2026, 5, 1);
    expect(galleryStatus({ isActive: true, expiresAt: null }, now)).toBe('active');
    expect(galleryStatus({ isActive: false, expiresAt: null }, now)).toBe('inactive');
    expect(
      galleryStatus({ isActive: true, expiresAt: new Date(now - 1000).toISOString() }, now),
    ).toBe('expired');
    expect(
      galleryStatus({ isActive: true, expiresAt: new Date(now + 10000).toISOString() }, now),
    ).toBe('active');
  });

  it('computes expiry ISO for presets and custom dates', () => {
    const now = Date.UTC(2026, 0, 1);
    expect(computeExpiryIso('never', undefined, now)).toBeNull();
    expect(computeExpiryIso('7d', undefined, now)).toBe(new Date(now + 7 * 86400000).toISOString());
    expect(computeExpiryIso('15d', undefined, now)).toBe(
      new Date(now + 15 * 86400000).toISOString(),
    );
    expect(computeExpiryIso('30d', undefined, now)).toBe(
      new Date(now + 30 * 86400000).toISOString(),
    );
    expect(computeExpiryIso('custom', '2026-12-31', now)).toBe('2026-12-31T23:59:59.000Z');
  });

  it('escapes CSV cells and deduplicates selected filenames case-insensitively', () => {
    const groups: GallerySelectionGroup[] = [
      {
        visitorFingerprint: 'fp-1',
        clientName: 'Patil, "Groom"',
        selectedAt: '2026-02-01T10:00:00Z',
        photos: [
          {
            photoId: 'p1',
            filename: 'IMG_001.CR2',
            storagePath: 'g1/IMG_001.CR2',
            chapterName: 'Haldi, Morning',
            updatedAt: '2026-02-01T10:01:00Z',
          },
          {
            photoId: 'p2',
            filename: 'IMG_002.jpg',
            storagePath: 'g1/IMG_002.jpg',
            chapterName: null,
            updatedAt: '2026-02-01T10:02:00Z',
          },
        ],
      },
      {
        visitorFingerprint: 'fp-2',
        clientName: null,
        selectedAt: '2026-02-02T11:00:00Z',
        photos: [
          {
            photoId: 'p1',
            filename: 'img_001.cr2',
            storagePath: 'g1/IMG_001.CR2',
            chapterName: 'Haldi, Morning',
            updatedAt: '2026-02-02T11:01:00Z',
          },
        ],
      },
    ];

    const csv = buildSelectionsCsv(groups);
    expect(csv).toContain('"Patil, ""Groom"""');
    expect(csv).toContain('"Haldi, Morning"');
    expect(csv).toContain('Anonymous');

    const filenames = buildSelectedFilenamesList(groups);
    expect(filenames).toEqual(['IMG_001.CR2', 'IMG_002.jpg']);
    expect(countUniqueSelectedPhotos(groups)).toBe(2);
  });

  it('builds a ready-to-send WhatsApp message with studio name and PIN', () => {
    const msg = buildWhatsAppShareMessage(
      'Aarav & Priya Wedding',
      'https://abc.supabase.co/functions/v1/gallery?slug=wed-1234',
      'Patil Studio',
      '4821',
    );
    expect(msg).toContain('*Patil Studio*');
    expect(msg).toContain('Gallery: Aarav & Priya Wedding');
    expect(msg).toContain('https://abc.supabase.co/functions/v1/gallery?slug=wed-1234');
    expect(msg).toContain('PIN: 4821');
  });

  it('parses raw 64-hex codes, deep links, multi-line pastes, and hyphen-grouped blocks', () => {
    const hex = '0123456789abcdef'.repeat(4);
    const grouped = hex.match(/.{1,8}/g)!.join('-');

    expect(parseQrJoinInput(hex)).toBe(hex);
    expect(parseQrJoinInput(hex.toUpperCase())).toBe(hex);
    expect(parseQrJoinInput(`snapfind://join/${hex}`)).toBe(hex);
    expect(parseQrJoinInput(`snapfind://join/${hex}\n${hex}`)).toBe(hex);
    expect(parseQrJoinInput(grouped)).toBe(hex);
    expect(parseQrJoinInput('not-a-valid-code')).toBeNull();
  });

  it('recognizes standard and camera RAW extensions for gallery sharing', () => {
    for (const ext of [
      'jpg',
      'jpeg',
      'png',
      'webp',
      'heic',
      'cr2',
      'cr3',
      'nef',
      'arw',
      'dng',
      'raf',
      'orf',
      'rw2',
    ]) {
      expect(isSupportedGalleryFile(`/photos/shot.${ext.toUpperCase()}`)).toBe(true);
    }
    expect(isSupportedGalleryFile('/photos/notes.txt')).toBe(false);
    expect(filenameFromPath('C:\\Photos\\Wedding\\IMG_4021.CR3')).toBe('IMG_4021.CR3');
    expect(filenameFromPath('/home/user/IMG_1.jpg')).toBe('IMG_1.jpg');
  });
});
