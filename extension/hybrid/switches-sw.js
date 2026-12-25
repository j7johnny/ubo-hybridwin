/*
    uBO Hybrid — per-site switches, the parts that need the service worker.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    - Content scripts: uBO Lite replaces all registered content scripts each
      time it registers its own. It calls the hook below just before doing so
      (one anchored line added to its scripting-manager.js), which lets the
      switches adjust that list: keep cosmetic scripts away from sites with
      "no cosmetic filtering", add the <noscript> helper and the click watcher.
    - "No popups": a tab opened by a page of a site where the switch is on is
      closed, unless it is the link the user just pressed (uBlock Origin's
      rule, see its tab.js).
    - Counts for the popup's badges.
*/

import { MODE_NONE, getFilteringMode, getFilteringModeDetails } from '../js/mode-manager.js';
import { registerUserScripts } from '../js/compiled-filters.js';
import { registerContentScripts } from '../js/scripting-manager.js';
import { dynStore } from './dynrules-sw.js';
import { bump, hostnameOf } from './pagestore-sw.js';
import { closedBySwitch } from './popunder-sw.js';
import { applyPlanToContentScripts, applyPlanToUserScripts, switchFromRuleId } from './switches.js';

const isWeb = url => /^https?:\/\//.test(url ?? '');

// Called by uBO Lite's registerContentScripts() with the directives it is about to register.
globalThis.hybridContentScripts = async toAdd => {
    // Never let a failure here stop uBO Lite from registering its own scripts.
    try {
        const plan = await dynStore.plan();
        const details = await getFilteringModeDetails();
        applyPlanToContentScripts(toAdd, plan, [ ...(details.none ?? []) ]);
        // Popunders (popunder-sw.js): a probe right before uBO Lite's own popup script, with the same data.
        const popups = toAdd.find(d => d.id === 'prevent-popup');
        const at = popups?.js?.indexOf('/js/scripting/prevent-popup.js') ?? -1;
        if ( at !== -1 ) { popups.js.splice(at, 0, '/hybrid/cs/popunder-probe.js'); }
    } catch (e) {
        console.error('[hybrid switches] content scripts left as uBO Lite made them:', e);
    }
    // uBO Lite registers its content scripts after every change of filtering mode,
    // which makes this the place to notice a change in the set of trusted sites.
    // Not awaited: recompiling may itself end in a registration.
    dynStore.trustedMayHaveChanged().catch(e => console.error('[hybrid switches]', e));
};
// Called by uBO Lite's registerUserScripts() with the user scripts it is about to register
// (the cosmetic filters and scriptlets of "My filters" and of imported lists).
// User scripts outlive the browser session, the session rules do not: what they
// were last registered with is remembered where it outlives the session too.
const KEY_USER_SCRIPTS_PLAN = 'hybrid.switches.userScriptsPlan';
const cosmeticPart = plan => JSON.stringify(plan?.['no-cosmetic-filtering'] ?? []);
globalThis.hybridUserScripts = async toAdd => {
    try {
        const plan = await dynStore.plan();
        applyPlanToUserScripts(toAdd, plan);
        await chrome.storage.local.set({ [KEY_USER_SCRIPTS_PLAN]: cosmeticPart(plan) });
    } catch (e) {
        console.error('[hybrid switches] user scripts left as uBO Lite made them:', e);
    }
};
dynStore.onPlanChanged(async plan => {
    await registerContentScripts();
    // The user scripts carry code that can be megabytes: register them again only
    // when the one switch that concerns them is not as it was when they were registered.
    const registeredWith = (await chrome.storage.local.get(KEY_USER_SCRIPTS_PLAN))[KEY_USER_SCRIPTS_PLAN] ?? '[]';
    if ( cosmeticPart(plan) !== registeredWith ) {
        await registerUserScripts().catch(e => console.error('[hybrid switches]', e));
    }
    // Registered scripts only reach documents loaded from now on. The click
    // watcher is also needed in pages that are already open, or the first link
    // pressed after switching "no popups" on would be taken for a popup.
    if ( (plan?.['no-popups'] ?? []).length === 0 ) { return; }
    const { session } = await dynStore.sets();
    for ( const tab of await chrome.tabs.query({}) ) {
        if ( isWeb(tab.url) === false ) { continue; }
        if ( session.switches.evaluateZ('no-popups', hostnameOf(tab.url)) !== true ) { continue; }
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [ '/hybrid/cs/click-watch.js' ] }).catch(( ) => {});
    }
});

