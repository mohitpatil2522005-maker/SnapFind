//! Image detail dialog: full image, OCR text panel, metadata, actions.
//!
//! Includes region-selection copy (plan.md Workstream I): drag a rectangle on
//! the image to copy only the OCR blocks inside it, using normalized bounding
//! boxes and reading order (`src/lib/utils/selection.ts`).

import * as Dialog from '@radix-ui/react-dialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import {
  addImageToGroup,
  createTag,
  deleteImage,
  getImageDataUrl,
  getImageGroups,
  getImageTags,
  getOcrResult,
  listTags,
  tagImage,
  untagImage,
} from '@/tauri/commands';
import type { ImageRecord, OcrRecord, VisualGroup } from '@/lib/db/types';
import type { TagInfo } from '@/tauri/commands';
import { formatBytes, formatConfidence, formatDate } from '@/lib/utils/format';
import { cn } from '@/lib/utils/cn';
import { normalizeRect, selectionText } from '@/lib/utils/selection';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { CameraIcon, ImageIcon, ShareIcon } from '@/components/ui/icons';
import { FaceChips } from '@/components/faces/FaceChips';
import { openShareChooser } from '@/state/share-chooser';
import { readImageCameraExif, type CameraExif } from '@/tauri/share';

export interface ImageDetailProps {
  image: ImageRecord | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
  /** Run an image-as-query visual search from this photo. */
  onFindSimilar?: (image: ImageRecord) => void;
  /** Face search is on (index built or still building). */
  faceSearchEnabled?: boolean;
  /** "Show me every photo of this face." */
  onSearchFace?: (faceId: string) => void;
}

