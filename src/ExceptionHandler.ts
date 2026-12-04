import type { LoggerContract } from '@/src/contracts/index.js';
import { isBobError } from '@/src/lib/helpers.js';

/**
 * Default error dispatcher used by {@link Cli.runCommand}.
 *
 * Renders {@link BobError}s through their `pretty` method and returns `1` — a plain "failed",
 * usable directly as a process exit code. Any other error type propagates unchanged: these
 * typically represent programmer bugs and should not be silently formatted as user-facing errors.
 */
export class ExceptionHandler {
	private readonly logger: LoggerContract;

	constructor(logger: LoggerContract) {
		this.logger = logger;
	}

	handle(err: Error) {
		if (isBobError(err)) {
			err.pretty(this.logger);

			// Not a negative number: `process.exit` truncates to the low 8 bits, so -1 reaches the
			// shell as 255 — indistinguishable from a crash, for an error already rendered for the user.
			return 1;
		}
		throw err;
	}
}
