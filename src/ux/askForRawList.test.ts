import { rawlist } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForRawList } from '@/src/ux/askForRawList.js';

vi.mock('@inquirer/prompts', () => ({
	rawlist: vi.fn(),
}));

describe('askForRawList', () => {
	it('should call rawlist with choices', async () => {
		vi.mocked(rawlist).mockResolvedValue('val1');

		const choices = [
			{ key: '1', name: 'First', value: 'val1' },
			{ key: '2', name: 'Second', value: 'val2' },
		];
		const result = await askForRawList('Choose', choices);

		expect(rawlist).toHaveBeenCalledWith({
			message: 'Choose',
			choices,
			loop: undefined,
		});
		expect(result).toBe('val1');
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(rawlist).mockRejectedValue(newExitPromptError());

		await expect(askForRawList('Choose', [{ value: 'a' }])).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
