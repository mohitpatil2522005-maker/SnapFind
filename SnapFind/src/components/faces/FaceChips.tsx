//! "Faces in this photo" strip for the photo detail dialog.
//!
//! Each chip is a crop of one face; pressing it searches every photo of that
//! person. Nothing is shown until the photo has actually been analysed, so the
//! strip never guesses.

import { useEffect, useState } from 'react';

import { getImageFaces } from '@/tauri/commands';
import type { FaceBox } from '@/lib/db/types';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { FaceIcon } from '@/components/ui/icons';
import { FaceThumb } from './FaceThumb';

export interface FaceChipsProps {
  imageId: string;
  imageUrl: string | null;
  /** Face search is on and models are ready. */
  enabled: boolean;
  onSearchFace: (faceId: string) => void;
}

export function FaceChips({ imageId, imageUrl, enabled, onSearchFace }: FaceChipsProps) {
  const { t } = useI18n();
  const [faces, setFaces] = useState<FaceBox[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setFaces([]);
      setLoaded(false);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    void getImageFaces(imageId)
      .then((list) => {
        if (!cancelled) setFaces(list);
      })
      .catch(() => {
        if (!cancelled) setFaces([]);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [imageId, enabled]);

  if (!enabled || !loaded || faces.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" data-testid="face-chips">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <FaceIcon className="size-3.5" />
        {t('face.chips.title', { count: faces.length })}
      </h3>
      <ul className="flex flex-wrap gap-2">
        {faces.map((face) => (
          <li key={face.id}>
            <Button
              variant="secondary"
              size="sm"
              className="gap-2 py-1 pl-1"
              data-testid="face-chip"
              title={t('face.chips.search')}
              onClick={() => onSearchFace(face.id)}
            >
              <FaceThumb
                imageId={imageId}
                imageUrl={imageUrl}
                box={face}
                className="size-8 rounded-md"
                alt={t('face.chips.alt')}
              />
              <span>{t('face.chips.search')}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
