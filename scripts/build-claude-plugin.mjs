// Builds the Claude Code plugin in claude-plugin/: the MCP server as one file
// with its dependencies (server/figuery-mcp.mjs), the Figma plugin's code.js,
// and the skill's cheat sheet from figuery/agent's REFERENCE. The built files
// are committed, so installing the plugin needs no build or npm install.
//
//   npm run build:claude-plugin
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const plugin = join(root, 'claude-plugin')

await build({
  entryPoints: [join(plugin, 'server/server.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node18',
  outfile: join(plugin, 'server/figuery-mcp.mjs'), minify: true, legalComments: 'eof', logLevel: 'info',
  // Bundled CommonJS (ws) needs require in an ES module.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  // ws's optional native speed-ups; it works without them.
  external: ['bufferutil', 'utf-8-validate'],
})
await build({ entryPoints: [join(plugin, 'figma-plugin/code.ts')], bundle: true, format: 'iife', target: 'es2017', outfile: join(plugin, 'figma-plugin/code.js'), logLevel: 'info' })

// The cheat sheet and the rulebook, as the skill's references.
const out = join(root, 'node_modules/.cache/figuery-agent.mjs')
await build({ entryPoints: [join(root, 'src/agent.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'error' })
const { REFERENCE, GUIDE } = await import(pathToFileURL(out).href + `?${Date.now()}`)
writeFileSync(join(plugin, 'skills/figuery/references/rulebook.md'), `${GUIDE.replace(/\n/, `\n\nGenerated from \`GUIDE\` in figuery/agent (npm run build:claude-plugin). Don't edit by hand. Here "run" is figuery_run, "read" figuery_read, "shot" figuery_shot.\n`)}
`)
writeFileSync(join(plugin, 'skills/figuery/references/cheatsheet.md'), `# figuery cheat sheet

Generated from \`REFERENCE\` in figuery/agent (npm run build:claude-plugin). Don't edit by hand.

In the figuery_run tool, \`$\` and \`screen\` are given: \`screen\` is the \`within\` layer as a collection.

${REFERENCE}
`)
