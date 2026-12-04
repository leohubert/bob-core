import type { LoggerContract } from '@/src/contracts/index.js';
import { BobError } from '@/src/errors/BobError.js';
import { renderError } from '@/src/errors/renderError.js';

/**
 * Thrown when the user cancels a prompt — Ctrl+C, which `@inquirer/prompts` surfaces as
 * `ExitPromptError`.
 *
 * It is an error rather than an absent value on purpose. Returning `null` here made Ctrl+C
 * indistinguishable from answering "no", so every call site written `if (!value) return` carried on
 * as though the user had declined, and the command completed instead of stopping.
 */
export class PromptCancelledError extends BobError {
	readonly $type = 'PromptCancelledError' as const;

	constructor() {
		super('Cancelled by user.');
		this.name = 'PromptCancelledError';
	}

	pretty(logger: LoggerContract): void {
		renderError(logger, { title: 'cancelled' });
	}
}
