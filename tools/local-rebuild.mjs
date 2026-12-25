#!/usr/bin/env node
// Study (local rebuild, D47): build the Hybrid extension from a "kit" and a
// list snapshot with nothing but this Node executable — no bash, git, jq or
// zip, no network, nothing outside the given directories.
//
//   node rebuild.mjs --kit <dir> --raw <list snapshot dir> --out <dir> [--version x.y.z] [--check]
//
// --check: fail unless the result is, file for file, the build the kit was made
// from (only meaningful with the list snapshot that build used).
//
// The kit (tools/make-kit.mjs) holds what upstream's build script stages for
// its ruleset builder, the uBO Lite files that do not depend on the lists, the
// uBlock Origin engine, and this project's own build steps. The steps below
// are the ones tools/build-hybrid.sh runs after upstream's script has staged
// its files, in the same order.
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };

export async function treeHash(dir) {
    const files = [];
    const walk = rel => {
        for ( const name of readdirSync(`${dir}/${rel}`) ) {
            const p = rel === '' ? name : `${rel}/${name}`;
            if ( statSync(`${dir}/${p}`).isDirectory() ) { walk(p); } else { files.push(p); }
        }
    };
    walk('');
    files.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
    const all = createHash('sha256');
    const lines = [];
    for ( const f of files ) {
        const h = createHash('sha256');
        await new Promise((ok, no) => createReadStream(`${dir}/${f}`).on('data', d => h.update(d)).on('end', ok).on('error', no));
        lines.push(`${h.digest('hex')}  ${f}`);
        all.update(`${lines.at(-1)}\n`);
    }
    return { sha256: all.digest('hex'), files: files.length, lines };
}

async function main() {
    const kit = resolve(arg('kit'));
    const raw = resolve(arg('raw'));
    const out = resolve(arg('out'));
    const meta = JSON.parse(readFileSync(`${kit}/kit.json`, 'utf8'));
    const version = arg('version') ?? meta.version;
    const work = `${out}.work`;
    const tools = `${kit}/project/tools`;
    // Copying, for this process and the steps below (tools/cp-shim.mjs).
    const cpShim = pathToFileURL(`${tools}/cp-shim.mjs`).href;
    await import(cpShim);
    const built = `${work}/build/uBOLite.chromium`;
    const stage = `${work}/stage`;
    const t0 = Date.now();
    const marks = [];
    const mark = name => marks.push({ step: name, ms: Date.now() - t0 });

    rmSync(work, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
    mkdirSync(`${work}/build/mv3-data`, { recursive: true });
    cpSync(`${kit}/ext-static`, built, { recursive: true });
    // The builder works in its own directory: a copy, so that the kit stays as it was.
    cpSync(`${kit}/build`, `${work}/builder`, { recursive: true });
    writeFileSync(`${work}/build/mv3-data/secret.txt`, meta.secret);

    const env = { ...process.env, UBH_FETCH_MODE: 'replay', UBH_RAW_DIR: raw, UBH_UPSTREAM: `${kit}/upstream/uBlock`, NODE_OPTIONS: '' };
    delete env.UBH_KIT_DIR;
    const node = (args, cwd) => {
        const r = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
        if ( r.status !== 0 ) {
            throw new Error(`step failed (${r.status ?? r.signal ?? r.error}; cwd ${existsSync(cwd) ? 'exists' : 'DOES NOT EXIST'}): node ${args.join(' ')}\n${(r.stderr ?? '').slice(-3000)}\n${(r.stdout ?? '').slice(-1500)}`);
        }
        return r.stdout;
    };

    // 1. Upstream's ruleset builder, unmodified, on the list snapshot.
    node([ '--no-warnings', `--import=${cpShim}`, `--import=${pathToFileURL(`${tools}/fetch-shim.mjs`).href}`, 'make-rulesets.js', `output=${built}`, 'platform=chromium' ], `${work}/builder`);
    mark('upstream ruleset builder');
    // 2. What upstream's script does to the package afterwards (release build).
    const manifestPath = `${built}/manifest.json`;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.version = version;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    rmSync(`${built}/rulesets/debug`, { recursive: true, force: true });
    // 3. This project's steps.
    cpSync(built, stage, { recursive: true });
    node([ `--import=${cpShim}`, `${tools}/build-shadow-data.mjs`, '--engine', `${kit}/engine`, '--built', built, '--rulesets', `${work}/builder/rulesets.json`,
        '--psl', `${kit}/psl/effective_tld_names.dat`, '--out', stage ], kit);
    mark('engine data');
    node([ `--import=${cpShim}`, `${tools}/build-entity-rules.mjs`, '--engine', `${kit}/engine`, '--snapshot', `${work}/build/mv3-data`,
        '--rulesets', `${work}/builder/rulesets.json`, '--out', stage ], kit);
    mark('entity rules');
    node([ `--import=${cpShim}`, `${tools}/fix-strictblock.mjs`, '--built', stage, '--snapshot', `${work}/build/mv3-data` ], kit);
    mark('strict-block fix');
    node([ `--import=${cpShim}`, `${tools}/transform-hybrid.mjs`, '--in', stage, '--out', out, '--info', JSON.stringify(meta.info) ], kit);
    mark('transform');
    rmSync(work, { recursive: true, force: true });

    const { lines, ...tree } = await treeHash(out);
    // Which files are not as in the build the kit was made from.
    let differing = null;
    if ( existsSync(`${kit}/tree.txt`) ) {
        const theirs = new Set(readFileSync(`${kit}/tree.txt`, 'utf8').split('\n').filter(l => l !== ''));
        const mine = new Set(lines);
        differing = [ ...new Set([ ...lines.filter(l => theirs.has(l) === false), ...[ ...theirs ].filter(l => mine.has(l) === false) ].map(l => l.slice(66))) ].sort();
    }
    const result = {
        node: process.version, platform: process.platform, version,
        tree, expected: meta.tree ?? null,
        identical: meta.tree !== undefined && version === meta.version ? tree.sha256 === meta.tree.sha256 : null,
        differing: differing === null ? null : { count: differing.length, first: differing.slice(0, 12) },
        totalMs: Date.now() - t0, steps: marks,
    };
    console.log(`SUMMARY kit.rebuild: ${JSON.stringify(result)}`);
    if ( process.argv.includes('--check') && result.identical !== true ) { process.exitCode = 1; }
}

if ( process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href ) {
    main().catch(e => { console.error(String(e?.stack ?? e)); process.exit(1); });
}
