import type { LoggerContract } from '@/src/contracts/index.js';
import { bold, dim, red, yellow } from '@/src/lib/ansi.js';

export type ErrorDetail = [label: string, value: string];

export type RenderErrorOptions = {
	title: string;
	details?: ErrorDetail[];
	hint?: string;
};

export function quote(name: string): string {
	return bold(yellow(`'${name}'`));
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

function visibleWidth(s: string): number {
	return s.replace(ANSI_RE, '').length;
}

/**
 * Renders to `logger.error` — stderr — never `log`. A CLI's own output is routinely redirected
 * (`mycli completion fish > ~/.config/fish/completions/mycli.fish`), and an error on stdout ends up
 * inside that file instead of in front of the user.
 */
export function renderError(logger: LoggerContract, opts: RenderErrorOptions): void {
	const { title, details, hint } = opts;
	const hasGutter = (details && details.length > 0) || hint != undefined;

	const bar = dim('│');
	const corner = dim('└─');

	logger.error('');
	logger.error(`  ${red('error:')} ${title}`);

	if (hasGutter) {
		logger.error(`   ${bar}`);

		if (details && details.length > 0) {
			const widths = details.map(([l]) => visibleWidth(l));
			const maxLabel = Math.max(...widths);
			for (let i = 0; i < details.length; i++) {
				const [label, value] = details[i];
				const pad = ' '.repeat(maxLabel - widths[i]);
				logger.error(`   ${bar}  ${label}${pad}  ${value}`);
			}
		}

		if (hint != undefined) {
			logger.error(`   ${bar}`);
			logger.error(`   ${corner} try: ${hint}`);
		} else {
			logger.error(`   ${bar}`);
		}
	}

	logger.error('');
}
