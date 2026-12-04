import fs from 'node:fs';
import path from 'node:path';

import { Command } from '@/src/Command.js';
import { ManifestCommand, defaultManifestPath, readManifest, stampFiles, stampsMatch, toManifestCommand, writeManifest } from '@/src/CommandManifest.js';
import { Logger } from '@/src/Logger.js';
import { StringSimilarity } from '@/src/StringSimilarity.js';
import { CommandSpec, toCommandSpec } from '@/src/completion/specs.js';
import { CommandNotFoundError } from '@/src/errors/CommandNotFoundError.js';
import { bold, dim, green, red, yellow } from '@/src/lib/ansi.js';
import { isBobCommandClass } from '@/src/lib/helpers.js';
import { isInteractive } from '@/src/lib/tty.js';
import { ContextDefinition } from '@/src/lib/types.js';
import { UX } from '@/src/ux/index.js';

export type CommandResolver = (path: string) => Promise<typeof Command | null>;
export type FileImporter = (filePath: string) => Promise<unknown>;

/** A directory source for {@link CommandRegistry.deferCommandsPath} with its manifest policy. */
export type CommandsPathOptions = {
	path: string;
	/** Cache command metadata on disk and import only the dispatched command's file. Default `false` here; `Cli.withCommands` turns it on. */
	manifest?: boolean;
	/** Where the manifest lives. Defaults next to the nearest `node_modules` (see {@link defaultManifestPath}). */
	cacheFile?: string;
	/** Invalidation key, typically a build hash. Omitted → per-file mtime+size stamps. */
	version?: string;
};

type DiscoveredSource = Required<Pick<CommandsPathOptions, 'path' | 'manifest'>> & {
	cacheFile: string;
	version?: string;
	/** True when lazy entries were served from a manifest instead of a cold build — the rebuild-on-miss candidates. */
	fromCache: boolean;
};

type LazyCommand = {
	spec: ManifestCommand;
	source: DiscoveredSource;
};

const AUTO_SUGGEST_THRESHOLD = 0.75;
const LIST_SUGGEST_THRESHOLD = 0.55;
const NEAR_TIE_GAP = 0.05;

export type CommandRegistryOptions = {
	logger?: Logger;
	ux?: UX;
	stringSimilarity?: StringSimilarity;
};

function classOf(entry: typeof Command | Command): typeof Command {
	return isBobCommandClass(entry) ? entry : (entry.constructor as typeof Command);
}

/**
 * A registered entry: either the class (constructed per run) or a ready-made instance.
 *
 * Instances exist for built-ins whose constructor needs collaborators the registry can't supply —
 * `help` and `completion` both need the registry itself.
 */
export type RegisteredCommand = typeof Command | Command;

export class CommandRegistry {
	private readonly commands: Record<string, RegisteredCommand> = {};
	/**
	 * Framework-supplied commands, kept in a lower-priority layer so a host CLI shipping its own
	 * `help` or `completion` shadows them silently instead of colliding on startup.
	 */
	private readonly builtIns: Record<string, RegisteredCommand> = {};
	private readonly aliases: Record<string, string> = {};
	/**
	 * Commands known from a manifest but not yet imported: canonical name → spec + owning source.
	 * A third layer beside `commands`/`builtIns` — hydration promotes entries into `commands`.
	 */
	private readonly lazy: Record<string, LazyCommand> = {};
	private readonly lazyAliases: Record<string, string> = {};
	private pendingPaths: CommandsPathOptions[] = [];
	private sources: DiscoveredSource[] = [];
	private discovering: Promise<void> | null = null;
	private readonly hydrating = new Map<string, Promise<typeof Command | null>>();
	/** Which file each hydrated command came from — lets a rebuild skip it without masking duplicates. */
	private readonly hydratedFrom = new Map<string, string>();
	private rebuiltOnce = false;
	protected readonly ux: UX;
	protected readonly logger: Logger;
	private readonly stringSimilarity: StringSimilarity;

