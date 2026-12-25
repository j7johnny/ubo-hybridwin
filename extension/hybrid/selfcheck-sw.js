/*
    uBO Hybrid — self-check: what can be verified from inside the browser the
    extension is installed in, without loading any page and without contacting
    any server.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Three kinds of checks:
    - what the browser grants (permissions, site access, user scripts);
    - what is installed (rulesets, rules of each kind, scripts, companion);
    - whether filtering decides as expected: the browser is asked which rule
      would apply to a set of made-up requests ("testMatchOutcome", available
      to an extension loaded unpacked), and the answers are compared with what
      uBlock Origin's own engine says about the same requests. A firewall rule
      and a per-site switch are also set for a hostname that cannot exist
      (".invalid"), looked for, and removed again — in the session's rules
      only, never in the saved ones.

    The report holds no address of a visited page, no rule the user wrote and
    no hostname from the user's settings: counts and versions only.
*/

import { getDefaultFilteringMode } from '../js/mode-manager.js';
import { MENU_PICKER } from './commands-sw.js';
import { shadowVerdicts } from './diag-sw.js';
import { DYNAMIC_ID_BASE } from './dynrules.js';
import { TRUSTED_ALLOW_ID, dynStore } from './dynrules-sw.js';
import { browserSettingsState } from './privacy-sw.js';
import { getUboSettings } from './settings-sw.js';
import { SWITCH_ID_BASE, SWITCH_ID_END } from './switches.js';
import { URL_ID_BASE, URL_ID_END } from './urlrules.js';

const dnr = chrome.declarativeNetRequest;
// Two sites that cannot exist, and that are third parties to each other.
const HOST_A = 'selfcheck.hybrid-a.invalid';
const HOST_B = 'selfcheck.hybrid-b.invalid';
const FROM = `https://${HOST_A}`;

