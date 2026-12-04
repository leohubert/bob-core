import type { LoggerContract } from '@/src/contracts/index.js';
import { BobError } from '@/src/errors/BobError.js';
import { ErrorDetail, quote, renderError } from '@/src/errors/renderError.js';
import { dim, green, yellow } from '@/src/lib/ansi.js';
import { FlagDefinition } from '@/src/lib/types.js';

export type BadFlagParams = {
	flag: string;
	value?: any;
	reason?: string;
};

/** Thrown when a flag's value cannot be converted by its `parse` function (validation failure, type mismatch, …). */
export class BadCommandFlag extends BobError {
	readonly $type = 'BadCommandFlag' as const;

	constructor(
		public readonly param: BadFlagParams,
		public readonly flagDefinition?: FlagDefinition,
	) {
		let message = `Flag "${param.flag}" value is invalid.`;
		if (param.reason) {
			message += ` Reason: ${param.reason}`;
		} else {
			message += ` Value: "${param.value}"`;
		}
		super(message);
	}

	pretty(logger: LoggerContract): void {
		const details: ErrorDetail[] = [];
		if (this.param.value != undefined) details.push([dim('value'), yellow(`"${this.param.value}"`)]);
		if (this.param.reason != undefined) details.push([dim('reason'), this.param.reason]);
		if (this.flagDefinition?.help != undefined) details.push([dim('help'), green(this.flagDefinition.help)]);

		renderError(logger, {
			title: `flag ${quote(this.param.flag)} is invalid`,
			details,
		});
	}
}
