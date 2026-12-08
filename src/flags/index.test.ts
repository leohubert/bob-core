import { describe, expect, expectTypeOf, it } from 'vitest';

import { Args } from '@/src/args/index.js';
import { Flags } from '@/src/flags/index.js';
import type { FlagsObject, FlagsSchema } from '@/src/lib/types.js';

describe('Flags builders', () => {
	it('should have option builder', () => {
		const flag = Flags.option({ options: ['a', 'b'] as const });
		expect(flag).toMatchObject({ type: 'option', options: ['a', 'b'] });
	});

	it('should type builders called without options in a FlagsSchema', () => {
		const _flags = {
			name: Flags.string(),
			count: Flags.number(),
			debug: Flags.boolean(),
			endpoint: Flags.url(),
			config: Flags.file(),
			out: Flags.directory(),
		} satisfies FlagsSchema;

		type F = FlagsObject<typeof _flags>;
		expectTypeOf<F['name']>().toEqualTypeOf<string | null>();
		expectTypeOf<F['count']>().toEqualTypeOf<number | null>();
		// Defaults to `false` at runtime, so never `null`.
		expectTypeOf<F['debug']>().toEqualTypeOf<boolean>();
		expectTypeOf<F['endpoint']>().toEqualTypeOf<URL | null>();
		expectTypeOf<F['config']>().toEqualTypeOf<string | null>();
		expectTypeOf<F['out']>().toEqualTypeOf<string | null>();
	});

	it('should type a boolean flag as boolean whatever its options', () => {
		const _flags = {
			verbose: Flags.boolean({ alias: 'v' }),
			color: Flags.boolean({ default: true }),
		} satisfies FlagsSchema;

		type F = FlagsObject<typeof _flags>;
		expectTypeOf<F['verbose']>().toEqualTypeOf<boolean>();
		expectTypeOf<F['color']>().toEqualTypeOf<boolean>();
	});
});

describe('Args builders', () => {
	it('should be a separate namespace from Flags', () => {
		expect(Args).not.toBe(Flags);
	});

	it('should not have boolean builder', () => {
		expect('boolean' in Args).toBe(false);
	});

	it('should work for string args', () => {
		const arg = Args.string({ required: true });
		expect(arg).toMatchObject({ type: 'string', required: true });
	});

	it('should work for file args', () => {
		const arg = Args.file({ exists: true, required: true });
		expect(arg).toMatchObject({ type: 'file', exists: true, required: true });
	});

	it('should work for option args', () => {
		const arg = Args.option({ options: ['json', 'csv'] as const });
		expect(arg).toMatchObject({ type: 'option', options: ['json', 'csv'] });
	});
});
