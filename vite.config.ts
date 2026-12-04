import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import { configDefaults } from 'vitest/config';

const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

export default defineConfig({
	define: {
		__BOB_CORE_VERSION__: JSON.stringify(version),
	},
	plugins: [
		dts({
			include: ['src/**/*'],
			exclude: ['src/**/*.test.ts'],
			outDirs: 'dist/cjs',
		}),
		dts({
			include: ['src/**/*'],
			exclude: ['src/**/*.test.ts'],
			outDirs: 'dist/esm',
		}),
		{
			name: 'create-package-json',
			writeBundle() {
				mkdirSync('dist/cjs', { recursive: true });
				writeFileSync('dist/cjs/package.json', JSON.stringify({ type: 'commonjs' }, null, 2));
			},
		},
	],
	build: {
		lib: {
			entry: resolve(__dirname, 'src/index.ts'),
			name: 'BobCore',
		},
		rolldownOptions: {
			external: ['minimist', 'chalk', '@inquirer/prompts', 'inquirer-file-selector', 'node:fs', 'node:path', 'node:async_hooks'],
			output: [
				{
					format: 'es',
					dir: 'dist/esm',
					entryFileNames: 'index.js',
				},
				{
					format: 'cjs',
					dir: 'dist/cjs',
					entryFileNames: 'index.js',
				},
			],
		},
	},
	resolve: {
		alias: {
			'@/src': resolve(__dirname, './src'),
		},
	},
	test: {
		exclude: [...configDefaults.exclude, './**/fixtures.test.ts'],
		setupFiles: ['./vitest.setup.ts'],
	},
});
