// Study (local rebuild, D47): assemble the "kit" from which
// tools/local-rebuild.mjs rebuilds the extension with Node alone.
// Run by tools/build-hybrid.sh when UBH_KIT_DIR is set, after the extension
// is built and while the upstream tree is still in the state the build used.
//   node tools/make-kit.mjs --kit <dir> --built <dist dir> --info <json> --version <v>
// <dir>/build and <dir>/ext-static are already there (tools/kit-capture.mjs).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { treeHash } from './local-rebuild.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const kit = resolve(arg('kit'));
const ubo = `${root}/.work/upstream/uBlock`;
for ( const need of [ 'build/make-rulesets.js', 'ext-static/manifest.json' ] ) {
    if ( existsSync(`${kit}/${need}`) === false ) { throw new Error(`make-kit: ${need} was not captured`); }
}
const copy = (from, to) => { mkdirSync(dirname(`${kit}/${to}`), { recursive: true }); cpSync(from, `${kit}/${to}`, { recursive: true }); };
for ( const d of [ 'project', 'engine', 'upstream', 'psl' ] ) { rmSync(`${kit}/${d}`, { recursive: true, force: true }); }
copy(`${root}/.work/engine`, 'engine');
copy(`${root}/tools/probe-paths.mjs`, 'probe-paths.mjs');
for ( const f of [ 'cp-shim.mjs', 'fetch-shim.mjs', 'build-shadow-data.mjs', 'build-entity-rules.mjs', 'fix-strictblock.mjs', 'transform-hybrid.mjs' ] ) { copy(`${root}/tools/${f}`, `project/tools/${f}`); }
copy(`${root}/tools/local-rebuild.mjs`, 'rebuild.mjs');
for ( const d of [ 'engine', 'extension/hybrid', 'hybrid', 'licenses' ] ) { copy(`${root}/${d}`, `project/${d}`); }
writeFileSync(`${kit}/project/package.json`, '{"type":"module"}\n');
// What the transform takes from uBlock Origin itself (its pages and what they load).
for ( const d of [ 'src', 'platform/chromium', 'platform/common' ] ) { copy(`${ubo}/${d}`, `upstream/uBlock/${d}`); }
copy(`${root}/.work/upstream/uAssets/thirdparties/publicsuffix.org/list/effective_tld_names.dat`, 'psl/effective_tld_names.dat');

const { lines, ...tree } = await treeHash(resolve(arg('built')));
writeFileSync(`${kit}/tree.txt`, lines.join('\n') + '\n');
const secret = readFileSync(`${ubo}/dist/build/mv3-data/secret.txt`, 'utf8');
const lists = JSON.parse(readFileSync(`${root}/lists.lock.json`, 'utf8'));
writeFileSync(`${kit}/kit.json`, JSON.stringify({
    schema: 1,
    version: arg('version'),
    info: JSON.parse(arg('info')),
    secret,
    lists: { tag: lists.tag, sha256: lists.sha256 },
    tree,
}, null, 1) + '\n');
console.log(`kit assembled at ${kit}`);
