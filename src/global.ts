// The script-tag build (dist/fiquery.global.js): sets globalThis.fiquery, and
// fiquery.agent for the runner, for plugins without a bundler.
import { fiquery } from './fiquery'
import * as agent from './agent'

;(globalThis as any).fiquery = Object.assign(fiquery, { agent })
