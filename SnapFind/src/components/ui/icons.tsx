//! Inline SVG glyphs for the settings surface (stroke style, 24×24 grid).
//! No icon dependency: these are the shapes the settings design calls for.

import type { SVGProps } from 'react';
import { cn } from '@/lib/utils/cn';

type IconProps = SVGProps<SVGSVGElement>;

function Glyph({ className, children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn('size-6', className)}
      {...props}
    >
      {children}
    </svg>
  );
}

export function KeyboardIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect x="2" y="6" width="20" height="12" rx="2.5" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
    </Glyph>
  );
}

export function PowerIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M12 3v9" />
      <path d="M7.4 6.6a7 7 0 1 0 9.2 0" />
    </Glyph>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </Glyph>
  );
}

export function FolderOpenIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.5 8V6.5a2 2 0 0 1 2-2h4L11 6.5h6.5a2 2 0 0 1 2 2V9" />
      <path d="M2.5 8.5h19l-2.1 8.6a2 2 0 0 1-1.95 1.5H5.8a2 2 0 0 1-1.95-1.6z" />
    </Glyph>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M4 7h16M9.5 7V4.8h5V7" />
      <path d="M6.3 7l.9 12a2 2 0 0 0 2 1.9h5.6a2 2 0 0 0 2-1.9l.9-12" />
      <path d="M10 11v6M14 11v6" />
    </Glyph>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M12 5v14M5 12h14" />
    </Glyph>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m9.5 6 6 6-6 6" />
    </Glyph>
  );
}

export function ChevronUpIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m6 14.5 6-6 6 6" />
    </Glyph>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m6 9.5 6 6 6-6" />
    </Glyph>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.5 12c2.6-4.6 5.8-6.9 9.5-6.9s6.9 2.3 9.5 6.9" />
      <circle cx="12" cy="13.2" r="2.7" />
    </Glyph>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M12 4v10.5" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M5 20h14" />
    </Glyph>
  );
}

export function ChipIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" />
    </Glyph>
  );
}

export function TypeIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.5 18.5 6.8 6.5l4.3 12" />
      <path d="M4 14.6h5.6" />
      <path d="M21.5 18.5l-3-8-3 8" />
      <path d="M19.5 15.7h-4" />
    </Glyph>
  );
}

export function CloudIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M17.4 18.5a3.6 3.6 0 0 0 .5-7.16A5.6 5.6 0 0 0 7.4 9.9a4.3 4.3 0 0 0 .3 8.6z" />
    </Glyph>
  );
}

export function ActivityIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M7 12.2h2.3l1.6-3.2 2.2 6 1.5-2.8H17" />
    </Glyph>
  );
}

export function LayersIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m12 3.5 8.5 4.6-8.5 4.6-8.5-4.6z" />
      <path d="m3.5 13.2 8.5 4.6 8.5-4.6" />
    </Glyph>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="8.8" cy="10" r="1.5" />
      <path d="m4.2 17.2 4.6-3.9 3.3 2.7 3.4-3.2 4.3 3.9" />
    </Glyph>
  );
}

export function GlobeIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.6 12h16.8" />
      <path d="M12 3.5c2.4 2.5 3.6 5.3 3.6 8.5s-1.2 6-3.6 8.5c-2.4-2.5-3.6-5.3-3.6-8.5s1.2-6 3.6-8.5" />
    </Glyph>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M14 4.5h5.5V10" />
      <path d="M19.5 4.5 11 13" />
      <path d="M18 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4.5" />
    </Glyph>
  );
}

export function GearIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7" />
    </Glyph>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m5 12.6 4.6 4.6L19 7.4" />
    </Glyph>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </Glyph>
  );
}

/** Product mark: rounded tile with a magnifier (app icon in the title bar). */
export function AppLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-indigo-500 text-white',
        className,
      )}
    >
      <SearchIcon className="size-5" />
    </span>
  );
}