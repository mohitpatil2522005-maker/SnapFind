//! Safe `<mark>` snippet parsing. Snippets from the backend wrap matched terms
//! in `<mark>`…`</mark>`; we parse them into segments and render React nodes —
//! never `dangerouslySetInnerHTML`.

export interface HighlightSegment {
  text: string;
  marked: boolean;
}

const MARK_PATTERN = /<mark>([\s\S]*?)<\/mark>/g;

/** Split a snippet into plain/marked segments. */
export function parseMarks(snippet: string): HighlightSegment[] {
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const match of snippet.matchAll(MARK_PATTERN)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      segments.push({ text: snippet.slice(cursor, start), marked: false });
    }
    segments.push({ text: match[1], marked: true });
    cursor = start + match[0].length;
  }
  if (cursor < snippet.length) {
    segments.push({ text: snippet.slice(cursor), marked: false });
  }
  return segments;
}

/** The plain text of a snippet (marks stripped). */
export function stripMarks(snippet: string): string {
  return parseMarks(snippet)
    .map((s) => s.text)
    .join('');
}
