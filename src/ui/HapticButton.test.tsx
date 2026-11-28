import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetModules();
  Reflect.deleteProperty(navigator, 'vibrate');
});

const setUserAgent = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value);

/** Loads HapticButton fresh, so IS_IOS is worked out for the mocked user agent. */
async function loadHapticButton() {
  return (await import('./HapticButton.tsx')).HapticButton;
}

describe('HapticButton on iPhone', () => {
  it('puts a label over the button, linked to its own hidden native switch', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X)');
    const HapticButton = await loadHapticButton();
    const { container } = render(<HapticButton onClick={() => {}}>Save</HapticButton>);

    const input = container.querySelector('input');
    const label = container.querySelector('label');
    expect(input?.hasAttribute('switch')).toBe(true);
    expect(input?.type).toBe('checkbox');
    expect(label?.htmlFor).toBe(input?.id);
  });

  it('runs onClick once for a tap on the overlay and toggles the switch', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X)');
    const HapticButton = await loadHapticButton();
    const onClick = vi.fn();
    const { container } = render(<HapticButton onClick={onClick}>Save</HapticButton>);

    fireEvent.click(container.querySelector('label')!);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(container.querySelector('input')!.checked).toBe(true);
  });

  it('still works from the keyboard through the real button', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X)');
    const HapticButton = await loadHapticButton();
    const onClick = vi.fn();
    render(<HapticButton onClick={onClick}>Save</HapticButton>);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('has no overlay when disabled, so taps reach the disabled button', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X)');
    const HapticButton = await loadHapticButton();
    const { container } = render(
      <HapticButton onClick={() => {}} disabled>
        Save
      </HapticButton>,
    );
    expect(container.querySelector('label')).toBeNull();
  });
});

describe('HapticButton elsewhere', () => {
  it('vibrates briefly on Android and adds no overlay', async () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 15)');
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const HapticButton = await loadHapticButton();
    const onClick = vi.fn();
    const { container } = render(<HapticButton onClick={onClick}>Save</HapticButton>);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(container.querySelector('label')).toBeNull();
  });
});
