// The script-tag build (dist/figuery.global.js): sets globalThis.figuery, and
// figuery.agent for the runner, for plugins without a bundler.
import { figuery } from './figuery'
import * as agent from './agent'

;(globalThis as any).figuery = Object.assign(figuery, { agent })