	constructor(opts?: CommandRegistryOptions) {
		this.logger = opts?.logger ?? new Logger();
		this.ux = opts?.ux ?? new UX();
		this.stringSimilarity = opts?.stringSimilarity ?? new StringSimilarity();
	}

	getAvailableCommands(): string[] {
		return [
			...new Set([
				...Object.keys(this.commands),
				...Object.keys(this.aliases),
				...Object.keys(this.lazy),
				...Object.keys(this.lazyAliases),
				...Object.keys(this.builtIns),
			]),
		];
	}

	/** Always classes, so callers can read static metadata regardless of how a command was registered. */
	getCommands(): Array<typeof Command> {
		const shadowed = (name: string) => name in this.commands;
		const entries = [
			...Object.values(this.commands),
			...Object.entries(this.builtIns)
				.filter(([name]) => !shadowed(name))
				.map(([, entry]) => entry),
		];

		return entries.map(entry => classOf(entry));
	}

	/**
	 * Resolves a name or alias to its class, or `null` when nothing matches. Synchronous, so a
	 * lazily discovered command that was never hydrated resolves to `null` — use
	 * {@link loadCommand} when the class itself is needed.
	 */
	findCommand(name: string): typeof Command | null {
		const entry = this.resolve(name);

		return entry ? classOf(entry) : null;
	}

	/** Resolves a name or alias to its class, importing its module first if it is lazy. */
	async loadCommand(name: string): Promise<typeof Command | null> {
		const entry = this.resolve(name);
		if (entry) return classOf(entry);

		return await this.hydrateByName(name);
	}

	private resolve(name: string): RegisteredCommand | undefined {
		const eager = this.commands[name] ?? this.commands[this.aliases[name]];
		if (eager) return eager;
		// A lazy directory command shadows a built-in exactly like an eager one would; resolving it
		// is the caller's job (hydration is async, this is not).
		if (this.lazyName(name)) return undefined;

		return this.builtIns[name];
	}

	private lazyName(name: string): string | null {
		return name in this.lazy ? name : (this.lazyAliases[name] ?? null);
	}

	/**
	 * Metadata for every known command — hydrated or not — without importing anything. The
	 * spec-level view of {@link getCommands}, and what `help` and completion render from.
	 */
	getCommandSpecs(): CommandSpec[] {
		const shadowed = (name: string) => name in this.commands;
		const lazySpecs = Object.values(this.lazy)
			.filter(entry => !shadowed(entry.spec.name))
			.map(entry => entry.spec);
		const builtInSpecs = Object.entries(this.builtIns)
			.filter(([name]) => !shadowed(name) && !(name in this.lazy))
			.map(([, entry]) => toCommandSpec(classOf(entry)));

		return [...Object.values(this.commands).map(entry => toCommandSpec(classOf(entry))), ...lazySpecs, ...builtInSpecs];
	}

	/**
	 * Registers a framework built-in as a fallback. Takes an instance because these commands need
	 * collaborators (the registry itself) that `registerCommand` has no way to supply.
	 *
	 * Built-in aliases are not supported — no built-in declares any, and keeping them out of the
	 * alias table is what makes host shadowing unambiguous.
	 */
	registerBuiltInCommand(command: Command<any>) {
		const commandName = (command.constructor as typeof Command).command;
		if (!commandName) {
			throw new Error(`Cannot register a built-in command with no name. ${command.constructor.name} `);
		}

		this.builtIns[commandName] = command;
	}

	private importFile: FileImporter = async (filePath: string): Promise<unknown> => {
		return (await import(filePath)).default;
	};

	private commandResolver: CommandResolver = async (path: string) => {
		let defaultImport = await this.importFile(path);
		if (!defaultImport) {
			return null;
		}

		if (defaultImport && typeof defaultImport === 'object' && 'default' in defaultImport) {
			defaultImport = (defaultImport as { default: any }).default;
		}

		if (typeof defaultImport === 'function' && isBobCommandClass(defaultImport)) {
			return defaultImport as typeof Command;
		}

		return null;
	};

