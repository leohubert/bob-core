import { withCancelHandling } from '@/src/ux/helpers.js';

export type AskForRawListOptions = {
	loop?: boolean;
};

export async function askForRawList<V = string>(
	message: string,
	choices: Array<{ key?: string; name?: string; value: V }>,
	opts?: AskForRawListOptions,
): Promise<V | null> {
	const { rawlist } = await import('@inquirer/prompts');
	return withCancelHandling(
		() =>
			rawlist<V>({
				message,
				choices,
				loop: opts?.loop,
			}),
		null,
	);
}
