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

function toggleHiddenSwitch(): void {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  label.append(input);
  // Inside an open modal dialog, the rest of the page is inert, so add it to the dialog.
  (document.querySelector('dialog[open]') ?? document.body).append(label);
  label.click();
  label.remove();
}
