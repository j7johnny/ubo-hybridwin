// Turn a built upstream uBO Lite package into the Hybrid package.
// Usage: node tools/transform-hybrid.mjs --in <built uBOLite dir> --out <dir> --info <json string>
// Every edit is anchored on exact upstream text and fails loudly if the anchor
// is gone, so upstream changes cannot be silently mis-patched.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const src = resolve(arg('in'));
const out = resolve(arg('out'));
const info = JSON.parse(arg('info') ?? '{}');
const brand = JSON.parse(readFileSync(`${root}/hybrid/branding.json`, 'utf8'));
const log = [];

rmSync(out, { recursive: true, force: true });
mkdirSync(dirname(out), { recursive: true });
cpSync(src, out, { recursive: true });

const edit = (file, fn) => {
    const p = `${out}/${file}`;
    const before = readFileSync(p, 'utf8');
    const after = fn(before);
    if ( after === before ) { throw new Error(`transform: no change applied to ${file}`); }
    writeFileSync(p, after);
};
const replaceOnce = (text, anchor, replacement, file) => {
    const n = text.split(anchor).length - 1;
    if ( n !== 1 ) { throw new Error(`transform: expected exactly 1 "${anchor.slice(0, 60)}" in ${file}, found ${n}`); }
    return text.replace(anchor, replacement);
};
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// 1. Manifest: identity, fixed ID, permissions.
edit('manifest.json', text => {
    const m = JSON.parse(text);
    m.key = brand.manifestKey;
    m.version = brand.version;
    m.short_name = brand.shortName;
    m.author = brand.author;
    m.homepage_url = brand.homepage;
    for ( const p of [ 'webRequest', 'declarativeNetRequestFeedback' ] ) {
        if ( m.permissions.includes(p) === false ) { m.permissions.push(p); }
    }
    return JSON.stringify(m, null, 2) + '\n';
});
log.push('manifest: key, version, short_name, author, homepage_url, +webRequest, +declarativeNetRequestFeedback');

// 2. Locales: product name. Only the product's own name tokens are replaced;
//    references to the separate product "uBlock Origin" are left untouched.
let localeEdits = 0;
for ( const loc of readdirSync(`${out}/_locales`) ) {
    const p = `${out}/_locales/${loc}/messages.json`;
    const m = JSON.parse(readFileSync(p, 'utf8'));
    for ( const [ key, entry ] of Object.entries(m) ) {
        let msg = entry.message;
        if ( key === 'extName' ) { msg = brand.name; }
        else if ( key === 'extShortDesc' ) { msg = brand.description; }
        else {
            msg = msg.replace(/uBlock Origin Lite/g, brand.shortName)
                     .replace(/\buBO Lite\b/g, brand.shortName)
                     .replace(/\buBOL\b/g, brand.shortName);
        }
        if ( msg !== entry.message ) { entry.message = msg; localeEdits += 1; }
    }
    writeFileSync(p, JSON.stringify(m, null, 2) + '\n');
}
if ( localeEdits === 0 ) { throw new Error('transform: no locale strings changed'); }
log.push(`locales: ${localeEdits} strings renamed`);

// 3. Artwork: original icons replace upstream's.
for ( const f of readdirSync(`${root}/hybrid/img`) ) {
    if ( existsSync(`${out}/img/${f}`) === false ) { throw new Error(`transform: upstream has no img/${f} to replace`); }
    cpSync(`${root}/hybrid/img/${f}`, `${out}/img/${f}`);
}
edit('dashboard.html', t => replaceOnce(t, 'alt="uBO Lite"', `alt="${esc(brand.shortName)}"`, 'dashboard.html'));
log.push('img: icons and logo replaced');

// 4. Do not send users of an unofficial fork to upstream's issue tracker:
//    remove the built-in reporter and hide its button.
rmSync(`${out}/report.html`);
rmSync(`${out}/js/report.js`);
edit('css/popup.css', t => `${t}\n/* uBO Hybrid: upstream issue reporter removed from this fork */\n#gotoReport { display: none !important; }\n`);
if ( readFileSync(`${out}/js/popup.js`, 'utf8').includes("'#gotoReport'") === false ) {
    throw new Error('transform: popup.js no longer references #gotoReport; review the reporter removal');
}
log.push('reporter: report.html and js/report.js removed, popup button hidden');

// 5. About pane: state clearly what this is (GPL section 5a notice of modification).
const notice = [
    '<div class="liul" id="hybridNotice">',
    `<div class="li"><span><b>${esc(brand.name)}</b> is an unofficial, modified build of uBlock Origin Lite.`,
    'It is not affiliated with or endorsed by uBlock Origin or Raymond Hill. Do not report problems with this build to the uBlock Origin projects.</span></div>',
    `<div class="li"><a href="${esc(brand.homepage)}" target="_blank">Source code, changes and issue tracker of this build</a></div>`,
    `<div class="li"><span>Based on gorhill/uBlock ${esc(String(info.upstreamCommit ?? 'unknown').slice(0, 12))}; filter lists ${esc(info.listsTag ?? 'unknown')}. License: GPL-3.0-or-later.</span></div>`,
    '</div>',
].join('\n        ');
edit('dashboard.html', t => replaceOnce(t,
    '<div id="aboutNameVer" class="li"></div>',
    `<div id="aboutNameVer" class="li"></div>\n        ${notice}`,
    'dashboard.html'));
log.push('about: unofficial-build notice added');

// 6. Build provenance inside the package.
writeFileSync(`${out}/hybrid-build.json`, JSON.stringify({
    name: brand.name, version: brand.version, extensionId: brand.extensionId,
    homepage: brand.homepage, license: 'GPL-3.0-or-later', ...info, transform: log,
}, null, 2) + '\n');
rmSync(`${out}/log.txt`, { force: true });

console.log(log.map(l => `transform: ${l}`).join('\n'));