	withCommandResolver(resolver: CommandResolver) {
		this.commandResolver = resolver;
		return this;
	}

	withFileImporter(importer: FileImporter) {
		this.importFile = importer;
		return this;
	}

	registerCommand(command: typeof Command<any> | Command<any>, force: boolean = false) {
		const CommandClass = isBobCommandClass(command) ? command : (command.constructor as typeof Command);

		if (!isBobCommandClass(CommandClass)) {
			throw new Error('Invalid command, it must extend the Command class.');
		}

		const commandName = CommandClass.command;
		if (!commandName) {
			throw new Error(`Cannot register a command with no name. ${CommandClass.name} `);
		}

		if (!force && this.commands[commandName]) {
			throw new Error(`Command ${commandName} already registered.`);
		}

		if (!force && this.aliases[commandName]) {
			throw new Error(`Command name ${commandName} conflicts with an existing alias.`);
		}

		this.commands[commandName] = command;

		for (const alias of CommandClass.aliases) {
			if (!force && this.commands[alias]) {
				throw new Error(`Alias ${alias} conflicts with an existing command name.`);
			}
			if (!force && this.aliases[alias]) {
				throw new Error(`Alias ${alias} already registered.`);
			}
			this.aliases[alias] = commandName;
		}
	}

	/**
	 * Queues a directory to be walked by {@link ensureDiscovered} instead of importing it now.
	 *
	 * Discovering a command means importing its module — a command's name lives in its class, not in
	 * its filename — so eager registration costs one import per command file before the first
	 * dispatch. Deferring lets `__complete` answer a keypress from a spec snapshot without paying
	 * for any of them. With `manifest: true`, discovery itself is served from a disk snapshot and
	 * even dispatch imports only the one matching file.
	 */
	deferCommandsPath(commandsPath: string | CommandsPathOptions) {
		const source = typeof commandsPath === 'string' ? { path: commandsPath } : commandsPath;
		this.pendingPaths.push(source);
		// A source queued after an earlier drain finished still has to be walked.
		this.discovering = null;

		return this;
	}

	/**
	 * Drains every queued path source so all command *names and specs* are known. Manifest-backed
	 * sources register lazy entries (no imports); the rest load eagerly. Memoized, and safe to call
	 * from anywhere.
	 */
	async ensureDiscovered(): Promise<void> {
		this.discovering ??= (async () => {
			const sources = this.pendingPaths;
			this.pendingPaths = [];

			for (const source of sources) {
				await this.discoverSource(source);
			}
		})();

		return await this.discovering;
	}

	/**
	 * {@link ensureDiscovered}, then hydrates every remaining lazy entry. After this the registry is
	 * fully classed: {@link getCommands} and {@link findCommand} see everything.
	 */
	async ensureLoaded(): Promise<void> {
		await this.ensureDiscovered();
		await Promise.all(Object.keys(this.lazy).map(name => this.hydrateLazy(name)));
	}

	private async discoverSource(options: CommandsPathOptions): Promise<void> {
		const cacheFile = options.manifest ? (options.cacheFile ?? defaultManifestPath(options.path)) : null;
		// No manifest, or no usable cache location (e.g. a permission-gated runtime): eager loading.
		if (!cacheFile) {
			await this.loadCommandsPath(options.path);
			return;
		}

		const source: DiscoveredSource = {
			path: options.path,
			manifest: true,
			cacheFile,
			...(options.version ? { version: options.version } : {}),
			fromCache: false,
		};
		this.sources.push(source);

		const manifest = readManifest(source.cacheFile);
		const valid =
			manifest !== null &&
			(source.version !== undefined ? manifest.version === source.version : await stampsMatch(manifest.files, await this.listFiles(source.path)));

		if (valid) {
			this.registerLazyEntries(manifest.commands, source);
			source.fromCache = true;
		} else {
			await this.coldBuild(source);
		}
	}

