import { expand } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForExpand } from '@/src/ux/askForExpand.js';

vi.mock('@inquirer/prompts', () => ({
	expand: vi.fn(),
}));

describe('askForExpand', () => {
	it('should call expand with choices', async () => {
		vi.mocked(expand).mockResolvedValue('yes');

		const choices = [
			{ key: 'y' as const, name: 'Yes', value: 'yes' },
			{ key: 'n' as const, name: 'No', value: 'no' },
		];
		const result = await askForExpand('Proceed?', choices);

		expect(expand).toHaveBeenCalledWith({
			message: 'Proceed?',
			choices,
			default: undefined,
		});
		expect(result).toBe('yes');
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(expand).mockRejectedValue(newExitPromptError());

		await expect(askForExpand('Proceed?', [{ key: 'y', name: 'Yes', value: 'yes' }])).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
