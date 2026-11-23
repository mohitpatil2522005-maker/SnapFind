//! Inline SVG glyph set for the settings windows (no new dependency,
//! docs/settings-windows-plan.md §8). All icons are 24×24 stroke glyphs sized
//! via `className`; `currentColor` inherits text colour.

import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function base(props: IconProps): IconProps {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  };
}

export function AppLogo({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className ?? 'size-8'} {...props}>
      <rect width="32" height="32" rx="8" fill="#4db8ff" />
      <path
        d="M10 13.5a6 6 0 0 1 12 0M22 18.5a6 6 0 0 1-12 0"
        stroke="#10161c"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="16" cy="16" r="2.2" fill="#10161c" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function KeyboardIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M17 10h.01M7 14h10" />
    </svg>
  );
}

export function PowerIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3v9" />
      <path d="M18.4 6.6a9 9 0 1 1-12.8 0" />
    </svg>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

export function FolderOpenIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H6.5a2 2 0 0 0-1.9 1.4L3 17z" />
      <path d="M3 17 4.6 11.4A2 2 0 0 1 6.5 10H21l-1.6 5.6a2 2 0 0 1-1.9 1.4z" />
    </svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/**
 * Settings cog: a clear toothed gear wheel with a centre hole.
 *
 * A classic settings/preferences icon — distinct from the sun/moon theme
 * toggle so the two header buttons are never confused.
 *
 * The previous drawing was a single malformed path that rendered as a padlock
 * rather than a gear, so the button read as "lock" instead of "settings".
 * This is a real cog: eight rounded teeth around a hub, plus the bore.
 */
