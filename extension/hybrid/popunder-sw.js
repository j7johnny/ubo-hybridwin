/*
    uBO Hybrid — popups and popunders, the part that needs the service worker.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    uBO Lite closes popups from inside the popup's own document, which works
    for a tab a script opened. A popunder is the other way round: the page
    opens itself in a new tab and sends the tab the user was looking at to an
    advertiser. That tab cannot close itself; uBlock Origin closes it from the
    background (src/js/tab.js), and so does this module, on the same condition
    (see popunder.js) and within the same window of ten seconds.

    Nothing is watched beyond what is needed for that: which tab opened which
    (kept in memory for ten seconds), and where the opening tab goes next.
    The feature follows uBO Lite's own setting for popups.

    Popups themselves are closed by uBO Lite. What is added for them here is
    the count on the panel and the entry in the logger: a tab another tab
    opened, in which a popup filter applies, and which is gone a moment later.
*/

import { rulesetConfig } from '../js/config.js';
import { MODE_NONE, getFilteringMode } from '../js/mode-manager.js';
import { bump, domainOf, hostnameOf, loadPSL } from './pagestore-sw.js';
import { popupFilterFromEngine } from './diag-sw.js';
import { logPopup } from './logger-sw.js';
import { popunderMatch } from './popunder.js';

const WINDOW_MS = 10000;                 // upstream: PopupCandidate.launchSelfDestruction()
const isWeb = url => /^https?:\/\//.test(url ?? '');
const CLOSES_WITHIN_MS = 2000;           // a popup uBO Lite closes is gone well within this
const openers = new Map();               // opening tabId -> { newTabId, t }
const opened = new Map();                // new tabId -> { openerTabId, t }
const closing = new Map();               // new tabId -> { url, openerTabId, t }: uBO Lite is about to close it
const closed = [];                       // for the tests: what was closed, and why
const counted = [];                      // for the tests: popups counted

const live = tabId => {
    const c = openers.get(tabId);
    if ( c === undefined ) { return; }
    if ( Date.now() - c.t <= WINDOW_MS ) { return c; }
    openers.delete(tabId);
};

let data;
async function filtersInForce() {
    data ??= await fetch(chrome.runtime.getURL('hybrid/popunder.json')).then(r => r.json()).catch(( ) => ({ lists: {} }));
    const out = [];
    for ( const id of await chrome.declarativeNetRequest.getEnabledRulesets() ) {
        if ( Array.isArray(data.lists[id]) ) { out.push(...data.lists[id]); }
    }
    return out;
}

// The new tab is where the user is now: the site it shows is the context.
async function siteOf(candidate) {
    const tab = await chrome.tabs.get(candidate.newTabId).catch(( ) => undefined);
    const url = tab?.url || tab?.pendingUrl || '';
    if ( isWeb(url) === false ) { return; }
    const hostname = hostnameOf(url);
    // Nothing is closed for a site with no filtering (upstream: isTrustedSite).
    if ( hostname === '' || await getFilteringMode(hostname) === MODE_NONE ) { return; }
    return hostname;
}

// As upstream's entry for a popunder: the address the old tab was sent to, in
// the tab that stays.
async function close(tabId, candidate, why, url, raw) {
    openers.delete(tabId);
    const stays = await chrome.tabs.get(candidate.newTabId).catch(( ) => undefined);
    const tabUrl = stays?.url || stays?.pendingUrl || '';
    const logged = logPopup({ type: 'popunder', url, tabId: candidate.newTabId, tabUrl, raw });
    closed.push({ why, logged, at: Date.now() });
    if ( closed.length > 20 ) { closed.shift(); }
    await chrome.tabs.remove(tabId).catch(( ) => {});
}

chrome.webNavigation.onCreatedNavigationTarget.addListener(details => {
    if ( details.sourceTabId < 0 ) { return; }
    const t = Date.now();
    openers.set(details.sourceTabId, { newTabId: details.tabId, t });
    opened.set(details.tabId, { openerTabId: details.sourceTabId, t });
    for ( const [ id, o ] of opened ) { if ( t - o.t > WINDOW_MS ) { opened.delete(id); } }
});

// The opening tab goes somewhere within the window: is that a `popunder` filter's case?
chrome.webNavigation.onCommitted.addListener(async details => {
    if ( details.frameId !== 0 || details.documentLifecycle === 'prerender' ) { return; }
    const candidate = live(details.tabId);
    if ( candidate === undefined || isWeb(details.url) === false ) { return; }
    if ( rulesetConfig.popupBlockMode !== true ) { return; }
    const target = hostnameOf(details.url);
    if ( target === '' || await getFilteringMode(target) === MODE_NONE ) { return; }
    const site = await siteOf(candidate);
    if ( site === undefined ) { return; }
    const filters = await filtersInForce();
    if ( filters.length === 0 ) { return; }
    await loadPSL();
    const match = popunderMatch(filters, { hostname: site, domain: domainOf(site) }, { hostname: target, domain: domainOf(target) });
    if ( match?.allow === false && live(details.tabId) === candidate ) { await close(details.tabId, candidate, 'popunder filter', details.url, match.raw); }
});

// A popup filter applies to a top-level document (cs/popunder-probe.js).
chrome.runtime.onMessage.addListener((request, sender) => {
    if ( request?.what !== 'hybrid:popup:filterMatch' || sender.id !== chrome.runtime.id ) { return; }
    if ( sender.tab === undefined || sender.frameId !== 0 ) { return; }
    const tabId = sender.tab.id;
    const url = sender.url ?? sender.tab.url ?? '';
    // Another tab just opened this one: uBO Lite's script, next in the same
    // document, closes it. Counted once it is really gone.
    const o = opened.get(tabId);
    if ( o !== undefined && Date.now() - o.t <= WINDOW_MS ) { closing.set(tabId, { url, openerTabId: o.openerTabId, t: Date.now() }); }
});

chrome.tabs.onRemoved.addListener(tabId => {
    openers.delete(tabId);
    opened.delete(tabId);
    for ( const [ id, c ] of openers ) { if ( c.newTabId === tabId ) { openers.delete(id); } }
    const c = closing.get(tabId);
    if ( c === undefined ) { return; }
    closing.delete(tabId);
    if ( Date.now() - c.t > CLOSES_WITHIN_MS ) { return; }
    (async ( ) => {
        const opener = await chrome.tabs.get(c.openerTabId).catch(( ) => undefined);
        if ( opener === undefined ) { return; }
        bump(c.openerTabId, 'popups');
        await loadPSL();
        const logged = logPopup({ type: 'popup', url: c.url, tabId: c.openerTabId, tabUrl: opener.url ?? '', raw: popupFilterFromEngine(c.url, opener.url ?? '', 'popup') ?? `[popup filter for ${hostnameOf(c.url)}]` });
        counted.push({ logged, at: Date.now() });
        if ( counted.length > 20 ) { counted.shift(); }
    })().catch(e => console.error('[hybrid popup]', e));
});

// The "no popups" switch closes a new tab itself (switches-sw.js): that one is
// its to count, and its entry in the logger names the switch.
export async function closedBySwitch(tabId, { url, openerTabId, filter }) {
    closing.delete(tabId);
    opened.delete(tabId);
    const opener = await chrome.tabs.get(openerTabId).catch(( ) => undefined);
    if ( opener === undefined ) { return; }
    await loadPSL();
    logPopup({ type: 'popup', url, tabId: openerTabId, tabUrl: opener.url ?? '', filter });
}

// For automated tests.
globalThis.hybridPopunder = { state: ( ) => ({ openers: openers.size, closed: closed.slice(), counted: counted.slice() }), filtersInForce };