// ---- no-popups ---------------------------------------------------------------

const lastClick = new Map();     // opener tabId -> url of the link the user pressed
const candidates = new Map();    // new tabId -> { openerTabId, hostname, t }

const sameURL = (a, b) => {
    // upstream's areDifferentURLs(), negated: compare without the scheme.
    if ( b === undefined || b === '' ) { return false; }
    if ( b.startsWith('about:') ) { return true; }
    const strip = u => { const i = u.indexOf('://'); return i === -1 ? u : u.slice(i); };
    return strip(a) === strip(b);
};

async function judge(tabId, url) {
    const c = candidates.get(tabId);
    if ( c === undefined ) { return; }
    if ( url === '' || url === 'about:blank' ) { return; }      // wait for where it really goes
    candidates.delete(tabId);
    if ( sameURL(url, lastClick.get(c.openerTabId)) ) { return; }
    // A page of a trusted site is not a popup to close (upstream does the same).
    if ( isWeb(url) && await getFilteringMode(hostnameOf(url)) === MODE_NONE ) { return; }
    // Worded as upstream words it in the logger (src/js/tab.js).
    const { session } = await dynStore.sets();
    const filter = session.switches.evaluateZ('no-popups', c.hostname) ? session.switches.toLogData() : { source: 'switch', result: 1, raw: `no-popups: ${c.hostname} true` };
    const told = closedBySwitch(tabId, { url, openerTabId: c.openerTabId, filter }).catch(e => console.error('[hybrid switches]', e));
    await chrome.tabs.remove(tabId).catch(( ) => {});
    bump(c.openerTabId, 'popups');
    await told;
}

chrome.webNavigation.onCreatedNavigationTarget.addListener(async details => {
    const opener = await chrome.tabs.get(details.sourceTabId).catch(( ) => undefined);
    // Only pages of web sites have popups blocked; extension pages and the like do not.
    if ( isWeb(opener?.url) === false ) { return; }
    const hostname = hostnameOf(opener.url);
    if ( hostname === '' ) { return; }
    if ( await getFilteringMode(hostname) === MODE_NONE ) { return; }
    const { session } = await dynStore.sets();
    if ( session.switches.evaluateZ('no-popups', hostname) !== true ) { return; }
    candidates.set(details.tabId, { openerTabId: details.sourceTabId, hostname, t: Date.now() });
    for ( const [ id, c ] of candidates ) { if ( Date.now() - c.t > 15000 ) { candidates.delete(id); } }
    judge(details.tabId, details.url ?? '');
});
chrome.webNavigation.onBeforeNavigate.addListener(details => {
    if ( details.frameId !== 0 || candidates.has(details.tabId) === false ) { return; }
    judge(details.tabId, details.url);
});
chrome.tabs.onRemoved.addListener(tabId => { lastClick.delete(tabId); candidates.delete(tabId); });

chrome.runtime.onMessage.addListener((request, sender) => {
    if ( request?.what !== 'hybrid:switch:click' || sender.id !== chrome.runtime.id || sender.tab === undefined ) { return; }
    if ( typeof request.url === 'string' ) { lastClick.set(sender.tab.id, request.url); }
});

// ---- counts --------------------------------------------------------------------

// Available to unpacked extensions, which is how this build is installed.
chrome.declarativeNetRequest.onRuleMatchedDebug?.addListener(info => {
    if ( info.rule.rulesetId !== '_dynamic' ) { return; }
    if ( switchFromRuleId(info.rule.ruleId) === 'no-large-media' ) { bump(info.request.tabId, 'largeMedia'); }
});

// For automated tests.
globalThis.hybridSwitches = {
    plan: ( ) => dynStore.plan(),
    registered: ( ) => chrome.scripting.getRegisteredContentScripts(),
    userScripts: async ( ) => (await chrome.userScripts.getScripts()).map(s => ({ id: s.id, matches: s.matches, excludeMatches: s.excludeMatches })),
};
