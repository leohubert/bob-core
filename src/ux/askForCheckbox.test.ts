import { checkbox } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForCheckbox } from '@/src/ux/askForCheckbox.js';

vi.mock('@inquirer/prompts', () => ({
	checkbox: vi.fn(),
}));

describe('askForCheckbox', () => {
	it('should normalize string choices', async () => {
		vi.mocked(checkbox).mockResolvedValue(['a', 'b']);

		const result = await askForCheckbox('Select', ['a', 'b', 'c']);

		expect(checkbox).toHaveBeenCalledWith(
			expect.objectContaining({
				message: 'Select',
				choices: [
					{ name: 'a', value: 'a', disabled: undefined, checked: undefined, description: undefined },
					{ name: 'b', value: 'b', disabled: undefined, checked: undefined, description: undefined },
					{ name: 'c', value: 'c', disabled: undefined, checked: undefined, description: undefined },
				],
			}),
		);
		expect(result).toEqual(['a', 'b']);
	});

	it('should throw on empty choices', async () => {
		await expect(askForCheckbox('Select', [])).rejects.toThrow('No options provided');
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(checkbox).mockRejectedValue(newExitPromptError());

		await expect(askForCheckbox('Select', ['a'])).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
