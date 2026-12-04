import type { LoggerContract } from '@/src/contracts/index.js';
import { BobError } from '@/src/errors/BobError.js';
import { quote, renderError } from '@/src/errors/renderError.js';

/**
 * Thrown instead of showing a prompt when stdin is not a terminal (cron, CI, a pipe): nobody is
 * there to answer, so waiting would hang the process instead of failing it.
 */
export class NonInteractivePromptError extends BobError {
	readonly $type = 'NonInteractivePromptError' as const;

	constructor(public readonly question: string) {
		super(`Cannot ask ${quote(question)}: stdin is not a terminal.`);
	}

	pretty(logger: LoggerContract): void {
		renderError(logger, {
			title: `cannot ask ${quote(this.question)}`,
			details: [['reason', 'stdin is not a terminal (cron, CI, a pipe): nobody can answer']],
			hint: 'pass the answer as a flag or argument',
		});
	}
}
