import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { Cli } from '@/src/Cli.js';
import { Command } from '@/src/Command.js';
import { Hooks } from '@/src/Hooks.js';
import { BobError } from '@/src/errors/BobError.js';
import { CommandNotFoundError } from '@/src/errors/CommandNotFoundError.js';
import { newTestLogger } from '@/src/fixtures.test.js';

function newCli<C = { user: string }>(ctx?: C) {
	return new Cli<C>({ name: 'Test CLI', logger: newTestLogger(), ctx: ctx ?? ({ user: 'leo' } as C) });
}

function makeCommand(name: string, handle: () => any = () => 0, statics: Record<string, unknown> = {}) {
	const cmd = class extends Command {
		static command = name;
		async handle() {
			return handle();
		}
	};
	return Object.assign(cmd, statics);
}

class TestBobError extends BobError {
	$type = 'TestBobError';
	pretty(): void {}
}

describe('Hooks', () => {
	it('runs the hooks of an event in registration order', async () => {
		const calls: string[] = [];
		const hooks = new Hooks().add('afterCommand', () => void calls.push('first')).add('afterCommand', async () => void calls.push('second'));

		await hooks.run('afterCommand', { command: Command, args: [], ctx: {}, exitCode: 0 });

		expect(calls).toEqual(['first', 'second']);
	});

	it('stops at the first non-zero exit code, skipping the hooks after it', async () => {
		const last = vi.fn();
		const hooks = new Hooks()
			.add('beforeCommand', () => 0)
			.add('beforeCommand', () => 3)
			.add('beforeCommand', last);

		expect(await hooks.run('beforeCommand', { command: Command, args: [], ctx: {} })).toBe(3);
		expect(last).not.toHaveBeenCalled();
	});
});

