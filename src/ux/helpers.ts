import { ExitPromptError } from '@inquirer/core';

import { NonInteractivePromptError } from '@/src/errors/NonInteractivePromptError.js';
import { isInteractive } from '@/src/lib/tty.js';

/**
 * Wraps an inquirer prompt so that cancellation (Ctrl+C / SIGINT, surfaced as
 * `ExitPromptError`) resolves to `fallback` instead of throwing. Every other
 * exception propagates so genuine failures stay visible.
 *
 * Without a terminal the prompt is never shown: it throws {@link NonInteractivePromptError},
 * naming `question`, because a prompt nobody can answer hangs the process instead of failing it.
 */
export async function withCancelHandling<T>(fn: () => Promise<T>, fallback: T, question = 'a question'): Promise<T> {
	if (!isInteractive()) throw new NonInteractivePromptError(question.trim());

	try {
		return await fn();
	} catch (e) {
		if (e instanceof ExitPromptError || (e instanceof Error && e.name === 'ExitPromptError')) return fallback;
		throw e;
	}
}