	/**
	 * Imports every file of a manifest source (in parallel), registers the commands eagerly, and
	 * snapshots the result. During a rebuild, names that were already hydrated are simply refreshed
	 * in the manifest rather than re-registered.
	 */
	private async coldBuild(source: DiscoveredSource, opts?: { rebuild: boolean }): Promise<void> {
		const files = await this.listFiles(source.path);
		// Stamp before importing: an edit racing the build then mismatches on the next run
		// instead of masquerading as fresh forever.
		const stamps = await stampFiles(files);
		const resolved = await this.importAll(files);

		const commands: ManifestCommand[] = [];
		for (const [index, command] of resolved.entries()) {
			if (!isBobCommandClass(command)) continue;

			// A rebuild may skip exactly the file a command was hydrated from — any other file
			// claiming the same name is a genuine duplicate and must throw like an eager load.
			const hydratedHere = opts?.rebuild === true && this.hydratedFrom.get(command.command) === files[index];
			try {
				if (!hydratedHere) {
					this.registerCommand(command);
				}
			} catch (e) {
				throw new Error(`Command ${files[index]} failed to load. ${e}`, { cause: e });
			}
			commands.push(toManifestCommand(command, files[index]));
		}

		if (stamps) {
			writeManifest(source.cacheFile, {
				formatVersion: 1,
				...(source.version ? { version: source.version } : {}),
				files: stamps,
				commands,
			});
		}
	}

	/** Parallel imports, but failures reported in walk order so error behavior stays deterministic. */
	private async importAll(files: string[]): Promise<Array<typeof Command | null>> {
		const results = await Promise.allSettled(files.map(file => this.commandResolver(file)));

		return results.map((result, index) => {
			if (result.status === 'rejected') {
				throw new Error(`Command ${files[index]} failed to load. ${result.reason}`, { cause: result.reason });
			}
			return result.value;
		});
	}

	/** Same collision rules as {@link registerCommand}, against the eager and lazy tables both. */
	private registerLazyEntries(commands: ManifestCommand[], source: DiscoveredSource): void {
		for (const spec of commands) {
			if (this.commands[spec.name] || this.lazy[spec.name]) {
				throw new Error(`Command ${spec.name} already registered.`);
			}
			if (this.aliases[spec.name] || this.lazyAliases[spec.name]) {
				throw new Error(`Command name ${spec.name} conflicts with an existing alias.`);
			}

			for (const alias of spec.aliases) {
				if (this.commands[alias] || this.lazy[alias]) {
					throw new Error(`Alias ${alias} conflicts with an existing command name.`);
				}
				if (this.aliases[alias] || this.lazyAliases[alias]) {
					throw new Error(`Alias ${alias} already registered.`);
				}
				this.lazyAliases[alias] = spec.name;
			}

			this.lazy[spec.name] = { spec, source };
		}
	}

	private async hydrateByName(name: string): Promise<typeof Command | null> {
		const canonical = this.lazyName(name);

		return canonical ? await this.hydrateLazy(canonical) : null;
	}

	/**
	 * Imports one lazy command's file and promotes it into the eager table. Concurrent callers
	 * share one in-flight import. A failed or mismatching import (the manifest went stale between
	 * validation and dispatch) drops the entry and returns `null` — the dispatch path then rebuilds.
	 */
	private async hydrateLazy(name: string): Promise<typeof Command | null> {
		const entry = this.lazy[name];
		if (!entry) return null;

		let inFlight = this.hydrating.get(name);
		if (!inFlight) {
			inFlight = this.importLazy(name, entry);
			this.hydrating.set(name, inFlight);
		}

		return await inFlight;
	}

