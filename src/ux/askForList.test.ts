import { input } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForList } from '@/src/ux/askForList.js';

vi.mock('@inquirer/prompts', () => ({
	input: vi.fn(),
}));

describe('askForList', () => {
	it('should split input by comma by default', async () => {
		vi.mocked(input).mockResolvedValue('a, b, c');

		const result = await askForList('Enter items');

		expect(result).toEqual(['a', 'b', 'c']);
	});

	it('should split by custom separator', async () => {
		vi.mocked(input).mockResolvedValue('a|b|c');

		const result = await askForList('Enter items', { separator: '|' });

		expect(result).toEqual(['a', 'b', 'c']);
	});

	it('should filter empty strings', async () => {
		vi.mocked(input).mockResolvedValue('a,,b, ,c');

		const result = await askForList('Enter items');

		expect(result).toEqual(['a', 'b', 'c']);
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		vi.mocked(input).mockRejectedValue(newExitPromptError());

		await expect(askForList('Enter items')).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
