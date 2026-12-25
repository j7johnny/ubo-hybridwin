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
    for ( const p of [ 'webRequest', 'declarativeNetRequestFeedback', 'webNavigation', 'nativeMessaging', 'contextMenus', 'privacy' ] ) {
        if ( m.permissions.includes(p) === false ) { m.permissions.push(p); }
    }
    // uBlock Origin's keyboard commands, beside uBO Lite's two (no keys assigned).
    m.commands = { ...(m.commands ?? {}),
        'launch-logger': { description: '__MSG_popupTipLog__' },
        'open-dashboard': { description: '__MSG_popupTipDashboard__' },
        'relax-blocking-mode': { description: '__MSG_relaxBlockingMode__' },
        'toggle-cosmetic-filtering': { description: '__MSG_toggleCosmeticFiltering__' },
        'toggle-javascript': { description: '__MSG_toggleJavascript__' },
    };
    return JSON.stringify(m, null, 2) + '\n';
});
log.push('manifest: key, version, short_name, author, homepage_url, +webRequest, +declarativeNetRequestFeedback, +webNavigation, +nativeMessaging, +contextMenus, +privacy, +5 commands');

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
for ( const f of [ 'hybrid/diag-sw.js', 'hybrid/entity-sw.js', 'hybrid/dynrules-sw.js', 'hybrid/engine/js/dynamic-net-filtering.js', 'hybrid/engine/js/url-net-filtering.js', 'hybrid/engine/js/static-net-filtering.js', 'hybrid/shadow/index.json', 'hybrid/entity/data.js' ] ) {
    if ( existsSync(`${out}/${f}`) === false ) { throw new Error(`transform: missing ${f}`); }
}
edit('js/background.js', t => {
    if ( /^import .*hybrid\//m.test(t) ) { throw new Error('transform: background.js already imports hybrid code'); }
    return `${t}\n// uBO Hybrid: diagnostics / Shadow Engine (observes only; off by default).\nimport '../hybrid/diag-sw.js';\n// uBO Hybrid: rules for entity domains (domain=name.*), installed per visited site.\nimport '../hybrid/entity-sw.js';\n// uBO Hybrid: the user's dynamic filtering rules, compiled to DNR.\nimport '../hybrid/dynrules-sw.js';\n// uBO Hybrid: link to the optional Windows companion (tray icon, updates, comparison browsers).\nimport '../hybrid/companion-sw.js';\n// uBO Hybrid: per-site switches.\nimport '../hybrid/switches-sw.js';\n// uBO Hybrid: background side of uBlock Origin's popup panel.\nimport '../hybrid/popup-sw.js';\n// uBO Hybrid: background side of uBlock Origin's dashboard pages.\nimport '../hybrid/dashboard-sw.js';\n// uBO Hybrid: refresh of lists followed between releases.\nimport '../hybrid/live-sw.js';\n// uBO Hybrid: background side of uBlock Origin's logger page.\nimport '../hybrid/logger-sw.js';\n// uBO Hybrid: uBlock Origin's keyboard commands and context menu.\nimport '../hybrid/commands-sw.js';\n// uBO Hybrid: the browser settings of uBlock Origin's settings pane (off until asked for).\nimport '../hybrid/privacy-sw.js';\n// uBO Hybrid: self-check run from the Hybrid page.\nimport '../hybrid/selfcheck-sw.js';\n// uBO Hybrid: popunders (the tab left behind is closed, as uBlock Origin does).\nimport '../hybrid/popunder-sw.js';\n`;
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
// 7. uBlock Origin's own popup panel, unmodified, on this extension's backend.
//    Files are copied from the pinned upstream source; only the HTML is edited
//    (anchored) to load our messaging shim in place of vapi-client.js.
{
    const ubo = resolve(process.env.UBH_UPSTREAM ?? `${root}/.work/upstream/uBlock`);
    const dest = `${out}/hybrid/ubo`;
    // Copy the pages and everything they load (scripts, modules, styles, fonts,
    // images), following the references from the entry documents.
    const ENTRY = [ 'popup-fenix.html', 'dashboard.html', 'settings.html', '3p-filters.html', '1p-filters.html', 'dyna-rules.html', 'whitelist.html', 'about.html', 'blank.html', 'logger-ui.html' ];
    // As in upstream's own build: platform files are laid over src/js.
    const sourceOf = rel => {
        const candidates = [ `${ubo}/src/${rel}` ];
        if ( rel.startsWith('js/') ) { candidates.push(`${ubo}/platform/chromium/${rel.slice(3)}`, `${ubo}/platform/common/${rel.slice(3)}`); }
        return candidates.find(f => existsSync(f)) ?? candidates[0];
    };
    const copied = [];
    const texts = [];
    const queue = [ ...ENTRY ];
    const seen = new Set([ 'js/vapi-client.js' ]);      // replaced by hybrid-shim.js
    const join = (base, ref) => {
        if ( /^(?:[a-z]+:|\/\/|#|data:)/i.test(ref) ) { return null; }
        const parts = (ref.startsWith('/') ? ref.slice(1) : `${dirname(base) === '.' ? '' : `${dirname(base)}/`}${ref}`).split(/[?#]/)[0].split('/');
        const outp = [];
        for ( const part of parts ) { if ( part === '..' ) { outp.pop(); } else if ( part !== '.' && part !== '' ) { outp.push(part); } }
        return outp.join('/');
    };
    while ( queue.length !== 0 ) {
        const rel = queue.pop();
        if ( rel === null || seen.has(rel) ) { continue; }
        seen.add(rel);
        const from = sourceOf(rel);
        if ( existsSync(from) === false ) {
            // Branding assets come from this package, not from upstream.
            if ( rel === 'img/icon_64.png' || rel === 'img/ublock.svg' ) { continue; }
            throw new Error(`transform: ${rel} is referenced by a uBlock Origin page but does not exist upstream`);
        }
        mkdirSync(dirname(`${dest}/${rel}`), { recursive: true });
        cpSync(from, `${dest}/${rel}`);
        copied.push(rel);
        if ( /\.(html|js|css)$/.test(rel) === false ) { continue; }
        const text = readFileSync(from, 'utf8');
        const refs = [];
        if ( rel.endsWith('.html') ) {
            texts.push(text);
            for ( const m of text.matchAll(/<(?:script|img|iframe)[^>]*\ssrc="([^"]+)"|<link[^>]*\shref="([^"]+)"/g) ) { refs.push(m[1] ?? m[2]); }
        } else if ( rel.endsWith('.js') ) {
            texts.push(text);
            // `from '…'` of import/export statements (which may span lines), bare
            // `import '…'`, dynamic import() and worker scripts.
            for ( const m of text.matchAll(/\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]|(?:^|\n)\s*import\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|new Worker\(\s*['"]([^'"]+)['"]/g) ) { refs.push(m[1] ?? m[2] ?? m[3] ?? `/${m[4]}`); }   // a worker's address is relative to the document
        } else {
            for ( const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]/g) ) { refs.push(m[1] ?? m[2]); }
        }
        for ( const ref of refs ) { queue.push(join(rel, ref)); }
    }
    for ( const img of [ 'img/icon_64.png', 'img/ublock.svg' ] ) {
        mkdirSync(dirname(`${dest}/${img}`), { recursive: true });
        cpSync(`${out}/${img}`, `${dest}/${img}`);
    }
    cpSync(`${ubo}/src/img/ublock-defs.svg`, `${dest}/img/ublock-defs.svg`);
    // Every page: our messaging shim in place of vapi-client.js.
    const editPage = (name, fn) => {
        let html = readFileSync(`${dest}/${name}`, 'utf8');
        if ( html.includes('js/vapi-client.js') ) {
            const adapter = name === 'popup-fenix.html' ? '' : '<script src="hybrid-adapter.js"></script>\n';
            html = replaceOnce(html, '<script src="js/vapi-client.js"></script>', `${adapter}<script src="hybrid-shim.js"></script>`, name);
            if ( name !== 'popup-fenix.html' && name !== 'dashboard.html' && html.includes('</head>') ) {
                html = replaceOnce(html, '</head>', '<link rel="stylesheet" href="hybrid-dashboard.css">\n</head>', name);
            }
        }
        writeFileSync(`${dest}/${name}`, fn ? fn(html) : html);
    };
    for ( const name of ENTRY ) { if ( [ 'popup-fenix.html', 'dashboard.html', 'about.html', 'whitelist.html', '1p-filters.html', '3p-filters.html', 'logger-ui.html' ].includes(name) === false ) { editPage(name); } }
    // About: the notice of modification, and this build's own links ahead of upstream's.
    editPage('about.html', html0 => {
        let html = html0;
        const uboNotice = notice.replace('modified build of uBlock Origin Lite.', 'modified build of uBlock Origin Lite that uses uBlock Origin’s user interface pages.');
        html = replaceOnce(html, '<div id="aboutNameVer" class="li"></div>', `<div id="aboutNameVer" class="li"></div>\n    ${uboNotice}`, 'about.html');
        html = replaceOnce(html, '<a href="https://github.com/gorhill/uBlock/wiki/Privacy-policy" data-i18n="aboutPrivacyPolicy"></a>', '<a href="../privacy.html" target="_blank" data-i18n="aboutPrivacyPolicy"></a>', 'about.html');
        html = replaceOnce(html, '<a href="https://github.com/gorhill/uBlock/releases" data-i18n="aboutChangelog"></a>', `<a href="${esc(brand.homepage)}/releases" data-i18n="aboutChangelog"></a>`, 'about.html');
        html = replaceOnce(html, '<a href="https://github.com/gorhill/uBlock" data-i18n="aboutCode"></a>', `<a href="${esc(brand.homepage)}" data-i18n="aboutCode"></a> &middot; <a href="https://github.com/gorhill/uBlock">uBlock Origin</a>`, 'about.html');
        return html;
    });
    // A line at the top of a pane saying how it differs here (text filled by hybrid-note.js).
    const withNote = key => html => replaceOnce(html, '<body>', `<body>\n<p class="hybridNote" data-hybrid-note="${key}"></p>`, key).replace('<script src="hybrid-shim.js"></script>', '<script src="hybrid-shim.js"></script>\n<script src="hybrid-note.js" type="module"></script>');
    // The logger: our stylesheet; the icon sheet is addressed from the extension's root upstream.
    editPage('logger-ui.html', html => replaceOnce(html, '</head>', '<link rel="stylesheet" href="hybrid-logger.css">\n</head>', 'logger-ui.html').replaceAll('"/img/ublock-defs.svg#', '"img/ublock-defs.svg#'));
    editPage('whitelist.html', withNote('whitelist'));
    editPage('1p-filters.html', withNote('userFilters'));
    editPage('3p-filters.html', withNote('lists'));
    editPage('popup-fenix.html', html0 => {
        let html = html0;
        html = replaceOnce(html, '<link rel="stylesheet" href="css/popup-fenix.css">', '<link rel="stylesheet" href="css/popup-fenix.css">\n<link rel="stylesheet" href="hybrid-panel.css">', 'popup-fenix.html');
        html = replaceOnce(html, '        <div id="moreOrLess" class="">', '        <div id="hybridMode"><label><span>&nbsp;</span><select id="hybridModeSelect" disabled><option value="0">&nbsp;</option><option value="1">&nbsp;</option><option value="2">&nbsp;</option><option value="3">&nbsp;</option></select></label></div>\n        <div id="hybridTools"><button type="button" id="hybridCmpUbol" style="visibility:hidden">&nbsp;</button><button type="button" id="hybridCmpFirefox" style="visibility:hidden">&nbsp;</button><button type="button" id="hybridNote">&nbsp;</button><span class="hybridStatus"></span></div>\n        <div id="moreOrLess" class="">', 'popup-fenix.html');
        html = replaceOnce(html, '<script src="js/popup-fenix.js" type="module"></script>', '<script src="js/popup-fenix.js" type="module"></script>\n<script src="hybrid-panel.js" type="module"></script>\n<script src="../popup-extra.js" type="module"></script>', 'popup-fenix.html');
        return html;
    });
    editPage('dashboard.html', html0 => {
        let html = html0;
        html = replaceOnce(html, '<link rel="stylesheet" href="css/dashboard.css">', '<link rel="stylesheet" href="css/dashboard.css">\n<link rel="stylesheet" href="hybrid-dashboard.css">', 'dashboard.html');
        html = replaceOnce(html, '<button class="tabButton" type="button" data-pane="about.html" data-i18n="aboutPageName" tabindex="0"></button><!--',
            '<button class="tabButton" type="button" data-pane="../diag.html" tabindex="0">Hybrid</button><!--\n     --><button class="tabButton" type="button" data-pane="about.html" data-i18n="aboutPageName" tabindex="0"></button><!--', 'dashboard.html');
        return html;
    });
    // Per-site switches: upstream's <noscript> helper, and the hook that lets
    // the switches adjust the content scripts uBO Lite registers.
    mkdirSync(`${out}/hybrid/cs`, { recursive: true });
    cpSync(`${ubo}/src/js/scriptlets/noscript-spoof.js`, `${out}/hybrid/cs/noscript-spoof.js`);
    edit('js/scripting-manager.js', t => replaceOnce(t,
        '    ubolLog(`Unregistered all content (css/js)`);',
        '    await globalThis.hybridContentScripts?.(toAdd);   // uBO Hybrid: per-site switches\n    ubolLog(`Unregistered all content (css/js)`);',
        'js/scripting-manager.js'));

    // The same for the user scripts made from "My filters" and imported lists.
    edit('js/compiled-filters.js', t => replaceOnce(t,
        '    if ( supportsUserScripts() && toAdd.length ) {\n        // User scripts may have been allowed after the service worker',
        '    await globalThis.hybridUserScripts?.(toAdd);   // uBO Hybrid: per-site switches\n    if ( supportsUserScripts() && toAdd.length ) {\n        // User scripts may have been allowed after the service worker',
        'js/compiled-filters.js'));

    // The panel's texts: take from uBlock Origin's locales the messages the
    // panel uses and this package does not already have.
    const used = new Set();
    for ( const text of texts ) {
        for ( const m of text.matchAll(/data-i18n(?:-title|-placeholder)?="([A-Za-z0-9_]+)"|i18n\$\(\s*['"]([A-Za-z0-9_]+)['"]|i18n\(\s*['"]([A-Za-z0-9_]+)['"]/g) ) { used.add(m[1] ?? m[2] ?? m[3]); }
    }
    for ( const name of [ 'KB', 'MB', 'GB', 'genericBytes', 'storageUsed' ] ) { used.add(name); }
    const en = JSON.parse(readFileSync(`${ubo}/src/_locales/en/messages.json`, 'utf8'));
    for ( const k of Object.keys(en) ) { if ( /^(popup|settings|3p|1p|rules|whitelist|about|dashboard|generic|cloud|log[A-Z]|logger|picker|subscribe|elapsed|docblocked|unprocessed|contextMenu|toggleCosmeticFiltering|toggleJavascript|relaxBlockingMode)/.test(k) ) { used.add(k); } }
    // Messages that exist in both projects under the same name but say something else.
    const liteEn = JSON.parse(readFileSync(`${out}/_locales/en/messages.json`, 'utf8'));
    const clash = [ ...used ].filter(k => liteEn[k] !== undefined && en[k] !== undefined && liteEn[k].message !== en[k].message.replace(/uBlock₀|uBlock Origin|uBO/g, brand.shortName));
    let added = 0, kept = 0;
    for ( const loc of readdirSync(`${out}/_locales`) ) {
        const target = `${out}/_locales/${loc}/messages.json`;
        const mine = JSON.parse(readFileSync(target, 'utf8'));
        const theirsFile = `${ubo}/src/_locales/${loc}/messages.json`;
        const theirs = existsSync(theirsFile) ? JSON.parse(readFileSync(theirsFile, 'utf8')) : {};
        for ( const k of used ) {
            if ( mine[k] !== undefined ) { kept += 1; continue; }
            const entry = theirs[k] ?? en[k];
            if ( entry === undefined ) { continue; }
            mine[k] = { message: entry.message.replace(/uBlock₀|uBlock Origin|uBO/g, brand.shortName) };
            added += 1;
        }
        writeFileSync(target, JSON.stringify(mine, null, 2) + '\n');
    }
    edit('manifest.json', t => {
        const m = JSON.parse(t);
        if ( m.action?.default_popup !== 'popup.html' ) { throw new Error('transform: unexpected action.default_popup'); }
        m.action.default_popup = 'hybrid/ubo/popup-fenix.html';
        if ( m.options_page !== 'dashboard.html' ) { throw new Error('transform: unexpected options_page'); }
        m.options_page = 'hybrid/ubo/dashboard.html';
        return JSON.stringify(m, null, 2) + '\n';
    });
    for ( const f of [ 'hybrid/ubo/js/popup-fenix.js', 'hybrid/ubo/hybrid-shim.js', 'hybrid/popup-sw.js' ] ) {
        if ( existsSync(`${out}/${f}`) === false ) { throw new Error(`transform: missing ${f}`); }
    }
    log.push(`ubo pages: ${copied.length} files copied from upstream src (${ENTRY.join(', ')}); ${used.size} message names, ${added} strings added, ${kept} already present; same name but different text in uBO Lite: ${clash.join(' ') || 'none'}`);
}
// 8. Lists the user imports are compiled by uBO Lite as untrusted: filters
//    that need trust (for instance the scriptlets YouTube's quick fixes rely
//    on) are dropped. Lists published by the uBlock Origin project itself are
//    trusted here, as they are in uBlock Origin and as the built-in rulesets
//    made from the same lists already are.
edit('js/offscreen/compile-filters.js', t => replaceOnce(t,
    '    const compiled = compileFilters(list.id, text, {\n        nativeCssHas: true,\n        trustedTokens: getTrustedTokens(),\n    });',
    '    // uBO Hybrid: see tools/transform-hybrid.mjs, step 8.\n' +
    '    const hybridTrusted = /^https:\\/\\/(?:ublockorigin\\.github\\.io\\/uAssets(?:CDN)?|ublockorigin\\.pages\\.dev)\\//.test(list.id);\n' +
    '    const compiled = compileFilters(list.id, text, hybridTrusted\n' +
    '        ? { nativeCssHas: true, trustedSource: true }\n' +
    '        : { nativeCssHas: true, trustedTokens: getTrustedTokens() });',
    'js/offscreen/compile-filters.js'));
log.push('imported lists: lists published at ublockorigin.github.io/uAssets and ublockorigin.pages.dev are compiled as trusted');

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
