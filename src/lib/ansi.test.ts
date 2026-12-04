import { afterEach, describe, expect, it, vi } from 'vitest';

import { bold, dim, gray, green, yellow } from '@/src/lib/ansi.js';

describe('ansi', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('emits plain text by default (non-TTY test environment)', () => {
		expect(bold('hello')).toBe('hello');
		expect(green('hello')).toBe('hello');
	});

	it('emits escape codes when FORCE_COLOR is set', () => {
		vi.stubEnv('FORCE_COLOR', '1');

		expect(bold('hello')).toBe('\x1b[1mhello\x1b[22m');
		expect(dim('hello')).toBe('\x1b[2mhello\x1b[22m');
		expect(yellow('hello')).toBe('\x1b[33mhello\x1b[39m');
		expect(gray('hello')).toBe('\x1b[90mhello\x1b[39m');
	});

	it('nests styles with independent reset codes', () => {
		vi.stubEnv('FORCE_COLOR', '1');

		expect(bold(yellow('x'))).toBe('\x1b[1m\x1b[33mx\x1b[39m\x1b[22m');
	});

	it('disables colors when NO_COLOR is non-empty', () => {
		vi.stubEnv('NO_COLOR', '1');

		expect(bold('hello')).toBe('hello');
	});

	it('FORCE_COLOR=0 disables even when NO_COLOR is unset', () => {
		vi.stubEnv('FORCE_COLOR', '0');

		expect(green('hello')).toBe('hello');
	});

	it('FORCE_COLOR wins over NO_COLOR', () => {
		vi.stubEnv('FORCE_COLOR', '1');
		vi.stubEnv('NO_COLOR', '1');

		expect(green('hello')).toBe('\x1b[32mhello\x1b[39m');
	});
});
