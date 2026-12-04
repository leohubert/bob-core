import { describe, expect, it, vi } from 'vitest';

/**
 * Regression tripwire for the startup budget's single biggest line item: the prompt libraries
 * (~33 ms) must never return to the eager import graph. A reverted `import { input } from
 * '@inquirer/prompts'` at any askFor* module top would break no other test — every prompt test
 * mocks the package identically for static and dynamic imports — but it breaks this one, because
 * vitest only runs a mock factory when the mocked module is actually imported.
 */
const loaded = vi.hoisted(() => ({ prompts: false, fileSelector: false }));

vi.mock('@inquirer/prompts', () => {
	loaded.prompts = true;
	return { input: vi.fn().mockResolvedValue('ok') };
});
vi.mock('inquirer-file-selector', () => {
	loaded.fileSelector = true;
	return { fileSelector: vi.fn().mockResolvedValue('/tmp') };
});

describe('lazy prompt imports', () => {
	it('importing the UX barrel and constructing UX loads no prompt library', async () => {
		const { UX } = await import('@/src/ux/index.js');
		new UX();

		expect(loaded.prompts).toBe(false);
		expect(loaded.fileSelector).toBe(false);
	});

	it('the first prompt call is what loads @inquirer/prompts', async () => {
		const { askForInput } = await import('@/src/ux/askForInput.js');

		await expect(askForInput('question')).resolves.toBe('ok');
		expect(loaded.prompts).toBe(true);
	});
});
