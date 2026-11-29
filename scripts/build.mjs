// Builds dist/: ESM for bundlers (fiquery.js, agent.js), and a script that sets
// globalThis.fiquery (fiquery.global.js) for plugins without a bundler, or to
// paste into Figma's console. Types come from tsc (npm run build).
import { build } from 'esbuild'

const common = { bundle: true, platform: 'neutral', target: 'es2017', logLevel: 'info' }
await build({ ...common, entryPoints: ['src/fiquery.ts', 'src/agent.ts'], format: 'esm', outdir: 'dist', splitting: true, chunkNames: 'shared-[hash]' })
await build({ ...common, entryPoints: ['src/global.ts'], format: 'iife', outfile: 'dist/fiquery.global.js' })
