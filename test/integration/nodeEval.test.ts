import assert from 'assert';
import { execFile } from 'child_process';
import fs from 'fs';
import { sync } from 'node-version-install';
import os from 'os';
import path from 'path';
import url from 'url';

// `node -e` defines require and __filename as globals, which a dual build must not mistake for its own CJS module scope
const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
// import() of a file or package needs 12.17 or 13.2; below that the build cannot be loaded as ES modules at all
const canImportESM = nodeMajor > 13 || (nodeMajor === 13 && nodeMinor >= 2) || (nodeMajor === 12 && nodeMinor >= 17);
const expected = (() => {
  try {
    sync('>99999');
  } catch (err) {
    return (err as Error).message;
  }
  return 'no error';
})();

function evalScript(script: string, cwd: string, callback: (err?: Error) => void, cleanup?: () => void) {
  execFile(process.execPath, ['-e', script], { cwd, encoding: 'utf8' }, (err, stdout, stderr) => {
    try {
      if (err) return callback(new Error(`${err.message}\n${stderr}`));
      assert.equal(String(stdout).trim(), expected);
      callback();
    } finally {
      if (cleanup) cleanup();
    }
  });
}

const body = "try { m.sync('>99999'); out('no error'); } catch (err) { out(err.message); }";

describe('node -e', () => {
  it('cjs build by name', (done) => {
    evalScript(`var m = require('node-version-install'); var out = console.log; ${body}`, root, done);
  });

  if (!canImportESM) return;

  it('esm build by name', (done) => {
    evalScript(`import('node-version-install').then(function (m) { var out = console.log; ${body} })`, root, done);
  });

  it('esm build from a directory with no node_modules above it', (done) => {
    // the eval's global require resolves from the cwd, so the cwd must be outside this repository
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'node-version-install-'));
    const specifier = url.pathToFileURL(path.join(root, 'dist', 'esm', 'index.js')).href;
    evalScript(`import(${JSON.stringify(specifier)}).then(function (m) { var out = console.log; ${body} })`, cwd, done, () => {
      fs.rmdirSync(cwd);
    });
  });
});
