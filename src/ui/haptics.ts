/**
 * Haptics on the web.
 *
 * - Android and other browsers with the Vibration API: `vibrateTap()` gives a
 *   short vibration.
 * - iPhone: Safari has no vibration API. Since iOS 17.4 a native
 *   `<input type="checkbox" switch>` plays the system tap haptic when toggled,
 *   but from iOS 26.5 only a real finger tap counts; a script can't trigger it.
 *   `HapticButton` handles that by laying an invisible label over the button
 *   that toggles its own hidden switch, so the user's tap plays the haptic.
 */

/** True on iPhone and iPad (including iPads that report themselves as a Mac). */
export const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** A 10 ms vibration where the Vibration API exists (not iPhone). */
export function vibrateTap(): void {
  try {
    if (!IS_IOS && typeof navigator.vibrate === 'function') navigator.vibrate(10);
  } catch {
    // Haptics are a nicety; never let them break a tap.
  }
}