describe('Cli lifecycle hooks', () => {
	describe('beforeCommand and afterCommand', () => {
		it('wrap the command with the resolved class, its args and the context', async () => {
			const cli = newCli();
			const calls: string[] = [];
			const Deploy = makeCommand(
				'deploy',
				() => {
					calls.push('handle');
					return 4;
				},
				{ aliases: ['d'] },
			);
			await cli.withCommands(Deploy);

			const before = vi.fn(() => void calls.push('before'));
			const after = vi.fn(() => void calls.push('after'));
			cli.withHook('beforeCommand', before).withHook('afterCommand', after);

			expect(await cli.runCommand('d', 'prod')).toBe(4);

			expect(calls).toEqual(['before', 'handle', 'after']);
			expect(before).toHaveBeenCalledWith({ command: Deploy, args: ['prod'], ctx: { user: 'leo' } });
			expect(after).toHaveBeenCalledWith({ command: Deploy, args: ['prod'], ctx: { user: 'leo' }, exitCode: 4 });
		});

		it('let a hook read custom static metadata of the command', async () => {
			const cli = newCli();
			await cli.withCommands(
				makeCommand('quiet', () => 0, { hideBanner: true }),
				makeCommand('loud'),
			);
			const banner = vi.fn();
			cli.withHook('beforeCommand', ({ command }) => {
				if (!(command as typeof Command & { hideBanner?: boolean }).hideBanner) banner(command.command);
			});

			await cli.runCommand('quiet');
			await cli.runCommand('loud');

			expect(banner).toHaveBeenCalledExactlyOnceWith('loud');
		});

		it('a non-zero exit code from beforeCommand stops the command and skips afterCommand', async () => {
			const cli = newCli();
			const handle = vi.fn();
			const after = vi.fn();
			await cli.withCommands(makeCommand('deploy', handle));
			cli.withHook('beforeCommand', () => 2).withHook('afterCommand', after);

			expect(await cli.runCommand('deploy')).toBe(2);
			expect(handle).not.toHaveBeenCalled();
			expect(after).not.toHaveBeenCalled();
		});

		it('run before the flags are parsed, so before any prompt', async () => {
			const cli = newCli();
			const before = vi.fn();
			await cli.withCommands(makeCommand('deploy'));
			cli.withHook('beforeCommand', before);

			// An unknown flag fails at parse time: the hook has already run.
			expect(await cli.runCommand('deploy', '--nope')).toBe(1);
			expect(before).toHaveBeenCalled();
		});

		it('fire for the built-in help as well', async () => {
			const cli = newCli();
			const before = vi.fn();
			cli.withHook('beforeCommand', before);

			await cli.runCommand(undefined);

			expect(before).toHaveBeenCalledWith(expect.objectContaining({ command: expect.objectContaining({ command: 'help' }) }));
		});

		it('a BobError thrown by a hook is rendered like a command error', async () => {
			const cli = newCli();
			const handle = vi.fn();
			await cli.withCommands(makeCommand('deploy', handle));
			cli.withHook('beforeCommand', () => {
				throw new TestBobError('not logged in');
			});

			expect(await cli.runCommand('deploy')).toBe(1);
			expect(handle).not.toHaveBeenCalled();
		});
	});

	describe('commandNotFound', () => {
		it('a hook returning an exit code takes over the unknown name', async () => {
			const cli = newCli();
			const notFound = vi.fn(() => 0);
			cli.withHook('commandNotFound', notFound);

			expect(await cli.runCommand('plugin-thing', '--x')).toBe(0);
			expect(notFound).toHaveBeenCalledWith({ name: 'plugin-thing', args: ['--x'], ctx: { user: 'leo' } });
		});

		it('a hook returning nothing falls through to CommandNotFoundError', async () => {
			const cli = newCli();
			const final = vi.fn();
			cli.withHook('commandNotFound', () => undefined).withHook('finally', final);

			expect(await cli.runCommand('nope')).toBe(1);
			expect(final).toHaveBeenCalledWith(expect.objectContaining({ command: undefined, exitCode: 1, error: expect.any(CommandNotFoundError) }));
		});

		it('does not fire for a known name or alias', async () => {
			const cli = newCli();
			const notFound = vi.fn();
			await cli.withCommands(makeCommand('deploy', () => 0, { aliases: ['d'] }));
			cli.withHook('commandNotFound', notFound);

			await cli.runCommand('deploy');
			await cli.runCommand('d');

			expect(notFound).not.toHaveBeenCalled();
		});
	});

	describe('finally', () => {
		it('runs after a successful command with its exit code', async () => {
			const cli = newCli();
			const final = vi.fn();
			const Deploy = makeCommand('deploy', () => 5);
			await cli.withCommands(Deploy);
			cli.withHook('finally', final);

			await cli.runCommand('deploy');

			expect(final).toHaveBeenCalledWith({ command: Deploy, args: [], ctx: { user: 'leo' }, exitCode: 5, error: undefined });
		});

		it('runs after a BobError with exit code 1 and the error', async () => {
			const cli = newCli();
			const final = vi.fn();
			const error = new TestBobError('boom');
			await cli.withCommands(
				makeCommand('deploy', () => {
					throw error;
				}),
			);
			cli.withHook('finally', final);

			expect(await cli.runCommand('deploy')).toBe(1);
			expect(final).toHaveBeenCalledWith(expect.objectContaining({ exitCode: 1, error }));
		});

		it('runs before any other error propagates, without an exit code', async () => {
			const cli = newCli();
			const final = vi.fn();
			const error = new Error('bug');
			await cli.withCommands(
				makeCommand('deploy', () => {
					throw error;
				}),
			);
			cli.withHook('finally', final);

			await expect(cli.runCommand('deploy')).rejects.toBe(error);
			expect(final).toHaveBeenCalledWith(expect.objectContaining({ exitCode: undefined, error }));
		});
	});

	it('types the context of every hook from the Cli', () => {
		const cli = newCli<{ userId: string }>({ userId: '1' });

		cli.withHook('beforeCommand', ({ ctx }) => {
			expectTypeOf(ctx).toEqualTypeOf<{ userId: string }>();
		});
		cli.withHook('finally', ({ ctx, exitCode }) => {
			expectTypeOf(ctx).toEqualTypeOf<{ userId: string }>();
			expectTypeOf(exitCode).toEqualTypeOf<number | undefined>();
		});
	});
});