// Made-up requests: well-known advertising and measurement addresses, and a few
// that no list should stop. None of them is fetched.
const SAMPLES = [
    [ 'script', 'https://googleads.g.doubleclick.net/pagead/ads?client=ca-pub-1' ],
    [ 'script', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js' ],
    [ 'script', 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js' ],
    [ 'script', 'https://www.googletagservices.com/tag/js/gpt.js' ],
    [ 'script', 'https://www.google-analytics.com/analytics.js' ],
    [ 'script', 'https://www.googletagmanager.com/gtm.js?id=GTM-0000' ],
    [ 'script', 'https://connect.facebook.net/en_US/fbevents.js' ],
    [ 'script', 'https://static.ads-twitter.com/uwt.js' ],
    [ 'script', 'https://bat.bing.com/bat.js' ],
    [ 'script', 'https://cdn.taboola.com/libtrc/site/loader.js' ],
    [ 'script', 'https://widgets.outbrain.com/outbrain.js' ],
    [ 'script', 'https://c.amazon-adsystem.com/aax2/apstag.js' ],
    [ 'script', 'https://sb.scorecardresearch.com/beacon.js' ],
    [ 'script', 'https://static.hotjar.com/c/hotjar-1.js' ],
    [ 'script', 'https://mc.yandex.ru/metrika/tag.js' ],
    [ 'script', 'https://cdn.segment.com/analytics.js/v1/x/analytics.min.js' ],
    [ 'xmlhttprequest', 'https://ib.adnxs.com/ut/v3/prebid' ],
    [ 'xmlhttprequest', 'https://www.google-analytics.com/g/collect?v=2' ],
    [ 'image', 'https://www.facebook.com/tr?id=1&ev=PageView' ],
    [ 'image', 'https://stats.g.doubleclick.net/r/collect?v=1' ],
    [ 'image', `https://${HOST_B}/ads/banner-728x90.png` ],
    [ 'sub_frame', 'https://ad.doubleclick.net/ddm/adi/x' ],
    [ 'sub_frame', 'https://tpc.googlesyndication.com/safeframe/1-0-40/html/container.html' ],
    [ 'ping', 'https://www.google-analytics.com/collect' ],
    [ 'script', `https://${HOST_B}/app.js` ],
    [ 'stylesheet', `https://${HOST_B}/style.css` ],
    [ 'image', `https://${HOST_B}/photo.jpg` ],
    [ 'font', 'https://fonts.gstatic.com/s/roboto/v30/roboto.woff2' ],
    [ 'script', 'https://cdn.jsdelivr.net/npm/vue@3/dist/vue.global.js' ],
    [ 'xmlhttprequest', `https://api.${HOST_B}/v1/items` ],
    [ 'media', `https://${HOST_B}/clip.mp4` ],
    [ 'main_frame', `https://${HOST_B}/` ],
].map(([ type, url ]) => ({ type, url, initiator: FROM }));

const BLOCKING = new Set([ 'block', 'redirect' ]);
const text = e => String(e?.message ?? e).slice(0, 300);

// The rule the browser would apply, with its action.
function ruleLookup() {
    const files = new Map();
    let dynamic, session;
    const paths = new Map(chrome.runtime.getManifest().declarative_net_request.rule_resources.map(r => [ r.id, r.path ]));
    return async ({ ruleId, rulesetId }) => {
        let rules;
        if ( rulesetId === '_dynamic' ) {
            rules = dynamic ??= await dnr.getDynamicRules();
        } else if ( rulesetId === '_session' ) {
            rules = session ??= await dnr.getSessionRules();
        } else {
            if ( files.has(rulesetId) === false ) {
                const path = paths.get(rulesetId);
                files.set(rulesetId, path === undefined ? [] : await fetch(chrome.runtime.getURL(path.replace(/^\//, ''))).then(r => r.json()).catch(( ) => []));
            }
            rules = files.get(rulesetId);
        }
        return rules.find(r => r.id === ruleId);
    };
}

async function outcome(request, lookup) {
    const query = { url: request.url, type: request.type };
    if ( request.type !== 'main_frame' ) { query.initiator = request.initiator; }
    const { matchedRules = [] } = await dnr.testMatchOutcome(query);
    const rules = [];
    for ( const m of matchedRules ) {
        const rule = await lookup(m);
        rules.push({ rulesetId: m.rulesetId, ruleId: m.ruleId, action: rule?.action?.type ?? 'unknown' });
    }
    return { blocked: rules.some(r => BLOCKING.has(r.action)), rules };
}

const cleanUp = ( ) => dynStore.edit(({ session }) => {
    session.firewall.unsetCell(HOST_A, HOST_B, '*');
    session.switches.toggle('no-remote-fonts', HOST_A, 0);
});

async function run() {
    const t0 = Date.now();
    const checks = [];
    const add = (id, state, detail) => { checks.push({ id, state, detail }); };
    // A check that throws is reported as failed; the others still run.
    const attempt = async (id, fn) => {
        try { await fn(); } catch (e) { add(id, 'fail', { error: text(e) }); }
    };
    const manifest = chrome.runtime.getManifest();

    // ---- what the browser grants ---------------------------------------------------
    let unpacked = false;
    await attempt('install', async ( ) => {
        const self = await chrome.management.getSelf();
        unpacked = self.installType === 'development';
        add('install', 'info', { version: manifest.version, installType: self.installType, userAgent: navigator.userAgent });
    });
    await attempt('permissions', async ( ) => {
        const granted = new Set((await chrome.permissions.getAll()).permissions ?? []);
        const missing = manifest.permissions.filter(p => granted.has(p) === false);
        add('permissions', missing.length === 0 ? 'pass' : 'fail', { asked: manifest.permissions.length, missing });
    });
    await attempt('site-access', async ( ) => {
        const all = await chrome.permissions.contains({ origins: [ '<all_urls>' ] });
        add('site-access', all ? 'pass' : 'fail', { allSites: all });
    });
    let userScripts = false;
    await attempt('user-scripts', async ( ) => {
        let count = null;
        if ( chrome.userScripts !== undefined ) {
            try { count = (await chrome.userScripts.getScripts()).length; userScripts = true; } catch { }
        }
        add('user-scripts', userScripts ? 'pass' : 'fail', { available: userScripts, registered: count });
    });
    await attempt('incognito', async ( ) => {
        add('incognito', 'info', { allowed: await chrome.extension.isAllowedIncognitoAccess() });
    });

    // ---- what is installed ----------------------------------------------------------
    let mode = null;
    await attempt('filtering-mode', async ( ) => {
        mode = await getDefaultFilteringMode();
        add('filtering-mode', mode === 0 ? 'fail' : 'info', { default: mode });
    });
    await attempt('rulesets', async ( ) => {
        const enabled = await dnr.getEnabledRulesets();
        add('rulesets', enabled.length !== 0 ? 'pass' : 'fail', {
            enabled: enabled.length, of: manifest.declarative_net_request.rule_resources.length,
            ids: enabled, staticRulesLeft: await dnr.getAvailableStaticRuleCount(),
        });
    });
    await attempt('dynamic-rules', async ( ) => {
        const rules = await dnr.getDynamicRules();
        const session = await dnr.getSessionRules();
        const by = { uboLite: 0, switches: 0, firewall: 0, urlRules: 0, entity: 0, trusted: 0, myFilters: 0 };
        for ( const { id } of rules ) {
            if ( id < 5000000 ) { by.uboLite += 1; }
            else if ( id === TRUSTED_ALLOW_ID ) { by.trusted += 1; }
            else if ( id >= SWITCH_ID_BASE && id <= SWITCH_ID_END ) { by.switches += 1; }
            else if ( id >= URL_ID_BASE && id <= URL_ID_END ) { by.urlRules += 1; }
            else if ( id >= DYNAMIC_ID_BASE && id < URL_ID_BASE ) { by.firewall += 1; }
            else if ( id >= 7000000 && id < 8000000 ) { by.entity += 1; }
            else if ( id >= 8000000 && id < 9000000 ) { by.trusted += 1; }
            else { by.myFilters += 1; }
        }
        const limit = dnr.MAX_NUMBER_OF_DYNAMIC_RULES ?? 30000;
        add('dynamic-rules', rules.length < limit * 0.9 ? 'pass' : 'fail', { total: rules.length, limit, session: session.length, ...by });
    });
    await attempt('content-scripts', async ( ) => {
        const registered = await chrome.scripting.getRegisteredContentScripts();
        add('content-scripts', registered.length !== 0 || mode === 0 || mode === 1 ? 'pass' : 'fail', { registered: registered.length });
    });
    await attempt('my-rules', async ( ) => {
        const s = await dynStore.getState();
        const lines = t => t.split('\n').filter(l => l.trim() !== '').length;
        add('my-rules', 'info', { savedLines: lines(s.text), sessionLines: lines(s.sessionText), sessionDiffers: s.sessionDiffers, installedRules: s.installedRules });
    });
    await attempt('context-menu', async ( ) => {
        const enabled = (await getUboSettings()).contextMenuEnabled !== false;
        if ( enabled === false ) { return add('context-menu', 'info', { enabledInSettings: false }); }
        const present = await chrome.contextMenus.update(MENU_PICKER, {}).then(( ) => true, ( ) => false);
        add('context-menu', present ? 'pass' : 'fail', { enabledInSettings: true, present });
    });
    await attempt('shortcuts', async ( ) => {
        const all = await chrome.commands.getAll();
        add('shortcuts', 'info', { commands: all.length, assigned: all.filter(c => c.shortcut !== '').map(c => c.name) });
    });
    await attempt('browser-settings', async ( ) => {
        const s = await browserSettingsState();
        const wanted = await getUboSettings();
        const inForce = p => p?.levelOfControl === 'controlled_by_this_extension' && p.value === false;
        const asked = Object.keys(s).filter(name => wanted[name] === true);
        const notInForce = asked.filter(name => inForce(s[name]) === false);
        add('browser-settings', notInForce.length === 0 ? 'info' : 'fail', { asked, notInForce, control: Object.fromEntries(Object.entries(s).map(([ k, v ]) => [ k, v?.levelOfControl ?? null ])) });
    });
    await attempt('storage', async ( ) => {
        add('storage', 'info', { localBytes: await chrome.storage.local.getBytesInUse(null), sessionBytes: await chrome.storage.session.getBytesInUse(null) });
    });
    await attempt('companion', async ( ) => {
        const st = await globalThis.hybridCompanion.getState();
        const detail = {
            status: st.status, enabled: st.settings?.enabled, autoCheck: st.settings?.autoCheck,
            companionVersion: st.hello?.companionVersion, packageVersion: st.hello?.packageVersion,
            folderExtensionVersion: st.hello?.extensionVersion, runningExtensionVersion: manifest.version,
            updateAvailable: st.update?.available === true, latest: st.update?.latest, checkedAt: st.update?.checkedAt,
            error: st.error ? text(st.error) : undefined,
        };
        const state = st.status === 'disabled' ? 'info'
            : st.status !== 'connected' ? 'fail'
            : detail.folderExtensionVersion && detail.folderExtensionVersion !== manifest.version ? 'fail'
            : 'pass';
        add('companion', state, detail);
    });

    // ---- whether filtering decides as expected -------------------------------------
    if ( typeof dnr.testMatchOutcome !== 'function' || unpacked === false ) {
        add('static-filtering', 'info', { skipped: 'the browser offers this only to an extension loaded unpacked' });
        add('firewall-round-trip', 'info', { skipped: true });
        add('switch-round-trip', 'info', { skipped: true });
    } else {
        const lookup = ruleLookup();
        await attempt('static-filtering', async ( ) => {
            const browser = [];
            for ( const s of SAMPLES ) { browser.push(await outcome(s, lookup)); }
            const { verdicts, engine } = await shadowVerdicts(SAMPLES);
            let agree = 0, engineBlocks = 0, browserBlocks = 0;
            const differ = [];
            SAMPLES.forEach((s, i) => {
                const wants = verdicts[i].verdict === 1;
                if ( wants ) { engineBlocks += 1; }
                if ( browser[i].blocked ) { browserBlocks += 1; }
                if ( wants === browser[i].blocked ) { agree += 1; return; }
                differ.push({ type: s.type, url: s.url, engine: wants ? 'block' : 'allow', filter: verdicts[i].filter, browser: browser[i].rules });
            });
            const state = engineBlocks !== 0 && browserBlocks === 0 ? 'fail' : differ.length === 0 ? 'pass' : 'info';
            add('static-filtering', mode === 0 ? 'info' : state, {
                samples: SAMPLES.length, agree, engineBlocks, browserBlocks, differ,
                engine: { source: engine.source, filters: engine.filterCount, loadMs: engine.initMs, rulesets: engine.rulesets?.length },
            });
        });
        await attempt('firewall-round-trip', async ( ) => {
            const probe = { type: 'script', url: `https://${HOST_B}/probe.js`, initiator: FROM };
            await cleanUp();
            try {
                const before = await outcome(probe, lookup);
                // The user's own rules may already stop it (a global rule, for instance): then there is nothing to tell apart.
                if ( before.blocked ) { return add('firewall-round-trip', 'info', { skipped: 'already blocked by the rules in force', by: before.rules }); }
                await dynStore.edit(({ session }) => { session.firewall.setCell(HOST_A, HOST_B, '*', 1); });
                const during = await outcome(probe, ruleLookup());
                await dynStore.edit(({ session }) => { session.firewall.unsetCell(HOST_A, HOST_B, '*'); });
                const after = await outcome(probe, ruleLookup());
                const mine = during.rules.some(r => r.rulesetId === '_dynamic' && r.ruleId >= DYNAMIC_ID_BASE && r.ruleId < URL_ID_BASE && r.action === 'block');
                add('firewall-round-trip', before.blocked === false && mine && after.blocked === false ? 'pass' : 'fail', { before: before.blocked, during: during.rules, after: after.blocked });
            } finally {
                await cleanUp();
            }
        });
        await attempt('switch-round-trip', async ( ) => {
            const probe = { type: 'font', url: `https://${HOST_B}/probe.woff2`, initiator: FROM };
            try {
                const before = await outcome(probe, ruleLookup());
                if ( before.blocked ) { return add('switch-round-trip', 'info', { skipped: 'already blocked by the rules in force', by: before.rules }); }
                await dynStore.edit(({ session }) => { session.switches.toggleZ('no-remote-fonts', HOST_A, false, true); });
                const during = await outcome(probe, ruleLookup());
                await dynStore.edit(({ session }) => { session.switches.toggle('no-remote-fonts', HOST_A, 0); });
                const after = await outcome(probe, ruleLookup());
                const mine = during.rules.some(r => r.rulesetId === '_dynamic' && r.ruleId >= SWITCH_ID_BASE && r.ruleId <= SWITCH_ID_END && r.action === 'block');
                add('switch-round-trip', before.blocked === false && mine && after.blocked === false ? 'pass' : 'fail', { before: before.blocked, during: during.rules, after: after.blocked });
            } finally {
                await cleanUp();
            }
        });
    }

    const count = state => checks.filter(c => c.state === state).length;
    return {
        kind: 'hybrid-selfcheck', schema: 1,
        at: new Date().toISOString(), tookMs: Date.now() - t0,
        extension: { name: manifest.name, version: manifest.version },
        note: 'Counts and versions only: no address of a visited page, no rule or hostname from the user\'s settings. Nothing was fetched and no page was opened.',
        summary: { pass: count('pass'), fail: count('fail'), info: count('info') },
        checks,
    };
}

// One run at a time.
let running = null;
const selfCheck = ( ) => running ??= run().finally(( ) => { running = null; });

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:selfcheck:run' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    selfCheck().then(callback, e => callback({ error: text(e) }));
    return true;
});

// For automated tests driving the service worker directly.
globalThis.hybridSelfCheck = { run: selfCheck, samples: SAMPLES.length };
