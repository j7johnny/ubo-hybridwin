// HYB-DASH-01: uBlock Origin's dashboard pages running on Hybrid's backend.
// Opens every pane, then checks that what each pane changes really takes
// effect in the browser: default switches, rules, trusted sites, list
// selection, an imported list, user filters, backup and restore.
// Usage: node tests/hybrid/dashboard.mjs [--ext <dir>] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from '../diff/make-certs.mjs';
import { startFixture } from '../diff/fixture-proxy.mjs';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => {
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 500) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 500)}`}`);
};
const report = { test: 'HYB-DASH-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 290000).unref();

const SITE = 'https://dash-site.test/';
const UF_HOST = 'https://userfilter.other-site.test/x.js';
const IMPORTED_HOST = 'https://importedlist.other-site.test/y.js';
const LIST_URL = 'https://lists.other-site.test/custom-list.txt';
const html = `<!doctype html><title>dash</title>
<script>document.documentElement.dataset.inline = '1';</script>
<script src="${UF_HOST}"></script>
<script src="${IMPORTED_HOST}"></script>
<img id="big" src="https://img.other-site.test/sized/70000.png">
<div class="uf-cosmetic" id="cos">target of a user cosmetic filter</div>`;
const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html },
    hosts: [ 'dash-site.test', 'userfilter.other-site.test', 'importedlist.other-site.test', 'lists.other-site.test', 'img.other-site.test' ],
    texts: { [LIST_URL]: '! Title: Fixture custom list\n! Expires: 1 day\n||importedlist.other-site.test^\n' },
});
const profile = `${root}/.profiles/dashboard`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const site = await context.newPage();
    const visit = async ( ) => {
        fixture.take();
        await site.goto(SITE, { waitUntil: 'load' }).catch(() => {});
        await sleep(1500);
        const seen = new Set(fixture.take());
        const dom = await site.evaluate(() => ({ inline: document.documentElement.dataset.inline === '1', big: document.getElementById('big').naturalWidth > 0, cosHidden: getComputedStyle(document.getElementById('cos')).display === 'none' }));
        return { seen, ...dom };
    };
    const state = ( ) => sw().then(w => w.evaluate(() => hybridDyn.getState()));
    const dashHandle = msg => sw().then(w => w.evaluate(m => hybridDashboard.handle(m), msg));
    const manifest = JSON.parse(readFileSync(`${ext}/manifest.json`, 'utf8'));
    check('options-page-is-ubo-dashboard', manifest.options_page === 'hybrid/ubo/dashboard.html');

    // Every pane opens without errors.
    const dash = await context.newPage();
    const errors = [];
    dash.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    dash.on('console', m => { if ( m.type() === 'error' ) { errors.push(m.text().slice(0, 200)); } });
    dash.on('dialog', d => d.accept().catch(() => {}));
    const open = async pane => {
        await dash.goto(`chrome-extension://${l.extensionId}/hybrid/ubo/dashboard.html#${pane}`);
        await dash.reload();
        await sleep(2200);
        return dash.frames().find(f => f !== dash.mainFrame());
    };
    const paneText = {};
    for ( const pane of [ 'settings.html', '3p-filters.html', '1p-filters.html', 'dyna-rules.html', 'whitelist.html', 'about.html', '../diag.html' ] ) {
        const frame = await open(pane);
        paneText[pane] = frame ? await frame.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 600)).catch(() => '') : '';
    }
    check('all-panes-open-without-errors', errors.length === 0 && Object.values(paneText).every(t => t.length > 20), `${errors.join(' | ')} ${JSON.stringify(Object.fromEntries(Object.entries(paneText).map(([ k, v ]) => [ k, v.length ])))}`);
    check('tabs-shown', await dash.evaluate(() => [ ...document.querySelectorAll('.tabButton') ].filter(b => b.offsetParent !== null && b.textContent.trim() !== '').length) === 7);
    check('about-says-unofficial', /unofficial/i.test(paneText['about.html']) && paneText['about.html'].includes(manifest.version), paneText['about.html'].slice(0, 200));

    let v = await visit();
    check('baseline', v.inline && v.big && v.seen.has(UF_HOST) && v.seen.has(IMPORTED_HOST) && v.cosHidden === false, JSON.stringify({ i: v.inline, b: v.big, uf: v.seen.has(UF_HOST), im: v.seen.has(IMPORTED_HOST) }));

    // Settings: the default-behaviour checkboxes are the switches for "*".
    let frame = await open('settings.html');
    await frame.click('[data-setting-name="noScripting"]', { force: true });
    await sleep(1500);
    check('settings-default-switch-becomes-rule', /no-scripting: \* true/.test((await state()).text), (await state()).text);
    v = await visit();
    check('default-no-scripting-enforced', v.inline === false);
    frame = await open('settings.html');
    check('settings-pane-shows-stored-state', await frame.evaluate(() => document.querySelector('[data-setting-name="noScripting"]').checked) === true);
    await frame.click('[data-setting-name="noScripting"]', { force: true });
    await frame.click('[data-setting-name="noLargeMedia"]', { force: true });
    await sleep(1500);
    v = await visit();
    check('default-no-large-media-at-50kb', v.inline && v.big === false);
    await frame.fill('[data-setting-name="largeMediaSize"]', '100');
    await frame.dispatchEvent('[data-setting-name="largeMediaSize"]', 'change');
    await sleep(1500);
    v = await visit();
    check('large-media-size-setting-recompiles-rule', v.big === true, `big=${v.big}`);
    await frame.click('[data-setting-name="noLargeMedia"]', { force: true });
    const badgeBefore = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getOptionsPageData' }).then(d => d.showBlockedCount));
    await frame.click('[data-setting-name="showIconBadge"]', { force: true });
    await sleep(800);
    const badgeAfter = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getOptionsPageData' }).then(d => d.showBlockedCount));
    check('icon-badge-setting-reaches-ubo-lite', badgeAfter === !badgeBefore, `${badgeBefore} -> ${badgeAfter}`);
    // The browser settings of the settings pane: off until asked for, and given back when switched off.
    const privacy = async ( ) => (await sw()).evaluate(async () => { const s = await hybridPrivacy.state(); return Object.fromEntries(Object.entries(s).map(([ k, v ]) => [ k, `${v?.levelOfControl}:${v?.value}` ])); });
    const rowsShown = await frame.evaluate(() => Object.fromEntries([ 'prefetchingDisabled', 'hyperlinkAuditingDisabled', 'contextMenuEnabled', 'webrtcIPAddressHidden', 'cloudStorageEnabled' ].map(n => { const e = document.querySelector(`[data-setting-name="${n}"]`); return [ n, e !== null && e.closest('.li').getClientRects().length !== 0 ? e.checked : null ]; })));
    const p0 = await privacy();
    // No pause between the two: neither change may overwrite the other.
    await frame.click('[data-setting-name="prefetchingDisabled"]', { force: true });
    await frame.click('[data-setting-name="hyperlinkAuditingDisabled"]', { force: true });
    await sleep(1000);
    const p1 = await privacy();
    await frame.click('[data-setting-name="prefetchingDisabled"]', { force: true });
    await sleep(1000);
    const p2 = await privacy();
    report.privacy = { rowsShown, p0, p1, p2 };
    check('browser-settings-rows-offered-and-off-at-first', rowsShown.prefetchingDisabled === false && rowsShown.hyperlinkAuditingDisabled === false && rowsShown.contextMenuEnabled === true && rowsShown.webrtcIPAddressHidden === null && rowsShown.cloudStorageEnabled === null &&
        p0.prefetchingDisabled === 'controllable_by_this_extension:true' && p0.hyperlinkAuditingDisabled.startsWith('controllable_by_this_extension:'), JSON.stringify({ rowsShown, p0 }));
    check('browser-settings-follow-the-pane', p1.prefetchingDisabled === 'controlled_by_this_extension:false' && p1.hyperlinkAuditingDisabled === 'controlled_by_this_extension:false' &&
        p2.prefetchingDisabled === p0.prefetchingDisabled && p2.hyperlinkAuditingDisabled === 'controlled_by_this_extension:false', JSON.stringify({ p1, p2 }));
    const local = await dashHandle({ what: 'getLocalData' });
    check('storage-used-reported', local.storageUsed > 0 && local.cloudStorageSupported === false);

    // My rules: temporary and permanent sets, as the pane sends them.
    const reply = await dashHandle({ what: 'modifyRuleset', permanent: false, toAdd: '* * 3p-frame block\nno-remote-fonts: dash-site.test true\nhttps://x.test/ * * block', toRemove: '' });
    check('my-rules-edit-replies-with-the-rules', Array.isArray(reply?.permanentRules) && reply.sessionRules.includes('* * 3p-frame block'));
    let rules = await dashHandle({ what: 'getRules' });
    check('my-rules-temporary-edit', rules.sessionRules.includes('* * 3p-frame block') && rules.sessionRules.includes('no-remote-fonts: dash-site.test true') && rules.permanentRules.includes('* * 3p-frame block') === false && typeof rules.pslSelfie !== 'undefined', JSON.stringify(rules.sessionRules));
    await dashHandle({ what: 'modifyRuleset', permanent: true, toAdd: '* * 3p-frame block', toRemove: '' });
    rules = await dashHandle({ what: 'getRules' });
    check('my-rules-commit', rules.permanentRules.includes('* * 3p-frame block') && rules.permanentRules.includes('no-remote-fonts: dash-site.test true') === false);
    frame = await open('dyna-rules.html');
    check('my-rules-pane-shows-rules', await frame.evaluate(() => document.body.innerText.includes('3p-frame')));
    await sw().then(w => w.evaluate(() => hybridDyn.setRules('')));

    // Trusted sites.
    await dashHandle({ what: 'setWhitelist', whitelist: 'dash-site.test\nhttps://example.com/path*\n/regex.*/\n# comment\nSub.Example.ORG\nintranet\nchrome-extension-scheme' });
    const wl = await dashHandle({ what: 'getWhitelist' });
    check('trusted-sites-keeps-hostnames-only', JSON.stringify(wl.whitelist) === JSON.stringify([ 'dash-site.test', 'intranet', 'sub.example.org' ]), JSON.stringify(wl.whitelist));
    await sleep(2000);
    const mode = await sw().then(w => w.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).some(r => r.action.type === 'allowAllRequests' && (r.condition.requestDomains ?? []).includes('dash-site.test'))));
    check('trusted-site-gets-ubo-lite-allow-rule', mode === true);
    frame = await open('whitelist.html');
    check('trusted-sites-pane-shows-list', await frame.evaluate(() => document.body.innerText.includes('dash-site.test')));
    await dashHandle({ what: 'setWhitelist', whitelist: '' });
    await sleep(1500);

    // Filter lists: real numbers, and a selection applied through the pane.
    frame = await open('3p-filters.html');
    const lists = await frame.evaluate(() => hybridAdapter.handlers.getLists());
    report.lists = { count: Object.keys(lists.available).length, net: lists.netFilterCount, cosmetic: lists.cosmeticFilterCount };
    check('lists-pane-data', lists.available['ublock-filters']?.off === false && lists.available['ublock-filters'].entryCount > 1000 && lists.available['user-filters'].group === 'user' && lists.netFilterCount > 10000 && lists.cache['easylist'].writeTime > 0, JSON.stringify(report.lists));
    const enabledBefore = await sw().then(w => w.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets()));
    await frame.evaluate(() => { const e = document.querySelector('.listEntry[data-key="easyprivacy"] input[type="checkbox"]'); e.click(); });
    await frame.click('#buttonApply');
    await sleep(4000);
    const enabledAfter = await sw().then(w => w.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets()));
    check('unticking-a-list-and-apply-disables-its-ruleset', enabledBefore.includes('easyprivacy') && enabledAfter.includes('easyprivacy') === false && enabledAfter.includes('easylist'), `${enabledBefore.length} -> ${enabledAfter.length}`);
    await frame.evaluate(lists0 => hybridAdapter.handlers.applyFilterListSelection({ toSelect: lists0, toImport: '', toRemove: [] }), [ ...enabledBefore, 'user-filters' ]);
    await sleep(3000);
    check('list-selection-restored', (await sw().then(w => w.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets()))).includes('easyprivacy'));

    // "Apply changes" re-sends the generic-cosmetic option every time; a default mode below Optimal must survive that.
    await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level: 1 }));
    await frame.evaluate(() => hybridAdapter.handlers.userSettings({ name: 'ignoreGenericCosmeticFilters', value: true }));
    const kept1 = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getDefaultFilteringMode' }));
    await frame.evaluate(() => hybridAdapter.handlers.userSettings({ name: 'ignoreGenericCosmeticFilters', value: false }));
    const raised = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getDefaultFilteringMode' }));
    check('lists-pane-option-does-not-change-mode-unasked', kept1 === 1 && raised === 3, `${kept1} ${raised}`);

    // An imported list: fetched and compiled by uBO Lite itself.
    await frame.evaluate(([ lists0, url ]) => hybridAdapter.handlers.applyFilterListSelection({ toSelect: lists0, toImport: url, toRemove: [] }), [ [ ...enabledBefore, 'user-filters' ], LIST_URL ]);
    await sleep(8000);
    const afterImport = await frame.evaluate(() => hybridAdapter.handlers.getLists());
    report.imported = afterImport.available[LIST_URL] ?? null;
    check('imported-list-listed', afterImport.available[LIST_URL]?.group === 'custom' && afterImport.available[LIST_URL].off === false, JSON.stringify(report.imported));
    v = await visit();
    check('imported-list-filter-enforced', v.seen.has(IMPORTED_HOST) === false && v.seen.has(UF_HOST), JSON.stringify({ im: v.seen.has(IMPORTED_HOST), fetched: fixture.take().length }));
    await frame.evaluate(([ lists0, url ]) => hybridAdapter.handlers.applyFilterListSelection({ toSelect: lists0, toImport: '', toRemove: [ url ] }), [ [ ...enabledBefore, 'user-filters' ], LIST_URL ]);
    await sleep(5000);
    v = await visit();
    check('removed-imported-list-no-longer-enforced', v.seen.has(IMPORTED_HOST));

    // My filters.
    frame = await open('1p-filters.html');
    await frame.evaluate(() => hybridAdapter.handlers.writeUserFilters({ content: '! mine\n||userfilter.other-site.test^\ndash-site.test##.uf-cosmetic', enabled: true }));
    await sleep(6000);
    v = await visit();
    check('user-network-filter-enforced', v.seen.has(UF_HOST) === false && v.seen.has(IMPORTED_HOST));
    report.userScripts = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getOptionsPageData' }).then(d => d.supportsUserScripts));
    report.userCosmeticFilterHidden = v.cosHidden;
    frame = await open('1p-filters.html');
    check('my-filters-pane-shows-text', await frame.evaluate(() => document.body.innerText.includes('userfilter.other-site.test')));
    await frame.evaluate(() => hybridAdapter.handlers.writeUserFilters({ content: '! mine\n||userfilter.other-site.test^\ndash-site.test##.uf-cosmetic', enabled: false }));
    await sleep(5000);
    v = await visit();
    const kept = await frame.evaluate(() => hybridAdapter.handlers.readUserFilters());
    check('disabling-my-filters-keeps-text-but-stops-enforcing', v.seen.has(UF_HOST) && kept.enabled === false && kept.content.includes('userfilter.other-site.test'));

    // Backup, and restoring a file written by uBlock Origin itself.
    const backup = await dashHandle({ what: 'backupData' });
    check('backup-uses-ubo-field-names', [ 'timeStamp', 'version', 'userSettings', 'whitelist', 'dynamicFilteringString', 'hostnameSwitchesString' ].every(k => k in backup));
    const uboBackup = {
        timeStamp: 1, version: '1.78.2',
        userSettings: { advancedUserEnabled: true, colorBlindFriendly: true, uiTheme: 'dark', largeMediaSize: 75, externalLists: '', prefetchingDisabled: true, hyperlinkAuditingDisabled: true, contextMenuEnabled: false },
        selectedFilterLists: [ 'user-filters', 'ublock-filters', 'ublock-badware', 'ublock-privacy', 'ublock-quick-fixes', 'ublock-unbreak', 'easylist', 'easyprivacy', 'urlhaus-1', 'plowe-0', 'CHN-0', 'no-such-list' ],
        whitelist: [ 'about-scheme', 'chrome-extension-scheme', 'example.net', 'intranet.example.com/app*' ],
        dynamicFilteringString: 'behind-the-scene * * noop\n* * 3p-frame block\nexample.com * 3p-script block',
        urlFilteringString: '* https://example.org/a.js script block\n* https://example.org/b.js script noop',
        hostnameSwitchesString: 'no-large-media: behind-the-scene false\nno-scripting: example.net true\nno-csp-reports: * true',
        userFilters: '! from uBO\n||restored.other-site.test^\nexample.com##.ad',
    };
    const restored = await dashHandle({ what: 'restoreData', userData: uboBackup, file: 'my-ublock-backup.txt' });
    report.restore = restored;
    const st = await state();
    check('restore-ubo-backup-rules-and-switches', /\* \* 3p-frame block/.test(st.text) && /no-scripting: example\.net true/.test(st.text) && restored.rules === 3 && restored.switches >= 2 && restored.urlRules === 2 && restored.unsupportedRules === 1 && /example\.org\/a\.js script block/.test(st.text), JSON.stringify(restored));
    check('restore-ubo-backup-trusted-sites', JSON.stringify((await dashHandle({ what: 'getWhitelist' })).whitelist) === JSON.stringify([ 'example.net' ]) && restored.trustedSkipped === 3);
    const us = await dashHandle({ what: 'userSettings' });
    const p3 = await privacy();
    check('restore-ubo-backup-settings', us.uiTheme === 'dark' && us.colorBlindFriendly === true && us.largeMediaSize === 75 && us.noCSPReports === true && us.contextMenuEnabled === false, JSON.stringify({ us }));
    // uBlock Origin's backups say "on" for the two browser settings unless the
    // user switched them off there: restoring one leaves the browser as it is
    // and says so. (Hyperlink auditing was switched on in the pane, above.)
    check('restore-ubo-backup-leaves-browser-settings', us.prefetchingDisabled === false && p3.prefetchingDisabled.startsWith('controllable_by_this_extension:') &&
        us.hyperlinkAuditingDisabled === true && JSON.stringify(restored.browserSettingsLeft) === JSON.stringify([ 'prefetchingDisabled' ]), JSON.stringify({ us, p3, left: restored.browserSettingsLeft }));
    // A backup made here carries them.
    {
        const own = await dashHandle({ what: 'backupData' });
        own.userSettings.prefetchingDisabled = true;
        const r = await dashHandle({ what: 'restoreData', userData: own, file: 'own.txt' });
        const p = await privacy();
        check('restore-own-backup-applies-browser-settings', p.prefetchingDisabled === 'controlled_by_this_extension:false' && r.browserSettingsLeft.length === 0 && (await dashHandle({ what: 'userSettings' })).prefetchingDisabled === true, JSON.stringify({ p, r }));
        // Something else took the setting over (here: cleared behind the extension's back): the pane shows it as off again.
        await (await sw()).evaluate(() => chrome.privacy.network.networkPredictionEnabled.clear({ scope: 'regular' }));
        const shown = (await dashHandle({ what: 'userSettings' })).prefetchingDisabled;
        check('browser-setting-not-in-force-reads-as-off', shown === false, String(shown));
    }
    frame = await open('settings.html');
    const matched = await frame.evaluate(names => hybridAdapter.matchLists(names), uboBackup.selectedFilterLists);
    check('ubo-list-names-mapped-to-rulesets', [ 'ublock-filters', 'easylist', 'easyprivacy', 'pgl', 'urlhaus-full', 'ublock-badware', 'chn-0' ].filter(id => existsRuleset(id)).every(id => matched.matched.includes(id)) && matched.unmatched.includes('no-such-list'), JSON.stringify(matched));
    check('theme-setting-applied-to-pages', await frame.evaluate(() => document.documentElement.classList.contains('dark')));
    // The same through the pane's own path: user filters, picker filters and list selection too.
    frame = await open('settings.html');
    await frame.evaluate(data => hybridAdapter.handlers.restoreUserData({ userData: data, file: 'my-ublock-backup.txt' }), { ...uboBackup, hybrid: { userFiltersEnabled: false, pickerFilters: [ [ 'example.com', [ '.picked' ] ] ] } }).catch(() => {});
    await sleep(6000);
    frame = await open('1p-filters.html');
    const uf = await frame.evaluate(() => hybridAdapter.handlers.readUserFilters());
    const picked = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getAllCustomFilters' }));
    check('restore-through-pane-keeps-user-filters-in-one-place', uf.content.includes('restored.other-site.test') && uf.enabled === false && JSON.stringify(picked).includes('.picked'), JSON.stringify({ uf, picked }).slice(0, 300));
    frame = await open('settings.html');
    await frame.evaluate(() => hybridAdapter.handlers.backupUserData().then(() => 0, () => 0));
    await sleep(800);
    await frame.evaluate(() => hybridAdapter.handlers.resetUserData()).catch(() => {});
    await sleep(8000);
    frame = await open('1p-filters.html');
    const ufAfter = await frame.evaluate(() => hybridAdapter.handlers.readUserFilters());
    const pickedAfter = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getAllCustomFilters' }));
    const modeAfter = await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'getDefaultFilteringMode' }));
    const rulesetsAfter = await sw().then(w => w.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets()));
    check('reset-through-pane-covers-filters-lists-and-modes', ufAfter.content === '' && ufAfter.enabled === true && (pickedAfter ?? []).length === 0 && modeAfter === 3 && rulesetsAfter.includes('easylist') && rulesetsAfter.includes('ublock-filters'), JSON.stringify({ ufAfter, pickedAfter, modeAfter, n: rulesetsAfter.length }));
    await dashHandle({ what: 'resetData' });
    const afterReset = await state();
    const p4 = await privacy();
    const menuBack = await (await sw()).evaluate(() => chrome.contextMenus.update('hybrid-blockElement', {}).then(() => true, () => false));
    check('reset-clears-rules-trusted-sites-and-settings', afterReset.text === '' && (await dashHandle({ what: 'getWhitelist' })).whitelist.length === 0 && (await dashHandle({ what: 'userSettings' })).uiTheme === 'auto');
    check('reset-gives-the-browser-settings-back', p4.prefetchingDisabled.startsWith('controllable_by_this_extension:') && p4.hyperlinkAuditingDisabled.startsWith('controllable_by_this_extension:') && menuBack === true, JSON.stringify({ p4, menuBack }));
    check('no-errors-during-the-whole-run', errors.length === 0, errors.join(' | '));

    // Temporary rules must not outlive a reload of the extension (as after an update):
    // the browser keeps dynamic rules, while the record of the session set is gone.
    await dashHandle({ what: 'modifyRuleset', permanent: false, toAdd: '* * 3p-frame block\nno-remote-fonts: dash-site.test true', toRemove: '' });
    const ours = ( ) => sw().then(w => w.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= 5100000 && r.id <= 6999999).length));
    const beforeReload = await ours();
    await sw().then(w => w.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); }));
    await sleep(8000);
    let afterReload = -1;
    for ( let i = 0; i < 20 && afterReload !== 0; i++ ) { try { afterReload = await ours(); } catch { /* worker restarting */ } await sleep(500); }
    check('temporary-rules-do-not-outlive-an-extension-reload', beforeReload > 0 && afterReload === 0, `${beforeReload} -> ${afterReload}`);

    function existsRuleset(id) { return lists.available[id] !== undefined; }
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1400);
} finally {
    if ( context ) { await context.close().catch(() => {}); }
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY hybrid.dashboard: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), lists: report.lists ?? null, userScripts: report.userScripts ?? null, userCosmeticFilterHidden: report.userCosmeticFilterHidden ?? null, error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
