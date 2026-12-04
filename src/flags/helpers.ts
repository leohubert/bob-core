import { bold, gray, green, yellow } from '@/src/lib/ansi.js';
import type { FlagDefinition } from '@/src/lib/types.js';

export function formatPromptMessage(name: string, definition: FlagDefinition): string {
	const isMultiple = definition.multiple === true;

	let promptText = definition.required ? `${bold(yellow(name))} is required` : `Enter ${bold(yellow(name))}`;
	if (definition.description) {
		promptText += `: ${gray(`(${definition.description})`)}`;
	}
	promptText += ` ${green(`(${definition.type}${isMultiple ? '[]' : ''})`)}\n`;

	return promptText;
}

export function normalizeAliases(alias: string | readonly string[] | undefined): readonly string[] {
	if (alias == undefined) return [];
	return typeof alias === 'string' ? [alias] : alias;
}

/**
 * Formats an alias with the correct dash prefix for help/error output:
 * single-character aliases get one dash (`-v`), multi-character aliases get
 * two (`--verbose`). This matches POSIX/minimist parsing conventions.
 */
export function formatAlias(alias: string): string {
	return alias.length === 1 ? `-${alias}` : `--${alias}`;
}
