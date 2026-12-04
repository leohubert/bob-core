import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Command } from '@/src/Command.js';
import { CommandSpec, toCommandSpec } from '@/src/completion/specs.js';

/**
 * A per-directory snapshot of command metadata plus each command's source file, so dispatch can
 * import exactly one module instead of the whole directory. Extends the completion spec seam:
 * the same JSON answers TAB completion, `help`, and "which file owns command X".
 *
 * Same failure policy as the completion cache: a manifest that cannot be read or written is a
 * performance problem, never a correctness one — every fs error here degrades to a cold build.
 */

export type FileStamp = {
	path: string;
	mtimeMs: number;
	size: number;
};

export type ManifestCommand = CommandSpec & {
	/** Absolute path of the module whose default export is this command. */
	file: string;
};

export const MANIFEST_FORMAT_VERSION = 1;

export type CommandManifest = {
	formatVersion: typeof MANIFEST_FORMAT_VERSION;
	/** Host-supplied invalidation key (e.g. a build hash). Absent → stamp-based validation. */
	version?: string;
	/** Every walked importable file, command or not — a helper gaining a default export must invalidate. */
	files: FileStamp[];
	commands: ManifestCommand[];
};

/**
 * `node_modules/.cache/bob-core/<hash>.json` next to the commands directory when a `node_modules`
 * exists above it, else the OS temp dir. Keyed by the resolved path, so two CLIs on one machine
 * never share a manifest. `null` when the runtime blocks the lookup (Deno permissions) — callers
 * fall back to eager loading.
 */
export function defaultManifestPath(commandsPath: string): string | null {
	try {
		const resolved = path.resolve(commandsPath);
		const hash = crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 16);

		let dir = resolved;
		for (;;) {
			const nodeModules = path.join(dir, 'node_modules');
			if (fs.existsSync(nodeModules)) {
				return path.join(nodeModules, '.cache', 'bob-core', `${hash}.json`);
			}
			const parent = path.dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}

		return path.join(os.tmpdir(), 'bob-core', `${hash}.json`);
	} catch {
		return null;
	}
}

function isFileStamp(value: unknown): value is FileStamp {
	const stamp = value as FileStamp;
	return Boolean(stamp) && typeof stamp.path === 'string' && typeof stamp.mtimeMs === 'number' && typeof stamp.size === 'number';
}

function isManifestCommand(value: unknown): value is ManifestCommand {
	const spec = value as ManifestCommand;
	return (
		Boolean(spec) &&
		typeof spec.name === 'string' &&
		typeof spec.file === 'string' &&
		Array.isArray(spec.aliases) &&
		Array.isArray(spec.flags) &&
		Array.isArray(spec.args)
	);
}

/** Anything malformed — hand-edited, truncated, from a future format — reads as absent, never as a crash. */
export function readManifest(file: string): CommandManifest | null {
	try {
		const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as CommandManifest;
		const shapeOk =
			manifest.formatVersion === MANIFEST_FORMAT_VERSION &&
			Array.isArray(manifest.files) &&
			manifest.files.every(isFileStamp) &&
			Array.isArray(manifest.commands) &&
			manifest.commands.every(isManifestCommand);

		return shapeOk ? manifest : null;
	} catch {
		return null;
	}
}

/**
 * `null` when any file cannot be stat'ed — an unstampable directory must not be cached.
 * `mtimeMs` is floored: runtimes report different sub-millisecond precision for the same file,
 * and a Node-written manifest must still validate under Bun (and vice versa).
 */
export async function stampFiles(files: string[]): Promise<FileStamp[] | null> {
	try {
		return await Promise.all(
			files.map(async file => {
				const stat = await fs.promises.stat(file);
				return { path: file, mtimeMs: Math.floor(stat.mtimeMs), size: stat.size };
			}),
		);
	} catch {
		return null;
	}
}

/** True when `files` is exactly the stamped set and nothing was touched since the snapshot. */
export async function stampsMatch(expected: FileStamp[], files: string[]): Promise<boolean> {
	if (expected.length !== files.length) return false;

	const byPath = new Map(expected.map(stamp => [stamp.path, stamp]));
	if (files.some(file => !byPath.has(file))) return false;

	const actual = await stampFiles(files);
	if (!actual) return false;

	return actual.every(stamp => {
		const previous = byPath.get(stamp.path)!;
		return previous.mtimeMs === stamp.mtimeMs && previous.size === stamp.size;
	});
}

/** Written via a pid-suffixed temp file and rename, so racing processes never corrupt each other. */
export function writeManifest(file: string, manifest: CommandManifest): void {
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const temp = `${file}.${globalThis.process?.pid ?? 0}.tmp`;
		fs.writeFileSync(temp, JSON.stringify(manifest));
		fs.renameSync(temp, file);
	} catch {
		// See the module docblock: never surface cache write failures.
	}
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

/**
 * Descriptions are stripped of ANSI styling: the manifest is written from whatever terminal ran
 * the cold build, and codes baked there would leak into every later `help`/completion render.
 */
export function toManifestCommand(Cmd: typeof Command, file: string): ManifestCommand {
	const spec = toCommandSpec(Cmd);

	return {
		...spec,
		...(spec.description ? { description: spec.description.replace(ANSI_RE, '') } : {}),
		file,
	};
}
