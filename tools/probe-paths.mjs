// Study (D47): what Node's file functions do with a directory whose name has a
// space and non-ASCII characters, on this machine. Prints one line per function.
//   node probe-paths.mjs <existing directory>
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const base = resolve(process.argv[2]);
const out = {};
const attempt = (name, fn) => { try { out[name] = fn(); } catch (e) { out[name] = `threw ${e.code ?? e.message}`; } };
mkdirSync(`${base}/src/sub`, { recursive: true });
writeFileSync(`${base}/src/a.txt`, 'a');
writeFileSync(`${base}/src/sub/b.txt`, 'b');
attempt('baseSeenByNode', ( ) => existsSync(base));
attempt('copyFileSync', ( ) => { copyFileSync(`${base}/src/a.txt`, `${base}/copy-a.txt`); return existsSync(`${base}/copy-a.txt`); });
attempt('cpSyncFile', ( ) => { cpSync(`${base}/src/a.txt`, `${base}/cp-a.txt`); return existsSync(`${base}/cp-a.txt`); });
attempt('cpSyncTree', ( ) => { cpSync(`${base}/src`, `${base}/cp-tree`, { recursive: true }); return existsSync(`${base}/cp-tree/sub/b.txt`); });
attempt('cpSyncTreeIntoNew', ( ) => { cpSync(`${base}/src`, `${base}/new/deeper/tree`, { recursive: true }); return existsSync(`${base}/new/deeper/tree/sub/b.txt`); });
attempt('spawnWithCwd', ( ) => { const r = spawnSync(process.execPath, [ '-p', 'process.cwd()' ], { cwd: `${base}/src`, encoding: 'utf8' }); return r.error ? `error ${r.error.code}` : r.stdout.trim() === `${base}${base.includes('\\') ? '\\' : '/'}src`; });
attempt('namesInBase', ( ) => readdirSync(base));
attempt('namesNextToBase', ( ) => readdirSync(resolve(base, '..')).filter(n => /^(kit|raw|out)/.test(n) === false && /\.tar\.gz$/.test(n) === false));
console.log(`SUMMARY kit.paths: ${JSON.stringify({ node: process.version, platform: process.platform, ...out })}`);