	private async importLazy(name: string, entry: LazyCommand): Promise<typeof Command | null> {
		let command: typeof Command | null;
		try {
			command = await this.commandResolver(entry.spec.file);
		} catch (e) {
			// A file that fails to import is a real error, same as eager loading always reported it —
			// only silently *mismatching* files (stale manifest) degrade to null below.
			this.hydrating.delete(name);
			throw new Error(`Command ${entry.spec.file} failed to load. ${e}`, { cause: e });
		}

		if (!isBobCommandClass(command) || command.command !== entry.spec.name) {
			this.dropLazy(name);
			this.hydrating.delete(name);
			return null;
		}

		this.dropLazy(name);
		try {
			this.registerCommand(command);
		} catch (e) {
			throw new Error(`Command ${entry.spec.file} failed to load. ${e}`, { cause: e });
		}
		this.hydratedFrom.set(name, entry.spec.file);

		return command;
	}

	private dropLazy(name: string): void {
		const entry = this.lazy[name];
		if (!entry) return;

		delete this.lazy[name];
		for (const alias of entry.spec.aliases) {
			if (this.lazyAliases[alias] === name) delete this.lazyAliases[alias];
		}
	}

	/**
	 * A dispatch miss on a cache-served registry may just mean the manifest predates the command —
	 * rebuild each cache-served source once and let the caller retry. Returns whether anything
	 * was rebuilt.
	 */
	private async rebuildStaleSources(): Promise<boolean> {
		if (this.rebuiltOnce) return false;

		const candidates = this.sources.filter(source => source.fromCache);
		if (candidates.length === 0) return false;
		this.rebuiltOnce = true;

		for (const source of candidates) {
			for (const [name, entry] of Object.entries(this.lazy)) {
				if (entry.source === source) {
					this.dropLazy(name);
					this.hydrating.delete(name);
				}
			}
			await this.coldBuild(source, { rebuild: true });
			source.fromCache = false;
		}

		return true;
	}

	/** Eager, manifest-free loading — the `manifest: false` path and the guts of a cold build. */
	async loadCommandsPath(commandsPath: string) {
		const files = await this.listFiles(commandsPath);
		const resolved = await this.importAll(files);

		for (const [index, command] of resolved.entries()) {
			try {
				if (isBobCommandClass(command)) {
					this.registerCommand(command);
				}
			} catch (e) {
				throw new Error(`Command ${files[index]} failed to load. ${e}`, {
					cause: e,
				});
			}
		}
	}

	private async listFiles(basePath: string): Promise<string[]> {
		const files: string[] = [];
		for await (const file of this.listCommandsFiles(basePath)) {
			files.push(file);
		}

		return files;
	}

	async runCommand(ctx: ContextDefinition, command: string | typeof Command | Command, ...args: string[]): Promise<number> {
		let commandInstance: Command;

		if (typeof command === 'string') {
			let entry: RegisteredCommand | undefined = this.resolve(command);
			if (!entry) {
				await this.ensureDiscovered();
				entry = this.resolve(command) ?? (await this.hydrateByName(command)) ?? undefined;
			}
			// A miss on a cache-served registry can mean a stale manifest — rebuild once and retry.
			if (!entry && (await this.rebuildStaleSources())) {
				entry = this.resolve(command) ?? (await this.hydrateByName(command)) ?? undefined;
			}
			if (!entry) {
				const suggestedCommand = await this.suggestCommand(command);
				if (suggestedCommand) {
					return await this.runCommand(ctx, suggestedCommand, ...args);
				}
				throw new CommandNotFoundError(command);
			}
			// A registered instance is reused as-is; only classes get constructed per run.
			commandInstance = isBobCommandClass(entry) ? new (entry as unknown as new () => Command)() : entry;
		} else if (isBobCommandClass(command)) {
			commandInstance = new (command as unknown as new () => Command)();
		} else {
			commandInstance = command;
		}

		return (
			(await commandInstance.run({
				ctx,
				logger: this.logger,
				args,
			})) ?? 0
		);
	}

