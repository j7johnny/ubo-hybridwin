/*
    uBO Hybrid — per-tab page store: what each open tab requested and what
    happened to it. Used by the popup panel for its counts and domain list.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Observation only: nothing here can block or modify a request. Kept in
    memory and session storage; two running totals are kept in local storage.
*/

import publicSuffixList from './engine/lib/publicsuffixlist/publicsuffixlist.js';

const KEY_PAGES = 'hybrid.popup.pages';
const KEY_TOTALS = 'hybrid.popup.totals';

const newCounts = ( ) => ({ blocked: { any: 0, frame: 0, script: 0 }, allowed: { any: 0, frame: 0, script: 0 } });
const pages = new Map();    // tabId -> { url, hostname, token, counts, hosts: Map(hostname -> counts), extra: { fonts, largeMedia, popups } }
const totals = { blocked: 0, allowed: 0 };
let pslReady = false;

const toASCII = hn => { try { return new URL(`http://${hn}/`).hostname; } catch { return hn; } };
const hostnameOf = url => { try { return new URL(url).hostname; } catch { return ''; } };

const ready = (async ( ) => {
    const stored = await chrome.storage.session.get(KEY_PAGES);
    for ( const [ tabId, p ] of Object.entries(stored[KEY_PAGES] ?? {}) ) {
        pages.set(Number(tabId), { ...p, hosts: new Map(p.hosts), extra: p.extra ?? { fonts: 0, largeMedia: 0, popups: 0 } });
    }
    Object.assign(totals, (await chrome.storage.local.get(KEY_TOTALS))[KEY_TOTALS] ?? {});
})();

async function loadPSL() {
    if ( pslReady ) { return; }
    if ( publicSuffixList.getPublicSuffix('example.co.uk') !== 'co.uk' ) {
        const text = await (await fetch(chrome.runtime.getURL('hybrid/shadow/psl.dat'))).text();
        publicSuffixList.parse(text, toASCII);
    }
    pslReady = true;
}
const domainOf = hn => publicSuffixList.getDomain(hn) || hn;

let saveTimer;
function scheduleSave() {
    if ( saveTimer !== undefined ) { return; }
    saveTimer = setTimeout(( ) => {
        saveTimer = undefined;
        const out = {};
        for ( const [ tabId, p ] of pages ) { out[tabId] = { ...p, hosts: [ ...p.hosts ].slice(0, 300) }; }
        chrome.storage.session.set({ [KEY_PAGES]: out });
        chrome.storage.local.set({ [KEY_TOTALS]: totals });
    }, 1500);
}

function pageFor(tabId) {
    let p = pages.get(tabId);
    if ( p === undefined ) {
        p = { url: '', hostname: '', token: 0, counts: newCounts(), hosts: new Map(), extra: { fonts: 0, largeMedia: 0, popups: 0 } };
        pages.set(tabId, p);
    }
    return p;
}

// With uBO Lite's popup chosen nobody reads the counts, so nothing is recorded.
let observing = true;

function record(details, blocked) {
    if ( details.tabId < 0 || observing === false ) { return; }
    const p = pageFor(details.tabId);
    const hn = hostnameOf(details.url);
    if ( hn === '' ) { return; }
    let h = p.hosts.get(hn);
    if ( h === undefined ) { h = newCounts(); p.hosts.set(hn, h); }
    const kind = details.type === 'script' ? 'script' : details.type === 'sub_frame' ? 'frame' : null;
    for ( const c of [ p.counts, h ] ) {
        const side = blocked ? c.blocked : c.allowed;
        side.any += 1;
        if ( kind ) { side[kind] += 1; }
    }
    if ( details.type === 'font' ) { p.extra.fonts += 1; }
    if ( blocked ) { totals.blocked += 1; } else { totals.allowed += 1; }
    p.token += 1;
    scheduleSave();
}

const FILTER = { urls: [ 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*' ] };
chrome.webRequest.onBeforeRequest.addListener(details => {
    if ( details.type !== 'main_frame' || details.tabId < 0 || observing === false ) { return; }
    if ( details.frameId !== 0 || details.documentLifecycle === 'prerender' ) { return; }
    ready.then(( ) => {
        pages.set(details.tabId, { url: details.url, hostname: hostnameOf(details.url), token: 1, counts: newCounts(), hosts: new Map(), extra: { fonts: 0, largeMedia: 0, popups: 0 } });
        scheduleSave();
        tellExtra(details.tabId, 'reset');
    });
}, FILTER);
chrome.webRequest.onCompleted.addListener(details => { ready.then(( ) => record(details, false)); }, FILTER);
chrome.webRequest.onBeforeRedirect.addListener(details => {
    // A request redirected to one of the extension's neutered resources was, for the page, blocked.
    if ( /^(chrome-extension|data):/.test(details.redirectUrl) ) { ready.then(( ) => record(details, true)); }
}, FILTER);
chrome.webRequest.onErrorOccurred.addListener(details => {
    if ( details.error === 'net::ERR_BLOCKED_BY_CLIENT' ) { ready.then(( ) => record(details, true)); }
}, FILTER);
chrome.tabs.onRemoved.addListener(tabId => { ready.then(( ) => { if ( pages.delete(tabId) ) { scheduleSave(); } }); });


// Counters that other modules add to (switches): 'largeMedia', 'popups'.
const extraListeners = new Set();
const onExtraChanged = fn => { extraListeners.add(fn); };
const tellExtra = (tabId, name) => { for ( const fn of extraListeners ) { try { fn(tabId, name); } catch (e) { console.error('[hybrid pages]', e); } } };
function bump(tabId, name) {
    if ( tabId < 0 || observing === false ) { return; }
    const p = pageFor(tabId);
    p.extra[name] = (p.extra[name] ?? 0) + 1;
    p.token += 1;
    scheduleSave();
    tellExtra(tabId, name);
}

function setObserving(on) {
    observing = on;
    if ( on === false && pages.size !== 0 ) { pages.clear(); chrome.storage.session.remove(KEY_PAGES); }
}

export { bump, domainOf, hostnameOf, loadPSL, newCounts, onExtraChanged, pages, ready as pagesReady, setObserving, totals as pageTotals };
