import { Command } from '@/src/Command.js';
import { BobError } from '@/src/errors/index.js';

export function isBobError(err: unknown): err is BobError {
	if (err instanceof BobError) {
		return true;
	}

	// Duck-typed as well, never `instanceof` alone — same reason as `isBobCommandClass` below. A
	// compiled host bundles bob-core and then imports its command files from disk, which resolve
	// bob-core again from node_modules: an error thrown in a command is built from the *other* copy
	// of this class. Without this, it fails the check, escapes `ExceptionHandler` unrendered, and
	// the runtime prints it as an unhandled crash. `$type` and `pretty` are the whole contract.
	return err instanceof Error && typeof (err as Partial<BobError>).$type === 'string' && typeof (err as Partial<BobError>).pretty === 'function';
}

export function isBobCommandClass(cls: unknown): cls is typeof Command {
	if (typeof cls !== 'function') {
		return false;
	}

	return (cls as any).prototype instanceof Command || (cls as any).$type === 'BobCommand';
}
