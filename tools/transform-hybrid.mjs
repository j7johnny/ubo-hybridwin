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
    for ( const p of [ 'webRequest', 'declarativeNetRequestFeedback', 'webNavigation', 'nativeMessaging' ] ) {
        if ( m.permissions.includes(p) === false ) { m.permissions.push(p); }
    }
    return JSON.stringify(m, null, 2) + '\n';
});
log.push('manifest: key, version, short_name, author, homepage_url, +webRequest, +declarativeNetRequestFeedback, +webNavigation');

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

// 6. Diagnostics (Shadow Engine): our own modules, the upstream engine and
//    pre-compiled lists were placed under hybrid/ by build-hybrid.sh; wire them in.
cpSync(`${root}/extension/hybrid`, `${out}/hybrid`, { recursive: true });
for ( const f of [ 'hybrid/diag-sw.js', 'hybrid/entity-sw.js', 'hybrid/dynrules-sw.js', 'hybrid/engine/js/dynamic-net-filtering.js', 'hybrid/engine/js/static-net-filtering.js', 'hybrid/shadow/index.json', 'hybrid/entity/data.js' ] ) {
    if ( existsSync(`${out}/${f}`) === false ) { throw new Error(`transform: missing ${f}`); }
}
edit('js/background.js', t => {
    if ( /^import .*hybrid\//m.test(t) ) { throw new Error('transform: background.js already imports hybrid code'); }
    return `${t}\n// uBO Hybrid: diagnostics / Shadow Engine (observes only; off by default).\nimport '../hybrid/diag-sw.js';\n// uBO Hybrid: rules for entity domains (domain=name.*), installed per visited site.\nimport '../hybrid/entity-sw.js';\n// uBO Hybrid: the user's dynamic filtering rules, compiled to DNR.\nimport '../hybrid/dynrules-sw.js';\n// uBO Hybrid: link to the optional Windows companion (tray icon, updates, comparison browsers).\nimport '../hybrid/companion-sw.js';\n`;
});
edit('dashboard.html', t => replaceOnce(t,
    '<a href="https://github.com/uBlockOrigin/uBOL-home/wiki/Privacy-policy" data-i18n="aboutPrivacyPolicy"></a>',
    '<a href="hybrid/privacy.html" target="_blank" data-i18n="aboutPrivacyPolicy"></a>',
    'dashboard.html'));
edit('dashboard.html', t => replaceOnce(t,
    '</div>\n        <div class="liul">\n            <div class="li">Copyright (c) Raymond Hill 2014-present</div>',
    '</div>\n        <div class="liul">\n            <div class="li"><a href="hybrid/diag.html" target="_blank">Hybrid settings: My rules, entity rules, diagnostics</a></div>\n        </div>\n        <div class="liul">\n            <div class="li">Copyright (c) Raymond Hill 2014-present</div>',
    'dashboard.html'));
edit('popup.html', t => replaceOnce(replaceOnce(t,
    '</main>',
    '    <div id="hybridTools"></div>\n</main>',
    'popup.html'),
    '<script src="js/popup.js" type="module"></script>',
    '<script src="js/popup.js" type="module"></script>\n<script src="hybrid/popup-extra.js" type="module"></script>',
    'popup.html'));
edit('css/popup.css', t => `${t}\n/* uBO Hybrid: comparison and notes */\n#hybridTools { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px; font-size: 12px; }\n#hybridTools button { font: inherit; padding: 3px 8px; border: 1px solid var(--border-2, #8884); border-radius: 4px; background: transparent; color: inherit; cursor: pointer; }\n#hybridTools .hybridStatus { flex-basis: 100%; opacity: 0.8; }\n`);
log.push('hybrid/ modules added; background.js imports hybrid/diag-sw.js and hybrid/entity-sw.js; privacy link and diagnostics link in About');

// 7. Default filtering mode: Complete, so that generic cosmetic filters apply
//    out of the box as they do in uBlock Origin. Users can still change it.
edit('js/mode-manager.js', t => replaceOnce(t,
    "    optimal: [ 'all-urls' ],\n    complete: [],\n",
    "    optimal: [],\n    complete: [ 'all-urls' ],\n",
    'js/mode-manager.js'));
log.push('default filtering mode: complete (upstream default: optimal)');

// 8. Licences of the bundled filter lists, as verified in licenses/.
{
    const verified = JSON.parse(readFileSync(`${root}/licenses/list-licenses-verified.json`, 'utf8'));
    const bundled = new Set(JSON.parse(readFileSync(`${out}/manifest.json`, 'utf8')).declarative_net_request.rule_resources.map(r => r.id));
    const lines = [
        '# Filter lists bundled with this build', '',
        'The rulesets in this package are compiled from the filter lists below. Each list remains the',
        'work of its authors under its own licence. Source text of every list: the list snapshot named',
        'in hybrid-build.json, published with the project. This table records what the project read',
        'in the published licence texts; it is not legal advice.', '',
        '| Ruleset | List | Licence | Conditions noted | Evidence |', '|---|---|---|---|---|',
    ];
    const cell = v => String(v ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
    let n = 0;
    for ( const v of verified ) {
        if ( bundled.has(v.id) === false ) { continue; }
        n += 1;
        lines.push(`| ${cell(v.id)} | ${cell(v.name)} | ${cell(v.licenseName)}${v.spdx ? ` (${cell(v.spdx)})` : ''} | ${cell(v.conditions)} | ${cell(v.evidenceUrl)} |`);
    }
    const missing = [ ...bundled ].filter(id => verified.some(v => v.id === id) === false);
    if ( missing.length !== 0 ) { throw new Error(`transform: no licence record for bundled rulesets: ${missing.join(', ')}`); }
    writeFileSync(`${out}/LIST-LICENSES.md`, lines.join('\n') + '\n');
    log.push(`LIST-LICENSES.md: ${n} bundled lists`);
}

// 9. Build provenance inside the package.
writeFileSync(`${out}/hybrid-build.json`, JSON.stringify({
    name: brand.name, version: brand.version, extensionId: brand.extensionId,
    homepage: brand.homepage, license: 'GPL-3.0-or-later', ...info, transform: log,
}, null, 2) + '\n');
rmSync(`${out}/log.txt`, { force: true });

console.log(log.map(l => `transform: ${l}`).join('\n'));
