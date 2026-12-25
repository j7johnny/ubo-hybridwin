// HYB-POPUP-01: uBlock Origin's popup panel running on Hybrid's backend.
// Drives the real panel page (opened in a tab with ?tabId=, as uBO supports)
// against the fixture page: counts, power button, firewall pane, saving and
// reverting rules, and that the rules are really enforced by the browser.
// Usage: node tests/hybrid/popup.mjs [--ext <dir>] --out <json>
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
const url = id => spec.cases.find(c => c.id === id).url;
const THIRD_PARTY_SCRIPT = url('NET-014');   // allowed by the lists
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => {
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 400) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 400)}`}`);
};
const report = { test: 'HYB-POPUP-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 270000).unref();

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls);
const profile = `${root}/.profiles/popup`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const page = await context.newPage();
    const visit = async ( ) => { fixture.take(); await page.goto(spec.page, { waitUntil: 'load' }).catch(() => {}); await sleep(1500); return new Set(fixture.take()); };
    let seen = await visit();
    const tabId = await (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, spec.page);
    const data = async ( ) => (await sw()).evaluate(t => hybridPopup.getData(t), tabId);
    const dynRules = async ( ) => (await sw()).evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= 5100000 && r.id <= 6999999).length);

    check('toolbar-opens-ubo-panel', await (await sw()).evaluate(() => chrome.action.getPopup({})).then(p => p.endsWith('/hybrid/ubo/popup-fenix.html')));

    const panel = await context.newPage();
    const errors = [];
    panel.on('pageerror', e => errors.push(String(e)));
    panel.on('console', m => { if ( m.type() === 'error' ) { errors.push(m.text()); } });
    const openPanel = async ( ) => { await panel.goto(`chrome-extension://${l.extensionId}/hybrid/ubo/popup-fenix.html?tabId=${tabId}`); await panel.waitForSelector('#switch'); await sleep(1200); };
    await openPanel();
    const d0 = await data();
    check('panel-loads-without-errors', errors.length === 0, errors.join(' | '));
    check('page-counts-observed', d0.pageCounts.blocked.any > 0 && d0.pageCounts.allowed.any > 0 && d0.pageHostname === 'fixture-site.test', JSON.stringify(d0.pageCounts));
    const statsText = await panel.evaluate(() => document.querySelector('#basicStats').innerText.replace(/\s+/g, ' '));
    check('panel-shows-blocked-count', statsText.includes(String(d0.pageCounts.blocked.any)), statsText);
    const hosts = Object.keys(d0.hostnameDict);
    check('domains-listed-with-counts', hosts.includes('doubleclick.net') && d0.hostnameDict['securepubads.g.doubleclick.net']?.domain === 'doubleclick.net' && d0.hostnameDict['securepubads.g.doubleclick.net'].counts.blocked.any > 0 && hosts.includes('fixture-site.test'), hosts.join(',').slice(0, 300));
    check('blocked-requests-agree-with-fixture', seen.has(url('NET-003')) === false && seen.has(THIRD_PARTY_SCRIPT));
    check('hybrid-mode-control-present', await panel.evaluate(() => document.querySelector('#hybridMode select')?.value) === String(d0.hybridMode), `mode=${d0.hybridMode}`);
    // The number on the "no cosmetic filtering" switch: what the cosmetic filters match
    // in the page, counted when the pointer comes over the switch (as upstream).
    {
        const inPage = await page.evaluate(() => [ ...document.querySelectorAll('body *') ].filter(e => getComputedStyle(e).display === 'none' && e.matches('script, style, noscript, link, meta, title, template') === false && e.parentElement.closest('[hidden]') === null && getComputedStyle(e.parentElement).display !== 'none').length);
        const counted = await (await sw()).evaluate(t => hybridPopup.handle({ what: 'getHiddenElementCount', tabId: t }), tabId);
        await panel.hover('#no-cosmetic-filtering').catch(() => {});
        await panel.waitForFunction(() => /^\d+$/.test(document.querySelector('#no-cosmetic-filtering .fa-icon-badge')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
        const badge = await panel.evaluate(() => document.querySelector('#no-cosmetic-filtering .fa-icon-badge')?.textContent);
        report.hiddenElements = { counted, inPage, badge };
        check('hidden-element-count-on-the-cosmetic-switch', counted >= 1 && counted <= inPage && badge === String(counted), JSON.stringify(report.hiddenElements));
        await panel.mouse.move(2, 2);
        // What is remembered for the count does not pile up as the tab goes from page to page.
        const sizeOf = async ( ) => (await sw()).evaluate(t => hybridCosmeticCount.state()[t], tabId);
        const s1 = await sizeOf();
        for ( let i = 0; i < 4; i++ ) { await visit(); }
        const s2 = await sizeOf();
        report.hiddenElements.kept = { s1, s2 };
        check('sheets-of-earlier-documents-are-forgotten', s1 !== undefined && s2 !== undefined && s2.docs <= s1.docs && s2.size <= s1.size * 1.2 && s2.over === false, JSON.stringify({ s1, s2 }));
    }

    // Firewall: block third-party scripts on this site, through the panel itself.
    await panel.click('#moreButton').catch(() => {});
    const cell = '#firewall > div[data-des="*"][data-type="3p-script"] > span[data-src="."]';
    await panel.waitForSelector(cell, { state: 'visible', timeout: 8000 }).catch(() => {});
    const rows = await panel.evaluate(() => document.querySelectorAll('#firewall > div[data-des]').length);
    check('firewall-pane-has-type-and-domain-rows', rows >= 7 + 3, `rows=${rows}`);
    await panel.hover(cell);
    await panel.click('#actionSelector #dynaBlock', { timeout: 8000 });
    await sleep(1500);
    const d1 = await data();
    check('click-in-matrix-creates-session-rule', / 1$/.test(d1.firewallRules['. * 3p-script'] ?? '') && d1.matrixIsDirty === true && await dynRules() > 0, JSON.stringify(d1.firewallRules));
    seen = await visit();
    check('rule-is-enforced-by-the-browser', seen.has(THIRD_PARTY_SCRIPT) === false && seen.has(spec.page));
    const st1 = await (await sw()).evaluate(() => hybridDyn.getState());
    check('session-rule-not-yet-permanent', st1.sessionDiffers === true && st1.text === '', JSON.stringify(st1).slice(0, 200));

    // Save (the padlock), then a temporary change and revert (the eraser).
    await openPanel();
    await panel.click('#saveRules', { timeout: 8000 });
    await sleep(1200);
    const st2 = await (await sw()).evaluate(() => hybridDyn.getState());
    check('padlock-makes-it-permanent', st2.sessionDiffers === false && /fixture-site\.test \* 3p-script block/.test(st2.text), st2.text);
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'toggleFirewallRule', tabId: t, srcHostname: 'fixture-site.test', desHostname: '*', requestType: '3p-frame', action: 1, persist: false }), tabId);
    await openPanel();
    check('temporary-change-marks-matrix-dirty', (await data()).matrixIsDirty === true);
    await panel.click('#revertRules', { timeout: 8000 });
    await sleep(1200);
    const d3 = await data();
    check('eraser-reverts-to-saved-rules', d3.matrixIsDirty === false && d3.firewallRules['. * 3p-frame'] === undefined && / 1$/.test(d3.firewallRules['. * 3p-script'] ?? ''), JSON.stringify(d3.firewallRules));
    // Settings page shows the same permanent rules; clearing them there clears enforcement.
    await (await sw()).evaluate(() => hybridDyn.setRules(''));
    seen = await visit();
    check('clearing-rules-restores-default', seen.has(THIRD_PARTY_SCRIPT) && await dynRules() === 0);

    // Power button.
    await openPanel();
    await panel.click('#switch');
    await sleep(2500);
    const off = await data();
    check('power-button-switches-filtering-off', off.hybridMode === 0 && off.isTrustedSite === true, `mode=${off.hybridMode}`);
    // uBO Lite's own rule for trusted sites can lose a race on a request made very early
    // in a page load; this build's rule for trusted sites does not (HYB-TRUST-01 measures
    // it over many visits). Three visits here, and all three must be untouched.
    let passedThrough = 0;
    for ( let i = 0; i < 3; i++ ) { seen = await visit(); if ( seen.has(url('NET-003')) ) { passedThrough += 1; } }
    report.trustedSiteVisits = `${passedThrough}/3`;
    check('nothing-blocked-while-off', passedThrough === 3, report.trustedSiteVisits);
    await openPanel();
    check('panel-shows-off-state', await panel.evaluate(() => document.body.classList.contains('off')));
    await panel.click('#switch');
    await sleep(2500);
    const on = await data();
    check('power-button-restores-previous-mode', on.hybridMode === d0.hybridMode, `mode=${on.hybridMode}`);
    seen = await visit();
    check('blocking-again-after-power-on', seen.has(url('NET-003')) === false);

    // Mode control and the choice of popup.
    await openPanel();
    await panel.selectOption('#hybridMode select', '1');
    await sleep(2500);
    check('mode-control-changes-mode', (await data()).hybridMode === 1);
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'toggleTrustedStatus', url: 'https://fixture-site.test/', state: false }), tabId);
    const lite = await (await sw()).evaluate(async () => { await hybridPopup.setPopupChoice('lite'); return chrome.action.getPopup({}); });
    const back = await (await sw()).evaluate(async () => { await hybridPopup.setPopupChoice('ubo'); return chrome.action.getPopup({}); });
    check('popup-choice-switches-between-panels', lite.endsWith('/popup.html') && lite.includes('/hybrid/') === false && back.endsWith('/hybrid/ubo/popup-fenix.html'), `${lite} ${back}`);
    check('no-errors-during-the-whole-run', errors.length === 0, errors.join(' | '));

    // The panel as a real toolbar popup (the checks above drive it in a tab).
    // Only in a headed browser: a headless one does not size popups to their content.
    if ( process.env.HEADED === '1' ) {
        await page.bringToFront();
        const opened = await (await sw()).evaluate(() => chrome.action.openPopup().then(() => 'opened', e => `error: ${e.message}`));
        await sleep(3500);
        const cdp = await context.browser().newBrowserCDPSession();
        const target = (await cdp.send('Target.getTargets')).targetInfos.find(t => t.url.includes('/hybrid/ubo/popup-fenix.html') && t.url.includes('tabId=') === false);
        let m = null;
        if ( target ) {
            const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
            m = await new Promise(resolvePopup => {
                cdp.on('Target.receivedMessageFromTarget', ev => { const msg = JSON.parse(ev.message); if ( msg.id === 77 ) { resolvePopup(JSON.parse(msg.result?.result?.value ?? 'null')); } });
                cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 77, method: 'Runtime.evaluate', params: { returnByValue: true, expression: `JSON.stringify({ w: innerWidth, h: innerHeight, docW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight, switches: [ ...document.querySelectorAll('#extraTools .hnSwitch') ].filter(e => e.offsetParent !== null).length, mode: document.querySelector('#hybridModeSelect')?.value ?? null, host: (document.querySelector('#hostname')?.textContent ?? '').replace(/\\u00ad/g, '') })` } }) }).catch(() => resolvePopup(null));
                setTimeout(() => resolvePopup(null), 6000);
            });
        }
        report.realPopup = { opened, ...m };
        check('real-popup-fits-its-window', m !== null && m.docH <= m.h + 1 && m.docW <= m.w + 1 && m.switches === 5 && m.host === 'fixture-site.test' && m.mode === '3', JSON.stringify(report.realPopup));
    } else {
        report.realPopup = 'not checked (headless)';
    }
    // A page that was loaded before the background script (re)started has no
    // record of its style sheets: the count is "unknown" (-1, shown as "?"), not zero.
    {
        await page.bringToFront();
        await visit();
        const tid = await (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, spec.page);
        // A page's message starts the background script and keeps it for 30 seconds:
        // only a page older than that can have had its sheets go to an earlier run.
        await sleep(27000);
        const cdp = await context.browser().newBrowserCDPSession();
        const { targetInfos } = await cdp.send('Target.getTargets');
        const worker = targetInfos.find(t => t.type === 'service_worker' && t.url.includes(l.extensionId ?? 'chrome-extension://'));
        const closed = worker ? await cdp.send('Target.closeTarget', { targetId: worker.targetId }).then(r => r.success !== false, e => String(e).slice(0, 100)) : 'no target';
        await cdp.detach().catch(() => {});
        await sleep(1500);
        const after = await (await sw()).evaluate(async t => ({ recorded: hybridCosmeticCount.state()[t] !== undefined, count: await hybridCosmeticCount.count(t) }), tid).catch(e => ({ error: String(e).slice(0, 200) }));
        report.hiddenElementsAfterRestart = { closed, ...after };
        check('hidden-element-count-unknown-after-a-restart', after.recorded === false && after.count === -1, JSON.stringify(report.hiddenElementsAfterRestart));
    }

} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1200);
} finally {
    if ( context ) { await context.close().catch(() => {}); }
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY hybrid.popup: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, realPopup: report.realPopup, trustedSiteVisits: report.trustedSiteVisits, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
