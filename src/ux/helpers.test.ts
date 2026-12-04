import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { withCancelHandling } from '@/src/ux/helpers.js';

/** A prompt that never answers on its own, like a real one waiting on a silent stream. */
function pendingPrompt<T>(): Promise<T> & { cancel: () => void } {
	let reject!: (e: Error) => void;
	const promise = new Promise<T>((_resolve, rej) => {
		reject = rej;
	}) as Promise<T> & { cancel: () => void };

	promise.cancel = vi.fn(() => {
		const error = new Error('Prompt was canceled');
		error.name = 'CancelPromptError';
		reject(error);
	});

	return promise;
}

/** Drives `process.stdin`'s end/close the way an exhausted pipe would, then restores it. */
function stdinEnds(): () => void {
	return () => process.stdin.emit('end');
}

describe('withCancelHandling', () => {
	it('should return the result of the function', async () => {
		const result = await withCancelHandling(() => Promise.resolve('hello'), 'fallback');
		expect(result).toBe('hello');
	});

	it('throws on Ctrl+C rather than returning the fallback, so cancelling stops the command', async () => {
		// Returning `fallback` here made Ctrl+C indistinguishable from answering "no": every call
		// site written `if (!value) return` carried on and the command completed anyway.
		const cancel = withCancelHandling(() => Promise.reject(newExitPromptError('User force closed the prompt with SIGINT')), 'fallback');

		await expect(cancel).rejects.toBeInstanceOf(PromptCancelledError);
	});

	it('detects Ctrl+C by error name, whichever copy of @inquirer/core threw it', async () => {
		const thrown = newExitPromptError();
		Object.setPrototypeOf(thrown, Object.prototype); // not even an Error subclass we could match on

		await expect(withCancelHandling(() => Promise.reject(thrown), 'fallback')).rejects.toBeInstanceOf(PromptCancelledError);
	});

	it('should re-throw non-ExitPromptError errors', async () => {
		await expect(withCancelHandling(() => Promise.reject(new Error('other')), 'fallback')).rejects.toThrow('other');
	});

	it('falls back and cancels the prompt when stdin ends without answering', async () => {
		// Left alone, a prompt on an exhausted stream never settles: the process hangs while the
		// stream is held open and exits 0 the moment it is not — success for a command never run.
		const prompt = pendingPrompt<string>();
		const end = stdinEnds();

		const result = withCancelHandling(() => prompt, 'fallback');
		end();

		await expect(result).resolves.toBe('fallback');
		// Cancelled, not merely abandoned: inquirer holds stdin listeners that stop the loop draining.
		expect(prompt.cancel).toHaveBeenCalled();
	});

	it('falls back without prompting at all once stdin has already ended', async () => {
		const realEnded = process.stdin.readableEnded;
		Object.defineProperty(process.stdin, 'readableEnded', { value: true, configurable: true });
		onTestFinished(() => {
			Object.defineProperty(process.stdin, 'readableEnded', { value: realEnded, configurable: true });
		});

		const prompt = pendingPrompt<string>();

		await expect(withCancelHandling(() => prompt, 'fallback')).resolves.toBe('fallback');
	});

	it('keeps an answer that arrives together with the EOF that delivered it', async () => {
		// `printf 'y\n' | cli` is a real pattern: the answer and the end of the stream land together,
		// and the answer has to win.
		const end = stdinEnds();

		const result = withCancelHandling(() => Promise.resolve('answered'), 'fallback');
		end();

		await expect(result).resolves.toBe('answered');
	});

	it('stops listening to stdin once it has an answer, so prompts do not pile up listeners', async () => {
		const before = process.stdin.listenerCount('end');

		await withCancelHandling(() => Promise.resolve('hello'), 'fallback');

		expect(process.stdin.listenerCount('end')).toBe(before);
	});
});
