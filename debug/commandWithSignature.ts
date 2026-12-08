import { Command as BaseCommand, CommandWithSignature as BaseCommandWithSignature, FlagsSchema } from '@/src/index.js';

import { CommandContext } from './command.js';
import { LoggerVerboseFlag } from './options/LoggerVerboseOption.js';

/**
 * Legacy string-signature base, kept to check `CommandWithSignature` still works.
 */
export abstract class CommandWithSignature extends BaseCommandWithSignature<CommandContext> {
	static override baseFlags: FlagsSchema = {
		...BaseCommand.baseFlags,
		verbose: LoggerVerboseFlag,
	};
}
