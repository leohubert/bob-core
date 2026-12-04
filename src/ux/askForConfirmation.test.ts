import { confirm } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForConfirmation } from '@/src/ux/askForConfirmation.js';

vi.mock('@inquirer/prompts', () => ({
	confirm: vi.fn(),
}));

describe('askForConfirmation', () => {
	it('should call confirm with default message', async () => {
		vi.mocked(confirm).mockResolvedValue(true);

		const result = await askForConfirmation();

		expect(confirm).toHaveBeenCalledWith({
			message: 'Do you want to continue?',
			default: false,
			transformer: undefined,
		});
		expect(result).toBe(true);
	});

	it('should call confirm with custom message and options', async () => {
		vi.mocked(confirm).mockResolvedValue(false);

		const result = await askForConfirmation('Are you sure?', { default: true });

		expect(confirm).toHaveBeenCalledWith({
			message: 'Are you sure?',
			default: true,
			transformer: undefined,
		});
		expect(result).toBe(false);
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(confirm).mockRejectedValue(newExitPromptError());

		await expect(askForConfirmation('Confirm?')).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
