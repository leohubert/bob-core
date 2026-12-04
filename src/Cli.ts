import path from 'node:path';

import { Command } from '@/src/Command.js';
import { CommandRegistry, CommandRegistryOptions, CommandResolver, CommandsPathOptions, FileImporter } from '@/src/CommandRegistry.js';
import { ExceptionHandler } from '@/src/ExceptionHandler.js';
import { Logger } from '@/src/Logger.js';
import CompleteCommand, { CompleteCommandOptions } from '@/src/commands/CompleteCommand.js';
import CompletionCommand, { CompletionCommandOptions } from '@/src/commands/CompletionCommand.js';
import HelpCommand, { HelpCommandOptions } from '@/src/commands/HelpCommand.js';
import { COMPLETE_COMMAND } from '@/src/completion/types.js';
import { isBobCommandClass } from '@/src/lib/helpers.js';
import { ContextDefinition } from '@/src/lib/types.js';

/**
 * Best effort at "what did the user type to get here". Correct for a node script and for a
 * single-file compiled binary; hosts that rename or wrap their entry point should pass `binName`.
 */
function defaultBinName(): string {
	const entry = process.argv[1] ?? process.argv[0] ?? 'cli';

	return path.basename(entry, path.extname(entry));
}

export type CliOptions<C extends ContextDefinition = ContextDefinition> = {
	ctx?: C;
	name?: string;
	version?: string;
	logger?: Logger;
	/**
	 * The executable name as users type it, e.g. `bdg`. Distinct from `name`, which is the
	 * human-facing title shown in help. Used by the generated completion scripts, which must call
	 * the binary by its real name. Defaults to the basename of the running script.
	 */
	binName?: string;
	/**
	 * Skips the built-in `completion` / `__complete` pair. They install as a set — the script
	 * `completion` prints is what calls `__complete` — so one switch governs both.
	 */
	disableCompletion?: boolean;
};

/**
 * CLI host. Wires together a {@link CommandRegistry}, {@link ExceptionHandler},
 * and the built-in {@link HelpCommand}, and provides the entry point used by
 * binaries to dispatch a command.
 *
 * The `C` generic threads a typed application context through to every command
 * registered with the CLI.
 */
export class Cli<C extends ContextDefinition = ContextDefinition> {
	private readonly ctx?: C;
	private readonly logger: Logger;

	public readonly commandRegistry: CommandRegistry;
	private readonly exceptionHandler: ExceptionHandler;

	private readonly helpCommand: Command;

	protected newCommandRegistry(opts: CommandRegistryOptions) {
		return new CommandRegistry(opts);
	}

	protected newHelpCommand(opts: HelpCommandOptions) {
		return new HelpCommand(opts);
	}

	protected newCompletionCommand(opts: CompletionCommandOptions) {
		return new CompletionCommand(opts);
	}

	protected newCompleteCommand(opts: CompleteCommandOptions) {
		return new CompleteCommand(opts);
	}

	protected newExceptionHandler(opts: { logger: Logger }) {
		return new ExceptionHandler(opts.logger);
	}

	constructor(opts: CliOptions<C> = {}) {
		this.ctx = opts.ctx;
		this.logger = opts.logger ?? new Logger();
		this.commandRegistry = this.newCommandRegistry({
			logger: this.logger,
		});
		this.exceptionHandler = this.newExceptionHandler({
			logger: this.logger,
		});
		this.helpCommand = this.newHelpCommand({
			cliName: opts.name,
			cliVersion: opts.version,
			commandRegistry: this.commandRegistry,
		});

		// Registered so they resolve by name like any other command — `help`, `completion fish`,
		// and the hidden endpoint the generated completion scripts call. `help` stays outside the
		// guard below: it renders by measuring the widest command name, which has no answer for an
		// empty registry.
		this.commandRegistry.registerBuiltInCommand(this.helpCommand);

		if (!opts.disableCompletion) {
			const binName = opts.binName ?? defaultBinName();
			this.commandRegistry.registerBuiltInCommand(this.newCompletionCommand({ binName }));
			this.commandRegistry.registerBuiltInCommand(this.newCompleteCommand({ commandRegistry: this.commandRegistry }));
		}
	}

	/** Registers a custom resolver used by `loadCommandsPath` to import command modules. */
	withCommandResolver(resolver: CommandResolver) {
		this.commandRegistry.withCommandResolver(resolver);
		return this;
	}

	/** Overrides how command files are imported (useful for tests / virtual filesystems). */
	withFileImporter(importer: FileImporter) {
		this.commandRegistry.withFileImporter(importer);
		return this;
	}

	/**
	 * Registers commands by class, instance, or directory path.
	 *
	 * Classes and instances register immediately. A string is a directory, and it is only *queued* —
	 * the walk happens on the first {@link runCommand}, so `__complete` can answer from a spec
	 * snapshot without importing a single command module. Code reaching past this into
	 * `cli.commandRegistry` should `await commandRegistry.ensureLoaded()` first.
	 *
	 * Directory sources are manifest-backed by default: command metadata is cached on disk so warm
	 * runs import only the dispatched command's file. Pass `{ path, manifest: false }` for the
	 * previous import-everything behavior, or `{ path, version, cacheFile }` to control
	 * invalidation and placement (see {@link CommandsPathOptions}).
	 */
	async withCommands(...commands: Array<typeof Command<C> | Command<C> | string | CommandsPathOptions>) {
		for (const command of commands) {
			if (typeof command === 'string') {
				this.commandRegistry.deferCommandsPath({ path: command, manifest: true });
			} else if (typeof command === 'function') {
				this.registerCommand(command);
			} else if (isBobCommandClass(command.constructor)) {
				// Duck-typed via $type, never instanceof: a bundled host and its runtime-imported
				// command files can hold two copies of this class.
				this.registerCommand(command.constructor as typeof Command);
			} else {
				this.commandRegistry.deferCommandsPath({ manifest: true, ...(command as CommandsPathOptions) });
			}
		}
	}

	/**
	 * Resolves and runs a command. Bob errors are formatted by the
	 * {@link ExceptionHandler} and yield a non-zero exit code; non-Bob errors
	 * propagate so they remain visible in stack traces. Returns the exit code.
	 */
	async runCommand(command: string | typeof Command | Command | undefined, ...args: string[]): Promise<number> {
		if (!command) {
			return await this.runHelpCommand();
		}

		// `__complete` is the one command that must not pay for command discovery: it answers from the
		// manifest and imports a module only for a dynamic slot. Everything else, `help` included,
		// needs the registry *discovered* — names and specs known — but not hydrated: dispatch imports
		// the one command it runs, and `help` renders from specs.
		if (command !== COMPLETE_COMMAND) {
			await this.commandRegistry.ensureDiscovered();
		}

		return await this.commandRegistry.runCommand(this.ctx ?? {}, command, ...args).catch(this.exceptionHandler.handle.bind(this.exceptionHandler));
	}

	/** Convenience entry point that prints help with the registered commands. */
	async runHelpCommand(): Promise<number> {
		return await this.runCommand(this.helpCommand);
	}

	protected registerCommand(command: typeof Command<C>) {
		this.commandRegistry.registerCommand(command);
	}
}
