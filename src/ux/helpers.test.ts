import { ExitPromptError } from '@inquirer/core';
import { describe, expect, it, vi } from 'vitest';

import { NonInteractivePromptError } from '@/src/errors/NonInteractivePromptError.js';
import { newTestLogger, withoutTerminal } from '@/src/fixtures.test.js';
import { withCancelHandling } from '@/src/ux/helpers.js';

describe('withCancelHandling', () => {
	it('should return the result of the function', async () => {
		const result = await withCancelHandling(() => Promise.resolve('hello'), 'fallback');
		expect(result).toBe('hello');
	});

	it('should return fallback on ExitPromptError', async () => {
		const result = await withCancelHandling(() => Promise.reject(new ExitPromptError('cancelled')), 'fallback');
		expect(result).toBe('fallback');
	});

	it('should return fallback on ExitPromptError from different package instance', async () => {
		const foreignError = new Error('User force closed the prompt with SIGINT');
		foreignError.name = 'ExitPromptError';
		const result = await withCancelHandling(() => Promise.reject(foreignError), 'fallback');
		expect(result).toBe('fallback');
	});

	it('should re-throw non-ExitPromptError errors', async () => {
		await expect(withCancelHandling(() => Promise.reject(new Error('other')), 'fallback')).rejects.toThrow('other');
	});
});

describe('withCancelHandling without a terminal', () => {
	it('fails at once instead of waiting for an answer nobody can give', async () => {
		withoutTerminal();
		const prompt = vi.fn(() => new Promise<string>(() => {}));

		await expect(withCancelHandling(prompt, null, 'Replace it?')).rejects.toThrow(NonInteractivePromptError);
		expect(prompt).not.toHaveBeenCalled();
	});

	it('names the question it could not ask, and how to avoid it', async () => {
		withoutTerminal();
		const error = await withCancelHandling(() => Promise.resolve('never'), null, '\n  Replace it?').catch(e => e);
		const logger = newTestLogger();

		error.pretty(logger);
		const output = logger.log.mock.calls.flat().join('\n');

		expect(output).toContain('Replace it?');
		expect(output).toMatch(/not a terminal/);
		expect(output).toMatch(/flag/);
	});
});