	/**
	 * Looks for a similarly-named command and offers it to the user via prompts.
	 * Returns the resolved command name, or `null` for both "no match" and
	 * "user cancelled / declined the suggestion" — the caller throws
	 * {@link CommandNotFoundError} on `null`. Cancellation is logged at debug
	 * level so it's still distinguishable from "no match" in verbose output.
	 */
	private async suggestCommand(command: string): Promise<string | null> {
		// Nobody to ask — see `isInteractive`. The unknown command stays unknown, which the caller
		// turns into a `CommandNotFoundError` and a non-zero exit.
		if (!isInteractive()) return null;

		const availableCommands = this.getAvailableCommands();
		if (availableCommands.length === 0) return null;

		const { bestMatch, bestMatchIndex, ratings } = this.stringSimilarity.findBestMatch(command, availableCommands);
		const sorted = [...ratings].sort((a, b) => b.rating - a.rating);
		const runnerUp = sorted[1]?.rating ?? 0;
		const similarCommands = sorted.filter(r => r.rating >= LIST_SUGGEST_THRESHOLD).map(r => r.target);

		const isClearWinner = bestMatch && bestMatch.rating >= AUTO_SUGGEST_THRESHOLD && bestMatch.rating - runnerUp > NEAR_TIE_GAP;

		if (isClearWinner) {
			const commandToAsk = availableCommands[bestMatchIndex];
			const accepted = await this.askRunSimilarCommand(command, commandToAsk);
			if (accepted === true) return commandToAsk;
			if (accepted === null) this.logger.debug(`suggestion prompt cancelled for "${command}"`);
			return null;
		}

		if (similarCommands.length === 1) {
			const commandToAsk = similarCommands[0];
			const accepted = await this.askRunSimilarCommand(command, commandToAsk);
			if (accepted === true) return commandToAsk;
			if (accepted === null) this.logger.debug(`suggestion prompt cancelled for "${command}"`);
			return null;
		}

		if (similarCommands.length > 1) {
			const commandToRun = await this.ux.askForSelect(
				`${red('unknown command')} ${bold(yellow(`'${command}'`))} ${dim('—')} did you mean one of these?`,
				similarCommands,
			);
			if (commandToRun) return commandToRun;
			if (commandToRun === null) this.logger.debug(`suggestion selection cancelled for "${command}"`);
			return null;
		}

		return null;
	}

	private async askRunSimilarCommand(command: string, commandToAsk: string): Promise<boolean | null> {
		return this.ux.askForConfirmation(
			`${red('unknown command')} ${bold(yellow(`'${command}'`))} ${dim('—')} did you mean ${bold(green(`'${commandToAsk}'`))}?`,
		);
	}

	/**
	 * Recursively yields every importable command file under `basePath`. Errors
	 * from `readdir` are wrapped with the offending path so partial loads
	 * surface a clear cause instead of a bare "ENOENT" / "EACCES".
	 */
	private async *listCommandsFiles(basePath: string): AsyncIterableIterator<string> {
		let dirEntry: fs.Dirent[];
		try {
			dirEntry = await fs.promises.readdir(basePath, { withFileTypes: true });
		} catch (e) {
			throw new Error(`Failed to read commands directory "${basePath}": ${(e as Error).message}`, { cause: e });
		}
		for (const dirent of dirEntry) {
			const direntPath = path.resolve(basePath, dirent.name);
			if (dirent.isDirectory()) {
				yield* this.listCommandsFiles(path.resolve(basePath, dirent.name));
			} else {
				if (!direntPath.endsWith(`.ts`) && !direntPath.endsWith(`.js`) && !direntPath.endsWith(`.mjs`) && !direntPath.endsWith(`.cjs`)) {
					continue;
				}
				yield direntPath;
			}
		}
	}
}
