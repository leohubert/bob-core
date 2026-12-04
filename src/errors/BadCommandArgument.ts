import type { LoggerContract } from '@/src/contracts/index.js';
import { BobError } from '@/src/errors/BobError.js';
import { ErrorDetail, quote, renderError } from '@/src/errors/renderError.js';
import { dim, green, yellow } from '@/src/lib/ansi.js';
import { FlagDefinition } from '@/src/lib/types.js';

export type ArgumentProps = {
	arg: string;
	value?: any;
	reason?: string;
};

/** Thrown when a positional argument's value cannot be converted by its `parse` function. */
export class BadCommandArgument extends BobError {
	readonly $type = 'BadCommandArgument' as const;

	constructor(
		public readonly detail: ArgumentProps,
		public readonly argDefinition?: FlagDefinition,
	) {
		let message = `Argument "${detail.arg}" value is invalid.`;
		if (detail.reason) {
			message += ` Reason: ${detail.reason}`;
		} else {
			message += ` Value: "${detail.value}"`;
		}
		super(message);
	}

	pretty(logger: LoggerContract): void {
		const details: ErrorDetail[] = [];
		if (this.detail.value != undefined) details.push([dim('value'), yellow(`"${this.detail.value}"`)]);
		if (this.detail.reason != undefined) details.push([dim('reason'), this.detail.reason]);
		if (this.argDefinition?.help != undefined) details.push([dim('help'), green(this.argDefinition.help)]);

		renderError(logger, {
			title: `argument ${quote(this.detail.arg)} is invalid`,
			details,
		});
	}
}
