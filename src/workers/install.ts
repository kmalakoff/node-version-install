import Module from 'module';
import path from 'path';
import Queue from 'queue-cb';
import { homedir } from '../compat.ts';
import type { InstallCallback, InstallOptions, InstallResult } from '../types.ts';

const DEFAULT_STORAGE_PATH = path.join(homedir(), '.nvu');
// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const _require = typeof require !== 'undefined' && require !== global.require ? require : Module.createRequire(import.meta.url);

type ResolveVersionsFn = (expr: string, opts: InstallOptions, cb: (err?: Error | null, versions?: string[]) => void) => void;
type InstallReleaseFn = ((version: string, opts: object, cb: (error?: Error | null) => void) => void) & { createResult: (opts: object, version: string) => InstallResult };

let resolveVersionsFn: ResolveVersionsFn | null = null; // break dependencies
let installReleaseFn: InstallReleaseFn | null = null; // break dependencies
export default function installWorker(versionExpression: string, options: InstallOptions, callback: InstallCallback): void {
  const storagePath = options.storagePath || DEFAULT_STORAGE_PATH;
  options = { storagePath, ...options };

  if (!resolveVersionsFn) resolveVersionsFn = _require('node-resolve-versions') as ResolveVersionsFn;
  resolveVersionsFn?.(versionExpression, options, (err?: Error | null, versions?: string[]): void => {
    if (err) return callback(err);
    if (!versions || !versions.length) {
      callback(new Error(`No versions found from expression: ${versionExpression}`));
      return;
    }

    const results: InstallResult[] = [];
    const queue = new Queue(options.concurrency || 1);
    versions.forEach((version: string) => {
      queue.defer((cb) => {
        const versionOptions = { name: version, ...options };
        if (!installReleaseFn) installReleaseFn = _require('node-install-release') as InstallReleaseFn;
        const result = installReleaseFn?.createResult(versionOptions as InstallOptions, version as string);

        // Always call node-install-release - it will check what's missing (node, npm, or both)
        installReleaseFn?.(version, versionOptions, (error?: Error | null) => {
          results.push({ ...result, error: error ?? undefined });
          cb();
        });
      });
    });
    queue.await((err) => (err ? callback(err) : callback(undefined, results)));
  });
}
