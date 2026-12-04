import type { Command } from '@/src/Command.js';
import { ContextDefinition } from '@/src/lib/types.js';

/**
 * Lifecycle events a {@link Cli} emits around every command it runs, for what concerns all of
 * them: an update banner, timing, telemetry, auth checks, git-style external commands.
 *
 * Modelled on oclif's `prerun`, `postrun`, `command_not_found` and `finally` hooks and commander's
 * `preAction` / `postAction`. `command` is the resolved class (after aliases and "did you mean?"),
 * so a hook can read its static metadata, custom fields included.
 *
 * Each entry is `[options the hook receives, what it may return]`.
 */
export type HookEvents<C extends ContextDefinition = ContextDefinition> = {
	/**
	 * A command was found and is about to run, before its flags and args are parsed (so before any
	 * prompt). Return a non-zero exit code to stop it: the command does not run and `afterCommand`
	 * is skipped. Fires for the built-in help too.
	 */
	beforeCommand: [{ command: typeof Command; args: string[]; ctx: C }, void | number];

	/** The command returned without throwing, whatever its exit code. */
	afterCommand: [{ command: typeof Command; args: string[]; ctx: C; exitCode: number }, void];

	/**
	 * No command or alias has this name. Return an exit code to take over (e.g. run an external
	 * `mycli-<name>` binary); return nothing to fall through to the "did you mean?" prompt and then
	 * `CommandNotFoundError`.
	 */
	commandNotFound: [{ name: string; args: string[]; ctx: C }, void | number];

	/**
	 * The run is over, whatever happened. `command` is unset when none was resolved; `error` is what
	 * was thrown, if anything; `exitCode` is unset when that error is not a `BobError` and is about to
	 * propagate. A hook that throws here replaces that outcome: keep it safe.
	 */
	finally: [{ command: typeof Command | undefined; args: string[]; ctx: C; exitCode: number | undefined; error: unknown }, void];
};

export type HookEvent = keyof HookEvents;

export type HookOptions<E extends HookEvent, C extends ContextDefinition = ContextDefinition> = HookEvents<C>[E][0];

export type Hook<E extends HookEvent, C extends ContextDefinition = ContextDefinition> = (
	options: HookOptions<E, C>,
) => HookEvents<C>[E][1] | Promise<HookEvents<C>[E][1]>;

/**
 * The hooks registered on a {@link Cli}, run in registration order and awaited one by one. A hook
 * that throws stops the run like a command would: a `BobError` is rendered and exits with 1.
 */
export class Hooks<C extends ContextDefinition = ContextDefinition> {
	private readonly hooks: { [E in HookEvent]?: Array<Hook<E, C>> } = {};

	add<E extends HookEvent>(event: E, hook: Hook<E, C>): this {
		const hooks = (this.hooks[event] ??= []) as Array<Hook<E, C>>;
		hooks.push(hook);
		return this;
	}

	/**
	 * Runs the hooks of `event` and returns the first result `isFinal` accepts, skipping the hooks
	 * after it; undefined when none does. By default, a non-zero exit code is final.
	 */
	async run<E extends HookEvent>(
		event: E,
		options: HookOptions<E, C>,
		isFinal: (result: unknown) => result is number = (result): result is number => typeof result === 'number' && result !== 0,
	): Promise<number | undefined> {
		for (const hook of (this.hooks[event] ?? []) as Array<Hook<E, C>>) {
			const result = await hook(options);
			if (isFinal(result)) return result;
		}
		return undefined;
	}
}
