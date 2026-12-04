import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Command } from '@/src/Command.js';
import {
	CommandManifest,
	MANIFEST_FORMAT_VERSION,
	defaultManifestPath,
	readManifest,
	stampFiles,
	stampsMatch,
	toManifestCommand,
	writeManifest,
} from '@/src/CommandManifest.js';

describe('CommandManifest', () => {
	let dir: string;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-manifest-'));
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	function manifest(overrides?: Partial<CommandManifest>): CommandManifest {
		return { formatVersion: MANIFEST_FORMAT_VERSION, files: [], commands: [], ...overrides };
	}

	describe('readManifest / writeManifest', () => {
		it('round-trips through disk', () => {
			const file = path.join(dir, 'manifest.json');
			writeManifest(file, manifest({ version: 'v1' }));

			expect(readManifest(file)).toEqual(manifest({ version: 'v1' }));
		});

		it('leaves no temp file behind', () => {
			const file = path.join(dir, 'manifest.json');
			writeManifest(file, manifest());

			expect(fs.readdirSync(dir)).toEqual(['manifest.json']);
		});

		it('creates missing parent directories', () => {
			const file = path.join(dir, 'nested', 'deep', 'manifest.json');
			writeManifest(file, manifest());

			expect(readManifest(file)).not.toBeNull();
		});

		it('returns null for a missing file', () => {
			expect(readManifest(path.join(dir, 'nope.json'))).toBeNull();
		});

		it('returns null for corrupt JSON', () => {
			const file = path.join(dir, 'manifest.json');
			fs.writeFileSync(file, '{ not json');

			expect(readManifest(file)).toBeNull();
		});

		it('returns null for an unknown format version, so shape changes rebuild instead of crashing', () => {
			const file = path.join(dir, 'manifest.json');
			fs.writeFileSync(file, JSON.stringify({ ...manifest(), formatVersion: 999 }));

			expect(readManifest(file)).toBeNull();
		});

		it('swallows write failures — an unwritable cache is a perf problem, not an error', () => {
			expect(() => writeManifest(dir, manifest())).not.toThrow();
		});
	});

	describe('stampFiles / stampsMatch', () => {
		it('stamps existing files and matches an untouched set', async () => {
			const a = path.join(dir, 'a.ts');
			const b = path.join(dir, 'b.ts');
			fs.writeFileSync(a, 'a');
			fs.writeFileSync(b, 'bb');

			const stamps = await stampFiles([a, b]);

			expect(stamps).toHaveLength(2);
			await expect(stampsMatch(stamps!, [a, b])).resolves.toBe(true);
		});

		it('returns null when any file cannot be stat’ed', async () => {
			await expect(stampFiles([path.join(dir, 'missing.ts')])).resolves.toBeNull();
		});

		it('detects a touched file', async () => {
			const a = path.join(dir, 'a.ts');
			fs.writeFileSync(a, 'a');
			const stamps = await stampFiles([a]);

			fs.appendFileSync(a, 'changed');

			await expect(stampsMatch(stamps!, [a])).resolves.toBe(false);
		});

		it('detects added and removed files', async () => {
			const a = path.join(dir, 'a.ts');
			const b = path.join(dir, 'b.ts');
			fs.writeFileSync(a, 'a');
			fs.writeFileSync(b, 'b');
			const stamps = await stampFiles([a]);

			await expect(stampsMatch(stamps!, [a, b])).resolves.toBe(false);
			await expect(stampsMatch(stamps!, [])).resolves.toBe(false);
		});
	});

	describe('defaultManifestPath', () => {
		it('lands in node_modules/.cache when one exists above the commands dir', () => {
			fs.mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
			const commands = path.join(dir, 'src', 'commands');
			fs.mkdirSync(commands, { recursive: true });

			const file = defaultManifestPath(commands);

			expect(file?.startsWith(path.join(dir, 'node_modules', '.cache', 'bob-core'))).toBe(true);
		});

		it('falls back to the OS temp dir without a node_modules anywhere', () => {
			expect(defaultManifestPath(dir)?.startsWith(path.join(os.tmpdir(), 'bob-core'))).toBe(true);
		});

		it('keys the file name on the resolved commands path', () => {
			expect(defaultManifestPath('/a/commands')).not.toBe(defaultManifestPath('/b/commands'));
			expect(defaultManifestPath('/a/commands')).toBe(defaultManifestPath('/a/./commands'));
		});
	});

	describe('toManifestCommand', () => {
		it('records the source file and strips ANSI styling from the description', () => {
			const Cmd = class extends Command {
				static command = 'deploy';
				static description = '\x1b[1mShip it\x1b[22m';
				async handle() {}
			};

			const spec = toManifestCommand(Cmd, '/src/deploy.ts');

			expect(spec.file).toBe('/src/deploy.ts');
			expect(spec.description).toBe('Ship it');
			expect(spec.name).toBe('deploy');
		});
	});
});
