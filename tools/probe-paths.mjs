// Study (D47): what Node's file functions do with a directory whose name has a
// space and non-ASCII characters, on this machine. Each function is tried in a
// process of its own, so that one that brings Node down is seen as such.
//   node probe-paths.mjs <existing directory>
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const base = resolve(process.argv[2]);
const attempts = {
    copyFileSync: ( ) => { copyFileSync(`${base}/src/a.txt`, `${base}/copy-a.txt`); return existsSync(`${base}/copy-a.txt`); },
    cpSyncFile: ( ) => { cpSync(`${base}/src/a.txt`, `${base}/cp-a.txt`); return existsSync(`${base}/cp-a.txt`); },
    cpSyncTree: ( ) => { cpSync(`${base}/src`, `${base}/cp-tree`, { recursive: true }); return existsSync(`${base}/cp-tree/sub/b.txt`); },
    cpSyncTreeFromAscii: ( ) => { cpSync(fileURLToPath(new URL('.', import.meta.url)), `${base}/cp-from-ascii`, { recursive: true }); return readdirSync(`${base}/cp-from-ascii`).length !== 0; },
    spawnWithCwd: ( ) => { const r = spawnSync(process.execPath, [ '-p', '1+1' ], { cwd: `${base}/src`, encoding: 'utf8' }); return r.error ? `error ${r.error.code}` : r.stdout.trim() === '2'; },
};

if ( process.argv[3] !== undefined ) {
    let result;
    try { result = attempts[process.argv[3]](); } catch (e) { result = `threw ${e.code ?? e.message}`; }
    console.log(JSON.stringify(result));
} else {
    mkdirSync(`${base}/src/sub`, { recursive: true });
    writeFileSync(`${base}/src/a.txt`, 'a');
    writeFileSync(`${base}/src/sub/b.txt`, 'b');
    const out = { node: process.version, platform: process.platform, baseSeenByNode: existsSync(base) };
    for ( const name of Object.keys(attempts) ) {
        const r = spawnSync(process.execPath, [ fileURLToPath(import.meta.url), base, name ], { encoding: 'utf8' });
        out[name] = r.status === 0 ? JSON.parse(r.stdout.trim() || 'null') : `process ended with ${r.status ?? r.signal ?? r.error?.code} (0x${((r.status ?? 0) >>> 0).toString(16)})`;
    }
    out.namesInBase = readdirSync(base);
    console.log(`SUMMARY kit.paths: ${JSON.stringify(out)}`);
}
