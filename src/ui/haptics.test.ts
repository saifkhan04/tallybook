import { afterEach, describe, expect, it, vi } from 'vitest';
import { hapticTap } from './haptics.ts';

const setUserAgent = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value);

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'vibrate');
});

describe('hapticTap', () => {
  it('vibrates briefly where the Vibration API exists', () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 15)');
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    hapticTap();
    expect(vibrate).toHaveBeenCalledWith(10);
  });

  it('toggles a hidden switch on iPhone and leaves nothing behind', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)');
    const clicked: string[] = [];
    document.addEventListener('click', (event) => clicked.push((event.target as Element).tagName), { once: true });
    hapticTap();
    expect(clicked).toEqual(['LABEL']);
    expect(document.querySelector('input[switch]')).toBeNull();
  });

  it('does nothing elsewhere', () => {
    setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)');
    expect(() => hapticTap()).not.toThrow();
    expect(document.querySelector('input[switch]')).toBeNull();
  });
});
