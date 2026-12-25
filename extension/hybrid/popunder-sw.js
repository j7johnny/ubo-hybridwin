/*
    uBO Hybrid — popunders, the part that needs the service worker.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    uBO Lite closes popups from inside the popup's own document, which works
    for a tab a script opened. A popunder is the other way round: the page
    opens itself in a new tab and sends the tab the user was looking at to an
    advertiser. That tab cannot close itself; uBlock Origin closes it from the
    background (src/js/tab.js), and so does this module, with the same two
    conditions (see popunder.js) and the same window of ten seconds.

    Nothing is watched beyond what is needed for that: which tab opened which
    (kept in memory for ten seconds), and where the opening tab goes next.
    The feature follows uBO Lite's own setting for popups.
*/

import { rulesetConfig } from '../js/config.js';
import { MODE_NONE, getFilteringMode } from '../js/mode-manager.js';
import { domainOf, hostnameOf, loadPSL } from './pagestore-sw.js';
import { popunderVerdict } from './popunder.js';

const WINDOW_MS = 10000;                 // upstream: PopupCandidate.launchSelfDestruction()
const isWeb = url => /^https?:\/\//.test(url ?? '');
const openers = new Map();               // opening tabId -> { newTabId, t }
const closed = [];                       // for the tests: what was closed, and why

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

async function close(tabId, candidate, why) {
    openers.delete(tabId);
    closed.push({ why, at: Date.now() });
    if ( closed.length > 20 ) { closed.shift(); }
    await chrome.tabs.remove(tabId).catch(( ) => {});
}

chrome.webNavigation.onCreatedNavigationTarget.addListener(details => {
    if ( details.sourceTabId < 0 ) { return; }
    openers.set(details.sourceTabId, { newTabId: details.tabId, t: Date.now() });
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
    const verdict = popunderVerdict(filters, { hostname: site, domain: domainOf(site) }, { hostname: target, domain: domainOf(target) });
    if ( verdict && live(details.tabId) === candidate ) { await close(details.tabId, candidate, 'popunder filter'); }
});

// A popup filter that names the host applies to a top-level document
// (cs/popunder-probe.js): closed only if that tab just opened another one.
chrome.runtime.onMessage.addListener((request, sender) => {
    if ( request?.what !== 'hybrid:popunder:hostMatch' || sender.id !== chrome.runtime.id ) { return; }
    if ( sender.tab === undefined || sender.frameId !== 0 ) { return; }
    const candidate = live(sender.tab.id);
    if ( candidate === undefined ) { return; }
    siteOf(candidate).then(site => {
        if ( site !== undefined && live(sender.tab.id) === candidate ) { return close(sender.tab.id, candidate, 'popup filter naming the host'); }
    }).catch(e => console.error('[hybrid popunder]', e));
});

chrome.tabs.onRemoved.addListener(tabId => {
    openers.delete(tabId);
    for ( const [ id, c ] of openers ) { if ( c.newTabId === tabId ) { openers.delete(id); } }
});

// For automated tests.
globalThis.hybridPopunder = { state: ( ) => ({ openers: openers.size, closed: closed.slice() }), filtersInForce };
