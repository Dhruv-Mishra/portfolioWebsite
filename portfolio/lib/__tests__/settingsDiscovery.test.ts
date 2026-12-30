import { describe, expect, it, vi } from 'vitest';
import { TERMINAL_COMMAND_NAME_SET } from '@/lib/terminalCommandNames';
import { createCommandRegistry } from '@/lib/terminalCommands';

describe('settings discovery', () => {
  it('includes settings in terminal autocomplete', () => {
    expect(TERMINAL_COMMAND_NAME_SET.has('settings')).toBe(true);
  });

  it('registers a terminal settings command with a clean route target', () => {
    const push = vi.fn();
    const result = createCommandRegistry({ push } as never).settings([]);

    expect(result).toMatchObject({ output: 'Opening site settings...' });
    if ('action' in result) result.action?.();
    expect(push).toHaveBeenCalledWith('/settings');
  });
});