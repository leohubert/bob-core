import { resolve } from 'path';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import { configDefaults } from 'vitest/config';

import pkg from './package.json';

export default defineConfig({
	plugins: [
		dts({
			include: ['src/**/*'],
			exclude: ['src/**/*.test.ts'],
			outDir: 'dist',
		}),
	],
	define: {
		__BOB_CORE_VERSION__: JSON.stringify(pkg.version),
	},
	build: {
		lib: {
			entry: resolve(__dirname, 'src/index.ts'),
			formats: ['es'],
		},
		rolldownOptions: {
			external: [/^node:/, 'minimist', '@inquirer/prompts', 'inquirer-file-selector'],
			output: {
				format: 'es',
				dir: 'dist',
				entryFileNames: 'index.js',
			},
		},
	},
	resolve: {
		alias: {
			'@/src': resolve(__dirname, './src'),
		},
	},
	test: {
		exclude: [...configDefaults.exclude, './**/fixtures.test.ts'],
	},
});
