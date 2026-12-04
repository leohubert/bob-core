import { select } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForSelect } from '@/src/ux/askForSelect.js';

vi.mock('@inquirer/prompts', () => ({
	select: vi.fn(),
}));

describe('askForSelect', () => {
	it('should normalize string choices', async () => {
		vi.mocked(select).mockResolvedValue('Option 1');

		const result = await askForSelect('Choose', ['Option 1', 'Option 2']);

		expect(select).toHaveBeenCalledWith({
			message: 'Choose',
			choices: [
				{ name: 'Option 1', value: 'Option 1' },
				{ name: 'Option 2', value: 'Option 2' },
			],
			default: undefined,
			pageSize: undefined,
			loop: undefined,
		});
		expect(result).toBe('Option 1');
	});

	it('should pass SelectOption objects through', async () => {
		vi.mocked(select).mockResolvedValue('val1');

		await askForSelect('Choose', [{ name: 'First', value: 'val1' }]);

		expect(select).toHaveBeenCalledWith(
			expect.objectContaining({
				choices: [{ name: 'First', value: 'val1' }],
			}),
		);
	});

	it('should throw on empty choices', async () => {
		await expect(askForSelect('Choose', [])).rejects.toThrow('No options provided');
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(select).mockRejectedValue(newExitPromptError());

		await expect(askForSelect('Choose', ['Option 1'])).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
