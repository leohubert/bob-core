import { Command } from '@/src/Command.js';
import { CommandRegistry, CommandRegistryOptions, CommandResolver, FileImporter } from '@/src/CommandRegistry.js';
import { ExceptionHandler } from '@/src/ExceptionHandler.js';
import { Hook, HookEvent, Hooks } from '@/src/Hooks.js';
import { Logger } from '@/src/Logger.js';
import HelpCommand, { HelpCommandOptions } from '@/src/commands/HelpCommand.js';
import { ContextDefinition } from '@/src/lib/types.js';

export type CliOptions<C extends ContextDefinition = ContextDefinition> = {
	ctx?: C;
	name?: string;
	version?: string;
	logger?: Logger;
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
	private readonly hooks = new Hooks<C>();

	private readonly helpCommand: Command;

	protected newCommandRegistry(opts: CommandRegistryOptions) {
		return new CommandRegistry(opts);
	}

	protected newHelpCommand(opts: HelpCommandOptions) {
		return new HelpCommand(opts);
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
	 * Replaces {@link defaultExclude} (`*.test.*` / `*.spec.*`): files whose path, relative to the
	 * commands path, matches a glob are not loaded.
	 */
	withExclude(exclude: readonly string[]) {
		this.commandRegistry.withExclude(exclude);
		return this;
	}

	/**
	 * Registers a lifecycle hook: `beforeCommand`, `afterCommand`, `commandNotFound` or `finally`
	 * (see {@link HookEvents}). Hooks of one event run in registration order.
	 */
	withHook<E extends HookEvent>(event: E, hook: Hook<E, C>) {
		this.hooks.add(event, hook);
		return this;
	}

	/**
	 * Registers commands by class, instance, or directory path. String args are
	 * treated as filesystem paths and walked via the registry's resolver.
	 */
	async withCommands(...commands: Array<typeof Command<C> | Command<C> | string>) {
		for (const command of commands) {
			if (typeof command === 'string') {
				await this.commandRegistry.loadCommandsPath(command);
			} else if (typeof command === 'function') {
				this.registerCommand(command);
			} else {
				this.registerCommand(command.constructor as typeof Command);
			}
		}
	}

	/**
	 * Resolves and runs a command, with its lifecycle hooks. Bob errors (from the command or a hook)
	 * are formatted by the {@link ExceptionHandler} and yield a non-zero exit code; non-Bob errors
	 * propagate so they remain visible in stack traces. Returns the exit code.
	 */
	async runCommand(command: string | typeof Command | Command | undefined, ...args: string[]): Promise<number> {
		if (!command) {
			return await this.runHelpCommand();
		}

		const ctx = (this.ctx ?? {}) as C;
		const run: { command?: typeof Command; exitCode?: number; error?: unknown } = {};

		try {
			run.exitCode = await this.dispatch(ctx, command, args, run);
		} catch (e) {
			run.error = e;
			// Rethrows anything but a BobError, which still goes through `finally` below.
			run.exitCode = this.exceptionHandler.handle(e as Error);
		} finally {
			await this.hooks.run('finally', { command: run.command, args, ctx, exitCode: run.exitCode, error: run.error });
		}

		return run.exitCode;
	}

	/** Convenience entry point that prints help with the registered commands. */
	async runHelpCommand(): Promise<number> {
		return await this.runCommand(this.helpCommand);
	}

	private async dispatch(ctx: C, command: string | typeof Command | Command, args: string[], run: { command?: typeof Command }): Promise<number> {
		if (typeof command === 'string' && !this.commandRegistry.hasCommand(command)) {
			// Any number, 0 included, means a hook handled the unknown name.
			const handled = await this.hooks.run('commandNotFound', { name: command, args, ctx }, (result): result is number => typeof result === 'number');
			if (handled !== undefined) return handled;
		}

		const instance = await this.commandRegistry.resolveCommand(command);
		run.command = instance.constructor as typeof Command;

		const stopped = await this.hooks.run('beforeCommand', { command: run.command, args, ctx });
		if (stopped !== undefined) return stopped;

		const exitCode = (await instance.run({ ctx, logger: this.logger, args })) ?? 0;
		await this.hooks.run('afterCommand', { command: run.command, args, ctx, exitCode });

		return exitCode;
	}

	protected registerCommand(command: typeof Command<C>) {
		this.commandRegistry.registerCommand(command);
	}
}
