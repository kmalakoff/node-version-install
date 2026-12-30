import fs from 'fs';
import path from 'path';
import url from 'url';
import { homedir } from '../compat.ts';

const DEFAULT_STORAGE_PATH = path.join(homedir(), '.nvu');

import Module from 'module';

// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const _require = typeof require !== 'undefined' && require !== global.require ? require : Module.createRequire(import.meta.url);

const SLEEP_MS = 200;
const __dirname = path.dirname(typeof __filename !== 'undefined' && __filename !== global.__filename ? __filename : url.fileURLToPath(import.meta.url));

import type { InstallOptions, InstallResult } from '../types.ts';

// Worker MUST always load from dist/cjs/ for old Node compatibility
const workerPath = path.join(__dirname, '..', '..', 'cjs', 'workers', 'install.js');

type ResolveVersionsSyncFn = { sync: (expr: string, opts: InstallOptions) => string[] };
type CreateResultFn = (opts: object, version: string) => InstallResult;
type FunctionExecFn = (opts: object, workerPath: string, ...args: unknown[]) => unknown;

let functionExec: FunctionExecFn | null = null; // break dependencies
let resolveVersionsFn: ResolveVersionsSyncFn | null = null; // break dependencies
let createResultFn: CreateResultFn | null = null; // break dependencies
export default function installSyncWorker(versionExpression: string, options: InstallOptions): InstallResult[] {
  try {
    if (!resolveVersionsFn) resolveVersionsFn = _require('node-resolve-versions') as ResolveVersionsSyncFn;
    const versions = resolveVersionsFn?.sync(versionExpression, options);
    if (!versions.length) throw new Error(`No versions found from expression: ${versionExpression}`);

    // shortcut to not spawn a worker if it's a simple case
    if (versions.length === 1) {
      const version = versions[0];
      const storagePath = options.storagePath || DEFAULT_STORAGE_PATH;
      options = { storagePath, ...options };

      if (!createResultFn) createResultFn = (_require('node-install-release') as { createResult: CreateResultFn }).createResult;
      const result = createResultFn?.({ name: version, ...options }, version);

      fs.statSync(result.execPath);
      return [result];
    }
  } catch (_) {}

  if (!functionExec) functionExec = _require('function-exec-sync') as FunctionExecFn;
  return functionExec?.({ cwd: process.cwd(), sleep: SLEEP_MS, callbacks: true }, workerPath, versionExpression, options) as InstallResult[];
}
