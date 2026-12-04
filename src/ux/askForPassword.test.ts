import { password } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForPassword } from '@/src/ux/askForPassword.js';

vi.mock('@inquirer/prompts', () => ({
	password: vi.fn(),
}));

describe('askForPassword', () => {
	it('should call password with message', async () => {
		vi.mocked(password).mockResolvedValue('secret');

		const result = await askForPassword('Enter password');

		expect(password).toHaveBeenCalledWith({
			message: 'Enter password',
			mask: undefined,
			validate: undefined,
		});
		expect(result).toBe('secret');
	});

	it('should pass mask option', async () => {
		vi.mocked(password).mockResolvedValue('secret');

		await askForPassword('Enter', { mask: '*' });

		expect(password).toHaveBeenCalledWith(expect.objectContaining({ mask: '*' }));
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(password).mockRejectedValue(newExitPromptError());

		await expect(askForPassword('Enter')).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
