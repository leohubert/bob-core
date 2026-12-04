import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';

/** `@inquirer/prompts` hands back a cancelable promise; a stubbed prompt in a test may not. */
type CancelablePrompt<T> = Promise<T> & { cancel?: () => void };

/**
 * Matches a thrown value by `name` alone — not `instanceof`, and not even "is it an Error".
 *
 * The instance comes from whichever `@inquirer/core` copy the prompt package resolved, which is
 * never guaranteed to be the one we could import ourselves, and across a realm boundary even
 * `instanceof Error` stops holding.
 */
function isNamed(e: unknown, name: string): boolean {
	return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === name;
}

const EXHAUSTED = Symbol('stdin-exhausted');

/**
 * Resolves when stdin can no longer deliver an answer — `< /dev/null`, a closed descriptor, or a
 * producer that finishes without writing one.
 */
function watchStdinEnd(): { reached: Promise<typeof EXHAUSTED>; dispose: () => void } {
	const stdin = process.stdin;

	if (stdin.readableEnded || stdin.destroyed) {
		return { reached: Promise.resolve(EXHAUSTED), dispose: () => {} };
	}

	let settle!: () => void;
	const reached = new Promise<typeof EXHAUSTED>(resolve => {
		settle = () => resolve(EXHAUSTED);
	});

	stdin.once('end', settle);
	stdin.once('close', settle);

	return {
		reached,
		dispose: () => {
			stdin.off('end', settle);
			stdin.off('close', settle);
		},
	};
}

/**
 * Wraps an inquirer prompt so it always settles, and so the two ways an answer never arrives stay
 * distinguishable. Every other exception propagates, so genuine failures stay visible.
 *
 * **The user cancelled** (Ctrl+C, surfaced as `ExitPromptError`) throws {@link PromptCancelledError}.
 * It must not come back as a value: returning `null` made Ctrl+C identical to answering "no", so a
 * call site written `if (!value) return` carried on and the command finished anyway.
 *
 * **stdin ran out** resolves to `fallback`, because there is a better error further up than
 * "cancelled" — a missing required value knows its own name, and a declined suggestion is just an
 * unknown command. Left unwrapped this case never settles at all: the process hangs for as long as
 * the stream is held open, and exits `0` the moment it is not — success for a command that never ran.
 */
export async function withCancelHandling<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
	// Started before the watcher attaches, so inquirer's own stdin handlers are registered ahead of
	// ours: an answer arriving with the EOF that delivered it still wins the race below.
	const prompt = fn() as CancelablePrompt<T>;
	const stdin = watchStdinEnd();

	try {
		const outcome = await Promise.race([prompt, stdin.reached]);

		if (outcome !== EXHAUSTED) {
			return outcome as T;
		}

		// Cancelled rather than abandoned: inquirer keeps stdin listeners until told to stop, and
		// those are what hold the event loop open.
		prompt.cancel?.();
		await prompt.catch(() => undefined);

		return fallback;
	} catch (e) {
		if (isNamed(e, 'ExitPromptError')) throw new PromptCancelledError();
		// Our own cancellation from the branch above, in the case where it beat the race.
		if (isNamed(e, 'CancelPromptError')) return fallback;
		throw e;
	} finally {
		stdin.dispose();
	}
}
