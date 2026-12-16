//! Host-platform detection for surfaces whose **copy and controls** must change
//! with the device (design spec §4.6 and §5).
//!
//! The desktop build exposes a global hotkey, "start with Windows" and DirectX
//! GPU acceleration. None of those exist on Android/iOS, where the same cards
//! must read as *quick launch / share sheet*, *background indexing* and *NPU
//! acceleration* — keeping the identical card hierarchy and styling. The cards
//! stay the same shape; only the words and the control they drive change.
//!
//! Detection is UA-based (there is no device-type API in the webview), matching
//! what `lib/android-import` has always done. Every helper is safe to call in
//! jsdom/node, where `navigator` may be absent.

/** True on Android: the Tauri webview UA and mobile browsers both say "Android". */
export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

/** True on iOS/iPadOS, including iPadOS 13+ which reports "Macintosh" + touch. */
export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ masquerades as desktop Safari; the touch-point count gives it away.
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

/**
 * True when the settings copy should use the mobile variants.
 *
 * Note this is a *host* check, not a viewport check: a narrow desktop window is
 * still a desktop (it keeps the hotkey card and the Ctrl+Shift+F picker), which
 * is why this does not sniff `matchMedia`. Layout adaptation is handled by the
 * `sm:`/`md:`/`lg:` breakpoints; this only decides which OS-specific card is
 * truthful.
 */
export function isMobileUi(): boolean {
  return isAndroid() || isIos();
}

/** True when the host is a desktop OS (the inverse of {@link isMobileUi}). */
export function isDesktopUi(): boolean {
  return !isMobileUi();
}
