import { Command } from '@/src/Command.js';
import { CommandRegistry } from '@/src/CommandRegistry.js';
import { CommandSpec } from '@/src/completion/specs.js';
import { gray, green, yellow } from '@/src/lib/ansi.js';
import { generateSpace } from '@/src/lib/string.js';

/**
 * Baked in at build time (vite `define`): a runtime read of package.json cannot work inside a
 * bundle or a compiled binary, where the file does not exist on disk. The `typeof` guard covers
 * loaders that run the raw sources without the define (e.g. `npm start` via swc-node).
 */
declare const __BOB_CORE_VERSION__: string | undefined;
const coreVersion = typeof __BOB_CORE_VERSION__ === 'string' ? __BOB_CORE_VERSION__ : '0.0.0';

export type HelpCommandOptions = {
	commandRegistry: CommandRegistry;
	cliName?: string;
	cliVersion?: string;
};

export default class HelpCommand extends Command {
	static command = 'help';
	static description = 'Show help information about the CLI and its commands';

	constructor(private opts: HelpCommandOptions) {
		super();
	}

	async handle(): Promise<void> {
		// Specs, not classes: lazily discovered commands render from their manifest metadata
		// without importing a single command module.
		const commands = this.opts.commandRegistry.getCommandSpecs().filter(spec => !spec.hidden);

		const cliName = this.opts.cliName ?? 'Bob CLI';
		const version = this.opts.cliVersion ?? '0.0.0';

		this.logger.log(`${cliName} ${green(version)} (core: ${yellow(coreVersion)})

${yellow('Usage')}:
  command [options] [arguments]

${yellow('Available commands')}:
`);

		const maxCommandLength =
			Math.max(
				...commands.map(spec => {
					const aliasDisplay = spec.aliases.length > 0 ? ` (${spec.aliases.join(', ')})` : '';
					return spec.name.length + aliasDisplay.length;
				}),
			) ?? 0;
		const commandByGroups: { [key: string]: CommandSpec[] } = {};

		for (const spec of commands) {
			const commandGroup = spec.group ?? spec.name.split(':')[0];

			if (!commandByGroups[commandGroup]) {
				commandByGroups[commandGroup] = [];
			}

			commandByGroups[commandGroup].push(spec);
		}

		const sortedCommandsByGroups = Object.entries(commandByGroups)
			.sort(([groupA], [groupB]) => groupA.toLowerCase().localeCompare(groupB.toLowerCase()))
			.sort(([, commandsA], [, commandsB]) => commandsA.length - commandsB.length);

		for (const [group, groupCommands] of sortedCommandsByGroups) {
			const isGrouped = groupCommands.length > 1;

			if (isGrouped) {
				this.logger.log(yellow(`${group}:`));
			}

			const sortedGroupCommands = groupCommands.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

			for (const spec of sortedGroupCommands) {
				const aliasDisplay = spec.aliases.length > 0 ? gray(` (${spec.aliases.join(', ')})`) : '';
				const displayLength = spec.name.length + (spec.aliases.length > 0 ? ` (${spec.aliases.join(', ')})`.length : 0);
				let spaces = generateSpace(maxCommandLength - displayLength);
				if (isGrouped) {
					spaces = spaces.slice(2);
				}
				this.logger.log(`${isGrouped ? '  ' : ''}${green(spec.name)}${aliasDisplay} ${spaces} ${spec.description ?? ''}`);
			}
		}
	}
}
