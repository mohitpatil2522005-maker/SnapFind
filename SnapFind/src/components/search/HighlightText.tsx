//! Renders a backend snippet with `<mark>` segments as styled React nodes.
//! Parsing-based (see `src/lib/utils/highlight.ts`) — no raw HTML injection.

import { parseMarks } from '@/lib/utils/highlight';

export interface HighlightTextProps {
  snippet: string;
  className?: string;
}

export function HighlightText({ snippet, className }: HighlightTextProps) {
  const segments = parseMarks(snippet);
  return (
    <p className={className}>
      {segments.map((segment, index) =>
        segment.marked ? (
          <mark
            key={index}
            className="rounded-sm bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-400/80 dark:text-slate-900"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </p>
  );
}
