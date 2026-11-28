/**
 * A light haptic tap, for presses that change something (a key, a chip, Save).
 *
 * - Android and other browsers with the Vibration API: a 10 ms vibration.
 * - iPhone: Safari has no vibration API, but since iOS 18 toggling a switch
 *   control plays the system tap haptic. This toggles a hidden one. It only
 *   works inside a tap handler, and does nothing on older iOS.
 * - Elsewhere: nothing.
 */
export function hapticTap(): void {
  try {
    if (typeof navigator.vibrate === 'function' && !isIos()) {
      navigator.vibrate(10);
      return;
    }
    if (isIos()) toggleHiddenSwitch();
  } catch {
    // Haptics are a nicety; never let them break a tap.
  }
}

function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Clicks the label of a hidden `<input type="checkbox" switch>` placed in
 * <head>. Being in <head> keeps it out of the page (and out of reach of a
 * modal dialog making the page inert), which is how the widely used
 * `ios-haptics` approach does it.
 */
function toggleHiddenSwitch(): void {
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.append(input);
  document.head.append(label);
  label.click();
  label.remove();
}
