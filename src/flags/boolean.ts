import { custom } from '@/src/flags/custom.js';
import { formatPromptMessage } from '@/src/flags/helpers.js';
import type { CustomOptions, FlagOpts, InitFlagDefinition } from '@/src/lib/types.js';
import { parseBoolean } from '@/src/shared/parsers.js';

/**
 * Boolean flag (`--debug` / `--no-debug`). Defaults to `false` when omitted.
 * `D` is spelled out because an explicit `T` stops `custom` from inferring it: without it the
 * default is lost and the flag types as `boolean | null`. It is `boolean`, not `false`, so an
 * override such as `default: true` does not intersect to `never`.
 */
export const booleanFlag = custom<boolean, CustomOptions, InitFlagDefinition<boolean> & { default: boolean }>({
	default: false,
	parse: (v: any) => parseBoolean(v),
	ask: async (opts: FlagOpts) => {
		const promptText = formatPromptMessage(opts.name, opts.definition);
		return await opts.ux.askForToggle(promptText);
	},
	type: 'boolean',
});
