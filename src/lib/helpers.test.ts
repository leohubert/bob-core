import { describe, expect, it, vi } from 'vitest';

import { BobError } from '@/src/errors/index.js';
import { isBobError } from '@/src/lib/helpers.js';

/**
 * A second, structurally identical copy of the base class — exactly what exists at runtime when a
 * compiled host bundles bob-core and then imports command files from disk, which resolve bob-core
 * again from node_modules. Errors thrown by those commands must still reach `pretty`.
 */
abstract class DuplicateBobError extends Error {
	abstract readonly $type: string;

	abstract pretty(logger: unknown): void;
}

class HostError extends BobError {
	$type = 'HostError';
	pretty = vi.fn();
}

class CommandFileError extends DuplicateBobError {
	$type = 'CommandFileError';
	pretty = vi.fn();
}

describe('isBobError', () => {
	it('recognises an error from the same copy of the framework', () => {
		expect(isBobError(new HostError('boom'))).toBe(true);
	});

	it('recognises an error from a second copy of the framework, so it is rendered instead of crashing', () => {
		expect(isBobError(new CommandFileError('boom'))).toBe(true);
	});

	it('rejects a plain error, which must keep propagating as a programmer bug', () => {
		expect(isBobError(new Error('boom'))).toBe(false);
		expect(isBobError(new TypeError('boom'))).toBe(false);
	});

	it('rejects a non-error that merely looks the part', () => {
		expect(isBobError({ $type: 'Nope', pretty: () => {} })).toBe(false);
		expect(isBobError(null)).toBe(false);
		expect(isBobError('boom')).toBe(false);
	});

	it('rejects an error carrying only one half of the contract', () => {
		const noPretty = Object.assign(new Error('boom'), { $type: 'Half' });
		const noType = Object.assign(new Error('boom'), { pretty: () => {} });

		expect(isBobError(noPretty)).toBe(false);
		expect(isBobError(noType)).toBe(false);
	});
});