interface DragRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function ImageDetail({
  image,
  onClose,
  onDeleted,
  onFindSimilar,
  faceSearchEnabled = false,
  onSearchFace,
}: ImageDetailProps) {
  const { t } = useI18n();
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [ocr, setOcr] = useState<OcrRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedRegion, setCopiedRegion] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  // SnapFind-only photo groups: the user can file this photo into a named
  // folder without touching the filesystem.
  const [groups, setGroups] = useState<VisualGroup[]>([]);
  const [targetGroup, setTargetGroup] = useState('');
  const [groupNotice, setGroupNotice] = useState<string | null>(null);

  // Tags: applied chips (removable), an add-existing selector, and an
  // inline create-and-apply input — the per-image half of the tag UI
  // (the global list lives in the search filter dropdown).
  const [imageTags, setImageTags] = useState<TagInfo[]>([]);
  const [allTags, setAllTags] = useState<TagInfo[]>([]);
  const [targetTag, setTargetTag] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [tagNotice, setTagNotice] = useState<string | null>(null);
  const [cameraExif, setCameraExif] = useState<CameraExif | null>(null);

  // Region selection state.
  const imageWrapRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragRect | null>(null);
  const [selection, setSelection] = useState<DragRect | null>(null);
  const selectionRef = useRef<DragRect | null>(null);

  const open = image !== null;

  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    setDataUrl(null);
    setOcr(null);
    setError(null);
    setCopied(false);
    setCopiedRegion(false);
    setDrag(null);
    setSelection(null);
    selectionRef.current = null;
    setHasSelection(false);
    setGroupNotice(null);
    setTargetGroup('');
    setImageTags([]);
    setTargetTag('');
    setNewTagName('');
    setTagNotice(null);
    setCameraExif(null);
    void readImageCameraExif(image.filePath)
      .then((info) => {
        if (!cancelled) setCameraExif(info);
      })
      .catch(() => {
        if (!cancelled) setCameraExif(null);
      });
    void getImageGroups()
      .then((list) => {
        if (!cancelled) setGroups(list);
      })
      .catch(() => {
        if (!cancelled) setGroups([]);
      });
    void getImageTags(image.id)
      .then((list) => {
        if (!cancelled) setImageTags(list);
      })
      .catch(() => {
        if (!cancelled) setImageTags([]);
      });
    void listTags()
      .then((list) => {
        if (!cancelled) setAllTags(list);
      })
      .catch(() => {
        if (!cancelled) setAllTags([]);
      });
    void getImageDataUrl(image.id)
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the original image.');
      });
    void getOcrResult(image.id)
      .then((record) => {
        if (!cancelled) setOcr(record);
      })
      .catch(() => {
        if (!cancelled) setOcr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [image]);

  const clearSelection = useCallback(() => {
    setDrag(null);
    setSelection(null);
    selectionRef.current = null;
    setHasSelection(false);
  }, []);

  async function copyText() {
    if (!ocr?.fullText) return;
    try {
      await navigator.clipboard.writeText(ocr.fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable — ignore.
    }
  }

  /** Text of the OCR blocks inside a client-space rectangle, or null. */
  const getRegionTextFor = useCallback(
    (rect: DragRect): string | null => {
      const img = imageWrapRef.current?.querySelector('img');
      if (!img || !ocr?.blocks.length) return null;
      const bounds = img.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return null;
      const normalized = normalizeRect(rect, bounds);
      return selectionText(normalized, ocr.blocks) || null;
    },
    [ocr],
  );

  const getRegionText = useCallback((): string | null => {
    const rect = selectionRef.current;
    return rect ? getRegionTextFor(rect) : null;
  }, [getRegionTextFor]);

  const copyRegion = useCallback(async () => {
    const text = getRegionText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRegion(true);
      window.setTimeout(() => setCopiedRegion(false), 1500);
    } catch {
      // Clipboard unavailable — ignore.
    }
  }, [getRegionText]);

  // Ctrl/Cmd+C copies the region text while a selection is active.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        const active = document.activeElement;
        const inEditable =
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          (active instanceof HTMLElement && active.isContentEditable);
        if (inEditable) return; // Let native copy win in editable fields.
        const text = getRegionText();
        if (text) {
          event.preventDefault();
          void navigator.clipboard
            .writeText(text)
            .then(() => {
              setCopiedRegion(true);
              window.setTimeout(() => setCopiedRegion(false), 1500);
            })
            .catch(() => undefined);
        }
      }
      if (event.key === 'Escape') {
        clearSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, getRegionText, clearSelection]);

  /** Re-read this image's tags (and the global list) after a mutation. */
  function refreshTags(id: string) {
    void getImageTags(id)
      .then(setImageTags)
      .catch(() => setImageTags([]));
    void listTags()
      .then(setAllTags)
      .catch(() => undefined);
  }

  async function applyTag(tagId: string) {
    if (!image) return;
    try {
      await tagImage(image.id, tagId);
      setTagNotice(null);
      setTargetTag('');
      refreshTags(image.id);
    } catch {
      setTagNotice(t('detail.tagFailed'));
    }
  }

  async function removeTag(tagId: string) {
    if (!image) return;
    try {
      await untagImage(image.id, tagId);
      setTagNotice(null);
      refreshTags(image.id);
    } catch {
      setTagNotice(t('detail.tagFailed'));
    }
  }

  /** Create a tag and apply it in one step (existing name reuses the tag). */
  async function createAndApplyTag() {
    if (!image) return;
    const name = newTagName.trim();
    if (!name) return;
    try {
      let created: TagInfo;
      try {
        created = await createTag(name);
      } catch {
        // UNIQUE(device, name): typing an existing name applies that tag.
        const existing = allTags.find((tag) => tag.name.toLowerCase() === name.toLowerCase());
        if (!existing) {
          setTagNotice(t('detail.tagFailed'));
          return;
        }
        created = existing;
      }
      setNewTagName('');
      await tagImage(image.id, created.id);
      setTagNotice(null);
      refreshTags(image.id);
    } catch {
      setTagNotice(t('detail.tagFailed'));
    }
  }

  function pointerPosition(event: ReactPointerEvent): { x: number; y: number } {
    return { x: event.clientX, y: event.clientY };
  }

  function onPointerDown(event: ReactPointerEvent) {
    if (event.button !== 0) return;
    const { x, y } = pointerPosition(event);
    setDrag({ x, y, width: 0, height: 0 });
    setSelection(null);
    selectionRef.current = null;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent) {
    if (!drag) return;
    const { x, y } = pointerPosition(event);
    setDrag({ x: drag.x, y: drag.y, width: x - drag.x, height: y - drag.y });
  }

  function onPointerUp() {
    if (!drag) return;
    const meaningful = Math.abs(drag.width) > 4 && Math.abs(drag.height) > 4;
    if (meaningful) {
      setSelection(drag);
      selectionRef.current = drag;
      // Enable "Copy selection" only when the region actually contains OCR text.
      setHasSelection(getRegionTextFor(drag) !== null);
    }
    setDrag(null);
  }

  // Overlay rectangle in client space relative to the image wrapper.
  function overlayStyle(rect: DragRect): CSSProperties {
    const wrap = imageWrapRef.current;
    if (!wrap) return { display: 'none' };
    const bounds = wrap.getBoundingClientRect();
    const left = Math.min(rect.x, rect.x + rect.width) - bounds.left;
    const top = Math.min(rect.y, rect.y + rect.height) - bounds.top;
    return {
      position: 'absolute',
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.abs(rect.width)}px`,
      height: `${Math.abs(rect.height)}px`,
    };
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-black/60" />
        <Dialog.Content
          data-testid="image-detail"
          aria-label={t('detail.ariaLabel')}
          className="fixed left-1/2 top-1/2 z-40 flex max-h-[88vh] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-sf-line bg-sf-card text-sf-text shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-sf-line px-5 py-3">
            <Dialog.Title className="truncate text-sm font-semibold text-sf-text">
              {image?.filePath}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('detail.close')}
              className="flex size-11 items-center justify-center rounded-lg text-sf-muted hover:bg-sf-card-hover hover:text-sf-text"
            >
              ✕
            </Dialog.Close>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[2fr_1fr]">
            <div className="flex items-center justify-center overflow-auto bg-sf-elevated p-4">
              <div
                ref={imageWrapRef}
                data-testid="region-select-layer"
                className={cn(
                  'relative max-h-[60vh] w-auto max-w-full',
                  ocr?.blocks.length ? 'cursor-crosshair' : '',
                )}
                onPointerDown={ocr?.blocks.length ? onPointerDown : undefined}
                onPointerMove={ocr?.blocks.length ? onPointerMove : undefined}
                onPointerUp={ocr?.blocks.length ? onPointerUp : undefined}
              >
                {dataUrl ? (
                  <img
                    src={dataUrl}
                    alt={t('detail.fullViewAlt', { path: image?.filePath ?? '' })}
                    className="pointer-events-none max-h-[60vh] w-auto max-w-full select-none object-contain"
                    draggable={false}
                  />
                ) : (
                  <p role="status" className="text-sm text-sf-muted">
                    {error ?? t('detail.loading')}
                  </p>
                )}
                {drag ? (
                  <div
                    data-testid="region-drag-rect"
                    aria-hidden="true"
                    className="pointer-events-none border-2 border-sky-500 bg-sky-500/20"
                    style={overlayStyle(drag)}
                  />
                ) : null}
                {selection ? (
                  <div
                    data-testid="region-selection-rect"
                    aria-hidden="true"
                    className="pointer-events-none border-2 border-sky-600 bg-sky-500/10"
                    style={overlayStyle(selection)}
                  />
                ) : null}
              </div>
            </div>

            <aside className="flex min-h-0 flex-col gap-3 overflow-auto border-t border-sf-line p-4 md:border-l md:border-t-0">
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-sf-muted">
                  {t('detail.ocrText')}
                </h3>
                {ocr?.error ? (
                  <p className="mt-1 text-sm text-rose-600 dark:text-rose-400">{ocr.error}</p>
                ) : ocr ? (
                  <p
                    data-testid="ocr-text"
                    className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-sf-field p-2 text-sm text-sf-text"
                  >
                    {ocr.fullText || t('detail.noTextFound')}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-sf-muted">{t('detail.notProcessed')}</p>
                )}
                {ocr?.blocks.length ? (
                  <p className="mt-1 text-xs text-sf-muted">{t('detail.dragHint')}</p>
                ) : null}
              </section>

              {image ? (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-sf-muted">
                    {t('detail.details')}
                  </h3>
                  <dl className="mt-1 space-y-1 text-sm text-sf-secondary">
                    <div className="flex justify-between gap-2">
                      <dt>{t('detail.date')}</dt>
                      <dd>{formatDate(image.createdAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>{t('detail.size')}</dt>
                      <dd>
                        {image.width}×{image.height} · {formatBytes(image.fileSize)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>{t('detail.folder')}</dt>
                      <dd className="truncate">{image.folder ?? t('detail.root')}</dd>
                    </div>
                    {ocr ? (
                      <div className="flex justify-between gap-2">
                        <dt>{t('detail.ocr')}</dt>
                        <dd>
                          {ocr.engine} · {formatConfidence(ocr.confidenceAvg)}
                        </dd>
                      </div>
                    ) : null}
                    {cameraExif ? (
                      <div className="flex justify-between gap-2">
                        <dt className="inline-flex items-center gap-1">
                          <CameraIcon className="size-3.5" />
                          {t('detail.camera')}
                        </dt>
                        <dd>{cameraExif.hasGps ? t('detail.gpsPresent') : t('detail.gpsNone')}</dd>
                      </div>
                    ) : null}
                  </dl>
                  {cameraExif &&
                  (cameraExif.make || cameraExif.model || cameraExif.lens || cameraExif.iso) ? (
                    <div className="mt-2 rounded-lg border border-sf-line bg-sf-field p-2 text-xs text-sf-secondary">
                      <p className="font-semibold text-sf-text">{t('share.cameraDetails')}</p>
                      {cameraExif.make || cameraExif.model ? (
                        <p className="mt-0.5">
                          {[cameraExif.make, cameraExif.model].filter(Boolean).join(' ')}
                        </p>
                      ) : null}
                      {cameraExif.lens ? (
                        <p>
                          <span className="text-sf-muted">{t('detail.lens')}: </span>
                          {cameraExif.lens}
                        </p>
                      ) : null}
                      {cameraExif.focalLength ||
                      cameraExif.aperture ||
                      cameraExif.shutterSpeed ||
                      cameraExif.iso ? (
                        <p className="font-mono text-[11px] text-sf-muted">
                          {[
                            cameraExif.focalLength,
                            cameraExif.aperture ? `f/${cameraExif.aperture}` : null,
                            cameraExif.shutterSpeed,
                            cameraExif.iso ? `ISO ${cameraExif.iso}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              ) : null}

              {image ? (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-sf-muted">
                    {t('detail.tags')}
                  </h3>
                  {imageTags.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1.5" data-testid="image-tags">
                      {imageTags.map((tag) => (
                        <span
                          key={tag.id}
                          className="inline-flex items-center gap-1 rounded-full border border-sf-line bg-sf-field py-0.5 pl-2 pr-1 text-xs text-sf-text"
                        >
                          <span style={tag.color ? { color: tag.color } : undefined}>
                            {tag.name}
                          </span>
                          <button
                            type="button"
                            aria-label={t('detail.removeTag', { name: tag.name })}
                            className="rounded-full px-1 text-sf-muted hover:text-sf-danger focus-visible:outline-2 focus-visible:outline-sf-accent"
                            onClick={() => void removeTag(tag.id)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-sf-muted">{t('detail.noTagsApplied')}</p>
                  )}

                  <div className="mt-2 flex gap-2">
                    <label htmlFor="detail-tag-select" className="sr-only">
                      {t('detail.chooseTag')}
                    </label>
                    <select
                      id="detail-tag-select"
                      data-testid="detail-tag-select"
                      value={targetTag}
                      onChange={(event) => {
                        setTargetTag(event.target.value);
                        setTagNotice(null);
                      }}
                      className="min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-2 py-1.5 text-sm text-sf-text"
                    >
                      <option value="">{t('detail.chooseTagPlaceholder')}</option>
                      {allTags
                        .filter((tag) => !imageTags.some((applied) => applied.id === tag.id))
                        .map((tag) => (
                          <option key={tag.id} value={tag.id}>
                            {tag.name}
                          </option>
                        ))}
                    </select>
                    <Button
                      size="sm"
                      disabled={!targetTag}
                      onClick={() => void applyTag(targetTag)}
                    >
                      {t('detail.add')}
                    </Button>
                  </div>

                  <div className="mt-2 flex gap-2">
                    <label htmlFor="detail-new-tag" className="sr-only">
                      {t('detail.newTagPlaceholder')}
                    </label>
                    <input
                      id="detail-new-tag"
                      data-testid="detail-new-tag"
                      value={newTagName}
                      onChange={(event) => setNewTagName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void createAndApplyTag();
                      }}
                      placeholder={t('detail.newTagPlaceholder')}
                      className="min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-2 py-1.5 text-sm text-sf-text placeholder:text-sf-muted"
                    />
                    <Button
                      size="sm"
                      disabled={!newTagName.trim()}
                      onClick={() => void createAndApplyTag()}
                    >
                      {t('detail.createTag')}
                    </Button>
                  </div>

                  {tagNotice ? (
                    <p role="status" className="mt-1 text-xs text-sf-muted">
                      {tagNotice}
                    </p>
                  ) : null}
                </section>
              ) : null}

              {image && onSearchFace ? (
                <FaceChips
                  imageId={image.id}
                  imageUrl={dataUrl}
                  enabled={faceSearchEnabled}
                  onSearchFace={onSearchFace}
                />
              ) : null}

              {image ? (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-sf-muted">
                    {t('detail.photoGroups')}
                  </h3>
                  {groups.length === 0 ? (
                    <p className="mt-1 text-sm text-sf-muted">{t('detail.noGroups')}</p>
                  ) : (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <label htmlFor="detail-group-select" className="sr-only">
                        {t('detail.chooseGroup')}
                      </label>
                      <select
                        id="detail-group-select"
                        data-testid="detail-group-select"
                        value={targetGroup}
                        onChange={(event) => {
                          setTargetGroup(event.target.value);
                          setGroupNotice(null);
                        }}
                        className="min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-2 py-1.5 text-sm text-sf-text"
                      >
                        <option value="">{t('detail.chooseGroupPlaceholder')}</option>
                        {groups.map((group) => (
                          <option key={group.id} value={group.id}>
                            {group.name}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={!targetGroup}
                        onClick={() => {
                          void addImageToGroup(targetGroup, image.id)
                            .then(() => {
                              const name = groups.find((group) => group.id === targetGroup)?.name;
                              setGroupNotice(t('detail.addedTo', { name: name ?? '?' }));
                            })
                            .catch(() => setGroupNotice(t('detail.addFailed')));
                        }}
                      >
                        {t('detail.add')}
                      </Button>
                    </div>
                  )}
                  {groupNotice ? (
                    <p role="status" className="mt-1 text-xs text-sf-muted dark:text-sf-muted">
                      {groupNotice}
                    </p>
                  ) : null}
                </section>
              ) : null}

              <div className="mt-auto flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copyRegion()}
                  disabled={!hasSelection}
                >
                  {copiedRegion ? t('result.copied') : t('detail.copySelection')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copyText()}
                  disabled={!ocr?.fullText}
                >
                  {copied ? t('result.copied') : t('result.copyText')}
                </Button>
                {image && onFindSimilar ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="find-similar"
                    onClick={() => onFindSimilar(image)}
                  >
                    <ImageIcon className="size-4" />
                    {t('image.findSimilar')}
                  </Button>
                ) : null}
                {image ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="share-this-photo"
                    onClick={() => {
                      const path = image.filePath;
                      onClose();
                      openShareChooser([path]);
                    }}
                  >
                    <ShareIcon className="size-4" />
                    {t('detail.sharePhoto')}
                  </Button>
                ) : null}
                {image ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      void deleteImage(image.id)
                        .then(() => {
                          onDeleted(image.id);
                          onClose();
                        })
                        .catch(() => setError(t('detail.deleteFailed')));
                    }}
                  >
                    {t('detail.delete')}
                  </Button>
                ) : null}
              </div>
            </aside>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
