import { search } from '@inquirer/prompts';
import { describe, expect, it, vi } from 'vitest';

import { PromptCancelledError } from '@/src/errors/PromptCancelledError.js';
import { newExitPromptError } from '@/src/fixtures.test.js';
import { askForSearch } from '@/src/ux/askForSearch.js';

vi.mock('@inquirer/prompts', () => ({
	search: vi.fn(),
}));

describe('askForSearch', () => {
	it('should call search with message and source', async () => {
		const source = vi.fn().mockResolvedValue([{ name: 'Result', value: 'val' }]);
		vi.mocked(search).mockResolvedValue('val');

		const result = await askForSearch('Search', source);

		expect(search).toHaveBeenCalledWith({
			message: 'Search',
			source,
			pageSize: undefined,
			validate: undefined,
		});
		expect(result).toBe('val');
	});

	it("propagates a cancel rather than answering on the user's behalf", async () => {
		const source = vi.fn().mockResolvedValue([]);
		vi.mocked(search).mockRejectedValue(newExitPromptError());

		await expect(askForSearch('Search', source)).rejects.toBeInstanceOf(PromptCancelledError);
	});
});
