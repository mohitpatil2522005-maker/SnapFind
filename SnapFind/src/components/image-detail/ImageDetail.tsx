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
  deleteImage,
  getImageDataUrl,
  getImageGroups,
  getOcrResult,
} from '@/tauri/commands';
import type { ImageRecord, OcrRecord, VisualGroup } from '@/lib/db/types';
import { formatBytes, formatConfidence, formatDate } from '@/lib/utils/format';
import { cn } from '@/lib/utils/cn';
import { normalizeRect, selectionText } from '@/lib/utils/selection';
import { Button } from '@/components/ui/button';
import { ImageIcon } from '@/components/ui/icons';
import { FaceChips } from '@/components/faces/FaceChips';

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
    void getImageGroups()
      .then((list) => {
        if (!cancelled) setGroups(list);
      })
      .catch(() => {
        if (!cancelled) setGroups([]);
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
        <Dialog.Overlay className="fixed inset-0 z-30 bg-slate-950/60" />
        <Dialog.Content
          data-testid="image-detail"
          aria-label="Image detail"
          className="fixed left-1/2 top-1/2 z-40 flex max-h-[88vh] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        >
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <Dialog.Title className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {image?.filePath}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close detail"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              ✕
            </Dialog.Close>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[2fr_1fr]">
            <div className="flex items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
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
                    alt={`Full-size view of ${image?.filePath}`}
                    className="pointer-events-none max-h-[60vh] w-auto max-w-full select-none object-contain"
                    draggable={false}
                  />
                ) : (
                  <p role="status" className="text-sm text-slate-500">
                    {error ?? 'Loading image…'}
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

            <aside className="flex min-h-0 flex-col gap-3 overflow-auto border-l border-slate-200 p-4 dark:border-slate-800">
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  OCR text
                </h3>
                {ocr?.error ? (
                  <p className="mt-1 text-sm text-rose-600 dark:text-rose-400">{ocr.error}</p>
                ) : ocr ? (
                  <p
                    data-testid="ocr-text"
                    className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                  >
                    {ocr.fullText || '(no text found)'}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-400">Not processed yet.</p>
                )}
                {ocr?.blocks.length ? (
                  <p className="mt-1 text-xs text-slate-400">
                    Drag on the image to select and copy a text region.
                  </p>
                ) : null}
              </section>

              {image ? (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Details
                  </h3>
                  <dl className="mt-1 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    <div className="flex justify-between gap-2">
                      <dt>Date</dt>
                      <dd>{formatDate(image.createdAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Size</dt>
                      <dd>
                        {image.width}×{image.height} · {formatBytes(image.fileSize)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Folder</dt>
                      <dd className="truncate">{image.folder ?? '(root)'}</dd>
                    </div>
                    {ocr ? (
                      <div className="flex justify-between gap-2">
                        <dt>OCR</dt>
                        <dd>
                          {ocr.engine} · {formatConfidence(ocr.confidenceAvg)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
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
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Photo groups
                  </h3>
                  {groups.length === 0 ? (
                    <p className="mt-1 text-sm text-slate-400">
                      Create a group from the Photo groups button first.
                    </p>
                  ) : (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <label htmlFor="detail-group-select" className="sr-only">
                        Choose a photo group
                      </label>
                      <select
                        id="detail-group-select"
                        data-testid="detail-group-select"
                        value={targetGroup}
                        onChange={(event) => {
                          setTargetGroup(event.target.value);
                          setGroupNotice(null);
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <option value="">Choose a group…</option>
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
                              setGroupNotice(`Added to ${name ?? 'the group'}.`);
                            })
                            .catch(() => setGroupNotice('Could not add the photo to that group.'));
                        }}
                      >
                        Add
                      </Button>
                    </div>
                  )}
                  {groupNotice ? (
                    <p role="status" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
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
                  {copiedRegion ? 'Copied ✓' : 'Copy selection'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copyText()}
                  disabled={!ocr?.fullText}
                >
                  {copied ? 'Copied ✓' : 'Copy text'}
                </Button>
                {image && onFindSimilar ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="find-similar"
                    onClick={() => onFindSimilar(image)}
                  >
                    <ImageIcon className="size-4" />
                    Find similar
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
                        .catch(() => setError('Could not delete the image.'));
                    }}
                  >
                    Delete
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