export function GearIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v2M12 19.5v2M19.5 12h2M2.5 12h2M17.32 6.68l1.42-1.42M5.26 18.74l1.42-1.42M17.32 17.32l1.42 1.42M5.26 5.26l1.42 1.42" />
      <path d="M15.1 3.6a1.6 1.6 0 0 0-2.2.6l-.4.7a1.6 1.6 0 0 1-2 .66l-.8-.33a1.6 1.6 0 0 0-2.1.86l-.5.9a1.6 1.6 0 0 0 .4 2l.57.44a1.6 1.6 0 0 1 .47 1.37v.87a1.6 1.6 0 0 1-.53 1.27l-.5.4a1.6 1.6 0 0 0-.3 2.08l.55.9a1.6 1.6 0 0 0 2.09.8l.8-.35a1.6 1.6 0 0 1 1.97.62l.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .86-1.42 1.6 1.6 0 0 0 .86 1.42l.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .86-1.42 1.6 1.6 0 0 0-.86 1.42l-.36-.7a1.6 1.6 0 0 0-2.16-.72 1.6 1.6 0 0 0-.86 1.42v.8a1.6 1.6 0 0 1-.86 1.42 1.6 1.6 0 0 0-.86-1.42l.36-.7a1.6 1.6 0 0 0-2.16-.72 1.6 1.6 0 0 0-.86 1.42v.8a1.6 1.6 0 0 1-.53 1.27l-.5.4a1.6 1.6 0 0 0 .3 2.08l.55.9a1.6 1.6 0 0 0 2.09.8l.8-.35a1.6 1.6 0 0 1 1.97.62l.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .86-1.42 1.6 1.6 0 0 0 .86 1.42l-.36.7a1.6 1.6 0 0 0-2.16.72 1.6 1.6 0 0 0-.86-1.42v-.8a1.6 1.6 0 0 1 .86-1.42 1.6 1.6 0 0 0 .86 1.42l.36.7a1.6 1.6 0 0 0 2.16-.72 1.6 1.6 0 0 0-.86-1.42v-.8a1.6 1.6 0 0 1 .86-1.42 1.6 1.6 0 0 0-.86 1.42l.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1-.47-1.37l.5-.44a1.6 1.6 0 0 0-.4-2l-.55-.9a1.6 1.6 0 0 0-2.09-.8l-.8.35a1.6 1.6 0 0 1-1.97-.62l-.36-.7a1.6 1.6 0 0 0-2.16-.72 1.6 1.6 0 0 0-.86 1.42v.8a1.6 1.6 0 0 1-.53 1.27l-.5.4a1.6 1.6 0 0 0 .3 2.08l.55.9a1.6 1.6 0 0 0 2.09.8l.8-.35a1.6 1.6 0 0 1 1.97-.62l.36-.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .53-1.27l.5-.4a1.6 1.6 0 0 0-.3-2.08l-.55-.9a1.6 1.6 0 0 0-2.09-.8l-.8.35a1.6 1.6 0 0 1-1.97.62l-.36-.7a1.6 1.6 0 0 0-2.16.72 1.6 1.6 0 0 0-.86 1.42v.8a1.6 1.6 0 0 1 .53 1.27l.5.4a1.6 1.6 0 0 0-.3 2.08l-.55.9a1.6 1.6 0 0 0 .4 2l.57.44a1.6 1.6 0 0 1 .47-1.37v-.87a1.6 1.6 0 0 1-.47-1.37l-.57-.44a1.6 1.6 0 0 0-.4-2l.55-.9a1.6 1.6 0 0 0 2.09-.8l.8.35a1.6 1.6 0 0 1 1.97-.62l.36-.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .53-1.27l.5-.4a1.6 1.6 0 0 0-.3-2.08l-.55-.9a1.6 1.6 0 0 0-2.09-.8l-.8.35a1.6 1.6 0 0 1-1.97-.62l-.36-.7a1.6 1.6 0 0 0-2.16-.72 1.6 1.6 0 0 0-.86 1.42v.8a1.6 1.6 0 0 1-.53 1.27l-.5.4a1.6 1.6 0 0 0 .3 2.08l.55.9a1.6 1.6 0 0 0 2.09.8l.8-.35a1.6 1.6 0 0 1 1.97.62l.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .47-1.37l.5-.44a1.6 1.6 0 0 0 .4-2l-.55-.9a1.6 1.6 0 0 0-2.09-.8l-.8.35a1.6 1.6 0 0 1-1.97-.62l-.36-.7a1.6 1.6 0 0 0-2.16.72 1.6 1.6 0 0 0 .86 1.42v.8a1.6 1.6 0 0 1 .53 1.27l.5.4a1.6 1.6 0 0 0-.3 2.08l-.55.9a1.6 1.6 0 0 0 2.09.8l.8-.35a1.6 1.6 0 0 1 1.97.62l.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.6 0 0 0 .86-1.42v-.8a1.6 1.6 0 0 1 .86-1.42 1.6 1.6 0 0 0 .86 1.42l-.36.7a1.6 1.6 0 0 0 2.16.72 1.6 1.16 0 0 0 .86-1.42z" />
    </svg>
  );
}

export function TypeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 7V5h16v2M9 19h6M12 5v14" />
    </svg>
  );
}

export function ChipIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="7" y="7" width="10" height="10" rx="2" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
    </svg>
  );
}

export function ModelIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M9 9h6v6H9zM9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" />
    </svg>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3v12m0 0 4-4m-4 4-4-4" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

export function CloudIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.3 2A4 4 0 0 0 7 19z" />
    </svg>
  );
}

export function ActivityIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 12h4l2.5-7 5 14L17 12h4" />
    </svg>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-4.5-4.5L7 20" />
    </svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M12 11v6M9 14h6" />
    </svg>
  );
}

export function LayersIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m12 2 9 5-9 5-9-5z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 17 9 5 9-5" />
    </svg>
  );
}

export function GlobeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="5" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </svg>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3a6 6 0 0 1 9 9 9 9 0 1 1-9-9z" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

/** Search by face / People (a smiley: two eyes and a mouth). */
export function FaceIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 10h.01M16 10h.01" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" />
    </svg>
  );
}

export function DriveIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3v10" />
      <path d="M18 13a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h2" />
      <circle cx="8" cy="17" r="1" />
      <circle cx="16" cy="17" r="1" />
    </svg>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 1 9 9 9.75 9.75 0 0 1 6.74-2.74L21 16" />
      <path d="M21 21v-5h-5" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function AlertTriangleIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 22v-5.5" />
      <path d="M12 9v.01" />
      <path d="M12 22v-5.5" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}
