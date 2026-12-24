// Assemble the Windows package from parts that were built elsewhere:
//   --ext <dir>        the Hybrid extension (release profile), unpacked
//   --ext-zip <file>   the same extension as the ZIP that updates download
//   --companion <exe>  UboHybridCompanion.exe built by native/companion/build.ps1
//   --out <dir>        output directory (receives UboHybrid/ and update.json)
// Writes VERSION.json and SHA256SUMS into the package. Does not create the
// ZIP itself (done by the caller with the archiver at hand).
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ext = resolve(arg('ext'));
const extZip = resolve(arg('ext-zip'));
const companion = resolve(arg('companion'));
const out = resolve(arg('out'));
const brand = JSON.parse(readFileSync(join(root, 'hybrid/branding.json'), 'utf8'));
const lists = JSON.parse(readFileSync(join(root, 'lists.lock.json'), 'utf8'));
const upstream = JSON.parse(readFileSync(join(root, 'upstream.lock.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
if ( manifest.version !== brand.version ) { throw new Error(`extension is ${manifest.version}, branding says ${brand.version}`); }
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const repo = new URL(brand.homepage).pathname.replace(/^\/|\/$/g, '');
const listsDate = /lists-(\d{4})(\d{2})(\d{2})/.exec(lists.tag)?.slice(1).join('-') ?? null;

const pkg = join(out, 'UboHybrid');
rmSync(pkg, { recursive: true, force: true });
mkdirSync(join(pkg, 'companion', 'src'), { recursive: true });
cpSync(ext, join(pkg, 'extension'), { recursive: true });
cpSync(join(root, 'product'), pkg, { recursive: true });
cpSync(companion, join(pkg, 'companion', 'UboHybridCompanion.exe'));
cpSync(join(root, 'native/companion/Companion.cs'), join(pkg, 'companion', 'src', 'Companion.cs'));
cpSync(join(root, 'native/companion/build.ps1'), join(pkg, 'companion', 'src', 'build.ps1'));
cpSync(join(root, 'LICENSE'), join(pkg, 'LICENSE.txt'));
// README.txt: UTF-8 with BOM and CRLF, so that Notepad shows it correctly.
const limits = readFileSync(join(root, 'hybrid/known-limits.zh-TW.txt'), 'utf8').trim();
const readme = readFileSync(join(root, 'hybrid/README.package.zh-TW.txt'), 'utf8').replace('@KNOWN_LIMITS@', limits);
if ( readme.includes('@') && /@[A-Z_]+@/.test(readme) ) { throw new Error('README template has an unfilled placeholder'); }
writeFileSync(join(pkg, 'README.txt'), '\ufeff' + readme.replace(/\r?\n/g, '\r\n'));
cpSync(join(ext, 'LIST-LICENSES.md'), join(pkg, 'LIST-LICENSES.md'));

const version = {
    name: brand.name, version: brand.version, extensionId: brand.extensionId,
    nativeHost: 'io.github.j7johnny.ubo_hybrid', repository: brand.homepage,
    listsSnapshot: lists.tag, listsDate,
    upstream: Object.fromEntries(Object.entries(upstream.repos).filter(([ , r ]) => r.fetch !== false).map(([ k, r ]) => [ k, r.commit ])),
    profile: JSON.parse(readFileSync(join(ext, 'hybrid-build.json'), 'utf8')).profile ?? 'unknown',
    companionSha256: sha256(companion),
};
writeFileSync(join(pkg, 'VERSION.json'), JSON.stringify(version, null, 2) + '\n');

const files = [];
const walk = dir => {
    for ( const name of readdirSync(dir).sort() ) {
        const p = join(dir, name);
        if ( statSync(p).isDirectory() ) { walk(p); } else { files.push(p); }
    }
};
walk(pkg);
writeFileSync(join(pkg, 'SHA256SUMS'), files.map(f => `${sha256(f)}  ${relative(pkg, f).split('\\').join('/')}`).join('\n') + '\n');

const tag = `hybrid-${brand.version}`;
const update = {
    schema: 1, version: brand.version, minCompanionProtocol: 1, listsDate, listsSnapshot: lists.tag,
    extension: {
        file: basename(extZip), sha256: sha256(extZip), size: statSync(extZip).size,
        url: `https://github.com/${repo}/releases/download/${tag}/${basename(extZip)}`,
    },
};
writeFileSync(join(out, 'update.json'), JSON.stringify(update, null, 2) + '\n');
console.log(`product: ${files.length + 1} files in ${pkg}`);
console.log(`SUMMARY product.version: ${JSON.stringify(version)}`);
console.log(`SUMMARY product.update: ${JSON.stringify(update)}`);
