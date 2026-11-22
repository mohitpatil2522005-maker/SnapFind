//! Determinate progress bar for model downloads. Uses the native `<progress>`
//! element (real semantics, no aria plumbing) styled by `.sf-progress` in
//! `styles/global.css`. The fill grows from the inline-start edge in both LTR
//! and RTL automatically.

export function ProgressBar({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  /** Accessible description, e.g. "137 MB of 391 MB". */
  label: string;
}) {
  const clamped = Math.min(max, Math.max(0, value));
  return (
    <progress
      className="sf-progress"
      value={clamped}
      max={max}
      aria-label={label}
    />
  );
}
