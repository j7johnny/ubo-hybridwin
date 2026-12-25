/*
    uBO Hybrid — diagnostics / Shadow Engine (service worker side).
    Unofficial; not affiliated with uBlock Origin.

    Runs upstream uBlock Origin's static network filtering engine next to the
    browser's declarativeNetRequest (DNR) rules and records, per request, what
    the full engine would have decided and what actually happened. It only
    observes: it never blocks, redirects, modifies or re-sends anything.

    Off by default. Nothing leaves the browser; see hybrid/privacy.html.

    License: GPL-3.0-or-later.
*/

import * as io from './engine/js/static-filtering-io.js';
import * as sfp from './engine/js/static-filtering-parser.js';
import * as snfeMod from './engine/js/static-net-filtering.js';
import * as ctxMod from './engine/js/filtering-context.js';
import * as s14e from './engine/js/s14e-serializer.js';
import publicSuffixList from './engine/lib/publicsuffixlist/publicsuffixlist.js';
import { MODE_NONE, getFilteringMode } from '../js/mode-manager.js';

const dnr = chrome.declarativeNetRequest;
const OWN_ORIGIN = chrome.runtime.getURL('').slice(0, -1);
const KEY_ENABLED = 'hybrid.diag.enabled';
const KEY_FULL_URLS = 'hybrid.diag.fullUrls';
const KEY_SELFIE = 'hybrid.diag.engineSnapshot';
const KEY_SESSION = 'hybrid.diag.session';
const MAX_ENTRIES = 2000;       // in memory
const MAX_PERSISTED = 500;      // in storage.session (cleared when the browser exits)
const MAX_PENDING = 2000;
const CLASSES = [ 'agree-block', 'agree-allow', 'dnr-missed', 'dnr-extra', 'user-rule', 'exempt', 'unknown' ];
// DNR dynamic rule IDs used by the user's own dynamic filtering rules (dynrules.js).
const USER_RULE_ID_MIN = 6000000;
const USER_RULE_ID_MAX = 6999999;

/******************************************************************************/
// State

const state = {
    enabled: false,
    fullUrls: false,
    listening: false,
    engine: null,
    enginePromise: null,
    engineInfo: { ready: false },
    lastRulesetCheck: 0,
    generation: 0,              // goes up each time the engine is dropped
};
const inflight = new Map();     // requestId -> entry
const pending = [];             // entries waiting for the engine
const tabTop = new Map();       // tabId -> hostname of the top document
let entries = [];
let counters = Object.fromEntries(CLASSES.map(c => [ c, 0 ]));
let matchStats = { count: 0, totalMs: 0 };
// Aggregates for the shareable summary. They deliberately hold no page
// address: only result class, resource type, the filter or DNR rule involved
// and the hostname the request went to.
const MAX_AGG_KEYS = 1000;
const newAgg = ( ) => ({ since: Date.now(), byClassType: {}, missed: {}, extra: {}, dropped: 0 });
let agg = newAgg();
let seq = 0;
// A second consumer of the same observations: uBlock Origin's logger page
// (logger-sw.js). While it is open, requests are observed even when
// diagnostics are off; nothing is then recorded here.
let loggerSink = null;
const observing = ( ) => state.enabled || loggerSink !== null;
let persistTimer;

/******************************************************************************/
// Engine

const toASCII = hn => {
    try { return new URL(`http://${hn}/`).hostname; } catch { return hn; }
};
const fetchText = async path => (await fetch(chrome.runtime.getURL(path))).text();

// Lets go of the engine so that its memory can be collected. Upstream's module
// keeps a reference to the engine it worked with last (its "registers"): an
// empty engine is put in that place, otherwise the full one stays for good.
// A load that is still under way sees the generation change and drops its own.
function dropEngine() {
    state.generation += 1;
    state.engine = null;
    state.enginePromise = null;
    state.engineInfo = { ready: false };
    pending.length = 0;
    try { new snfeMod.StaticNetFilteringEngine().optimize(); } catch (e) { console.error('[hybrid diag]', e); }
}

async function loadEngine() {
    const generation = state.generation;
    const t0 = performance.now();
    const index = JSON.parse(await fetchText('hybrid/shadow/index.json'));
    const known = new Set(index.lists.map(l => l.id));
    const enabledIds = (await dnr.getEnabledRulesets()).filter(id => known.has(id)).sort();
    const key = `${index.dataId}:${enabledIds.join(',')}`;
    publicSuffixList.parse(await fetchText('hybrid/shadow/psl.dat'), toASCII);
    const snfe = new snfeMod.StaticNetFilteringEngine();
    await snfe.init();
    let source = 'compiled-lists';
    const cached = (await chrome.storage.local.get(KEY_SELFIE))[KEY_SELFIE];
    let restored = false;
    if ( cached?.key === key ) {
        try { restored = await snfe.fromSelfie(s14e.deserialize(cached.data)) === true; } catch { restored = false; }
    }
    if ( restored ) {
        source = 'snapshot';
    } else {
        snfe.reset();
        for ( const id of enabledIds ) {
            snfe.fromCompiled(new io.CompiledListReader(await fetchText(`hybrid/shadow/lists/${id}.txt`)));
        }
        snfe.freeze();
        snfe.optimize();
        const data = s14e.serialize(await snfe.toSelfie(), { compress: true });
        // Not if the engine was dropped meanwhile: diagnostics switched off leaves no snapshot.
        if ( generation === state.generation ) { await chrome.storage.local.set({ [KEY_SELFIE]: { key, data } }); }
    }
    if ( generation !== state.generation ) {
        // Dropped while loading: this one is not wanted any more.
        try { new snfeMod.StaticNetFilteringEngine().optimize(); } catch { }
        return;
    }
    state.engine = { snfe, fctx: new ctxMod.FilteringContext(), key, rulesets: enabledIds };
    state.engineInfo = {
        ready: true, source, rulesets: enabledIds, env: index.env,
        filterCount: snfe.getFilterCount(), initMs: Math.round(performance.now() - t0),
    };
    for ( const entry of pending.splice(0) ) { evaluate(entry); }
}

function ensureEngine() {
    if ( state.enginePromise === null ) {
        state.enginePromise = loadEngine().catch(e => {
            state.engineInfo = { ready: false, error: String(e?.message ?? e).slice(0, 300) };
            pending.length = 0;
        });
    }
    return state.enginePromise;
}

// The user may enable or disable rulesets at any time: follow them.
async function refreshIfRulesetsChanged() {
    const now = Date.now();
    if ( state.engine === null || now - state.lastRulesetCheck < 30000 ) { return; }
    state.lastRulesetCheck = now;
    const known = new Set(await knownIds());
    const wanted = (await dnr.getEnabledRulesets()).filter(id => known.has(id)).sort();
    if ( wanted.join(',') === state.engine?.rulesets.join(',') ) { return; }
    dropEngine();
    ensureEngine();
}
let knownIdsCache;
async function knownIds() {
    knownIdsCache ??= JSON.parse(await fetchText('hybrid/shadow/index.json')).lists.map(l => l.id);
    return knownIdsCache;
}

const KNOWN_TYPES = new Set([
    'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
    'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other',
]);

// Shadow decision: 0 = no match, 1 = block, 2 = allowed by an exception filter.
function evaluate(entry) {
    const { snfe, fctx } = state.engine;
    const t0 = performance.now();
    fctx.fromDetails({
        originURL: entry.type === 'main_frame' ? entry.fullUrl : (entry.origin || entry.fullUrl),
        url: entry.fullUrl,
        type: KNOWN_TYPES.has(entry.type) ? entry.type : 'other',
    });
    // Filters can be limited to request methods (method=get|post…).
    fctx.setMethod(entry.method ?? '');
    entry.shadow = snfe.matchRequest(fctx);
    entry.filter = entry.shadow !== 0 ? (snfe.toLogData()?.raw ?? null) : null;
    matchStats.count += 1;
    matchStats.totalMs += performance.now() - t0;
    if ( entry.done ) { finalize(entry); }
}

/******************************************************************************/
// Observation

const isWebURL = url => url.startsWith('http://') || url.startsWith('https://') ||
    url.startsWith('ws://') || url.startsWith('wss://');

function onBeforeRequest(details) {
    if ( observing() === false || isWebURL(details.url) === false ) { return; }
    if ( details.type === 'main_frame' && details.frameId === 0 ) {
        try { tabTop.set(details.tabId, new URL(details.url).hostname); } catch { /* ignore */ }
    }
    const entry = {
        n: ++seq, t: Date.now(), tabId: details.tabId, frameId: details.frameId,
        type: details.type, fullUrl: details.url, origin: details.initiator ?? '', method: details.method,
        shadow: undefined, filter: null, actual: undefined, dnr: null, done: false,
    };
    inflight.set(details.requestId, entry);
    if ( state.engine !== null ) {
        evaluate(entry);
        refreshIfRulesetsChanged();
    } else if ( pending.length < MAX_PENDING ) {
        pending.push(entry);
        ensureEngine();
    }
}

function settle(details, actual) {
    const entry = inflight.get(details.requestId);
    if ( entry === undefined ) { return; }
    inflight.delete(details.requestId);
    entry.actual = actual;
    entry.done = true;
    if ( entry.shadow !== undefined || state.engineInfo.error ) { finalize(entry); }
}

function onErrorOccurred(details) {
    settle(details, details.error === 'net::ERR_BLOCKED_BY_CLIENT' ? 'blocked' : 'failed');
}
function onCompleted(details) { settle(details, 'allowed'); }
function onBeforeRedirect(details) {
    const to = details.redirectUrl ?? '';
    // A redirect to an extension resource or to a data: URL is DNR neutralising
    // the request. Web-accessible resources use a dynamic origin
    // (use_dynamic_url), so the scheme is checked, not this extension's ID.
    settle(details, to.startsWith('chrome-extension://') || to.startsWith('data:') ? 'redirected' : 'allowed');
}
function onRuleMatchedDebug(info) {
    const entry = inflight.get(info.request.requestId);
    if ( entry ) { entry.dnr = { rulesetId: info.rule.rulesetId, ruleId: info.rule.ruleId }; }
}

async function topHostnameOf(entry) {
    if ( entry.type === 'main_frame' ) {
        try { return new URL(entry.fullUrl).hostname; } catch { return ''; }
    }
    if ( tabTop.has(entry.tabId) ) { return tabTop.get(entry.tabId); }
    if ( entry.tabId >= 0 ) {
        try {
            const tab = await chrome.tabs.get(entry.tabId);
            if ( tab?.url ) {
                const hn = new URL(tab.url).hostname;
                tabTop.set(entry.tabId, hn);
                return hn;
            }
        } catch { /* tab is gone */ }
    }
    try { return new URL(entry.origin).hostname; } catch { return ''; }
}

function classify(entry, mode) {
    if ( mode === MODE_NONE ) { return 'exempt'; }
    // Decided by one of the user's own dynamic filtering rules: the static
    // engine has no say, so this is neither agreement nor a gap.
    if ( entry.dnr?.rulesetId === '_dynamic' && entry.dnr.ruleId >= USER_RULE_ID_MIN && entry.dnr.ruleId <= USER_RULE_ID_MAX ) { return 'user-rule'; }
    if ( entry.shadow === undefined ) { return 'unknown'; }
    const shadowBlocks = entry.shadow === 1;
    const reallyBlocked = entry.actual === 'blocked' || entry.actual === 'redirected';
    if ( shadowBlocks ) { return reallyBlocked ? 'agree-block' : 'dnr-missed'; }
    return reallyBlocked ? 'dnr-extra' : 'agree-allow';
}

const displayURL = url => {
    if ( state.fullUrls ) { return url; }
    const q = url.search(/[?#]/);
    return q === -1 ? url : `${url.slice(0, q)}?…`;
};

async function finalize(entry) {
    if ( entry.finalized ) { return; }
    entry.finalized = true;
    const top = await topHostnameOf(entry);
    let mode;
    try { mode = top ? await getFilteringMode(top) : undefined; } catch { mode = undefined; }
    const cls = classify(entry, mode);
    if ( loggerSink !== null ) {
        try { loggerSink(entry, cls, top, mode); } catch (e) { console.error('[hybrid logger]', e); }
    }
    if ( state.enabled === false ) { return; }
    counters[cls] += 1;
    aggregate(entry, cls);
    entries.push({
        n: entry.n, t: entry.t, tabId: entry.tabId, frameId: entry.frameId, type: entry.type,
        url: displayURL(entry.fullUrl), origin: entry.origin, top,
        shadow: entry.shadow ?? null, filter: entry.filter, actual: entry.actual,
        dnr: entry.dnr, cls,
    });
    if ( entries.length > MAX_ENTRIES ) { entries = entries.slice(-MAX_ENTRIES); }
    schedulePersist();
}

function bump(bucket, key, make) {
    if ( bucket[key] === undefined ) {
        if ( Object.keys(bucket).length >= MAX_AGG_KEYS ) { agg.dropped += 1; return; }
        bucket[key] = make();
    }
    bucket[key].count += 1;
    return bucket[key];
}

function aggregate(entry, cls) {
    const k = `${cls}|${entry.type}`;
    agg.byClassType[k] = (agg.byClassType[k] ?? 0) + 1;
    if ( cls !== 'dnr-missed' && cls !== 'dnr-extra' ) { return; }
    let requestHost = '';
    try { requestHost = new URL(entry.fullUrl).hostname; } catch { /* ignore */ }
    const item = cls === 'dnr-missed'
        ? bump(agg.missed, `${entry.filter ?? '?'}|${entry.type}`, ( ) => ({ count: 0, filter: entry.filter, type: entry.type, requestHosts: {} }))
        : bump(agg.extra, `${entry.dnr ? `${entry.dnr.rulesetId}#${entry.dnr.ruleId}` : '?'}|${entry.type}|${entry.shadow}`, ( ) => ({
            count: 0, rule: entry.dnr ? `${entry.dnr.rulesetId}#${entry.dnr.ruleId}` : null, type: entry.type,
            fullEngine: entry.shadow === 2 ? 'allow (exception)' : 'no match', exceptionFilter: entry.shadow === 2 ? entry.filter : null,
            requestHosts: {},
        }));
    if ( item && (item.requestHosts[requestHost] !== undefined || Object.keys(item.requestHosts).length < 5) ) {
        item.requestHosts[requestHost] = (item.requestHosts[requestHost] ?? 0) + 1;
    }
}

function schedulePersist() {
    if ( persistTimer !== undefined ) { return; }
    persistTimer = setTimeout(( ) => {
        persistTimer = undefined;
        chrome.storage.session.set({ [KEY_SESSION]: {
            counters, matchStats, seq, agg, entries: entries.slice(-MAX_PERSISTED),
        } }).catch(( ) => {});
    }, 1000);
}

/******************************************************************************/
// Listener management.
//
// Listeners are added synchronously at start-up (required for the events that
// woke the service worker to be delivered), then removed again if diagnostics
// turn out to be disabled, so that a disabled Shadow Engine does not keep
// waking the service worker for every request.

const ALL = { urls: [ '<all_urls>' ] };

function startListening() {
    if ( state.listening ) { return; }
    state.listening = true;
    chrome.webRequest.onBeforeRequest.addListener(onBeforeRequest, ALL);
    chrome.webRequest.onBeforeRedirect.addListener(onBeforeRedirect, ALL);
    chrome.webRequest.onCompleted.addListener(onCompleted, ALL);
    chrome.webRequest.onErrorOccurred.addListener(onErrorOccurred, ALL);
    dnr.onRuleMatchedDebug?.addListener(onRuleMatchedDebug);
}

function stopListening() {
    if ( state.listening === false ) { return; }
    state.listening = false;
    chrome.webRequest.onBeforeRequest.removeListener(onBeforeRequest);
    chrome.webRequest.onBeforeRedirect.removeListener(onBeforeRedirect);
    chrome.webRequest.onCompleted.removeListener(onCompleted);
    chrome.webRequest.onErrorOccurred.removeListener(onErrorOccurred);
    dnr.onRuleMatchedDebug?.removeListener(onRuleMatchedDebug);
    inflight.clear();
    pending.length = 0;
}

startListening();
// Until the stored setting is known, behave as enabled so that no event is lost.
state.enabled = true;

const ready = (async ( ) => {
    const stored = await chrome.storage.local.get([ KEY_ENABLED, KEY_FULL_URLS ]);
    state.enabled = stored[KEY_ENABLED] === true;
    state.fullUrls = stored[KEY_FULL_URLS] === true;
    if ( state.enabled === false ) {
        if ( loggerSink === null ) { stopListening(); }
        return;
    }
    const session = (await chrome.storage.session.get(KEY_SESSION))[KEY_SESSION];
    if ( session ) {
        counters = { ...counters, ...session.counters };
        agg = session.agg ?? agg;
        matchStats = session.matchStats ?? matchStats;
        seq = Math.max(seq, session.seq ?? 0);
        entries = (session.entries ?? []).concat(entries);
    }
    ensureEngine();
})();

/******************************************************************************/
// Control API (extension pages only)

async function clearLog() {
    entries = [];
    counters = Object.fromEntries(CLASSES.map(c => [ c, 0 ]));
    matchStats = { count: 0, totalMs: 0 };
    agg = newAgg();
    await chrome.storage.session.remove(KEY_SESSION);
}

const api = {
    async getState() {
        await ready;
        return {
            enabled: state.enabled, fullUrls: state.fullUrls, listening: state.listening,
            engine: state.engineInfo, counters, logged: entries.length,
            inflight: inflight.size, pending: pending.length,
            match: {
                count: matchStats.count,
                avgMicroseconds: matchStats.count ? Math.round(matchStats.totalMs / matchStats.count * 1000) : null,
            },
        };
    },
    async setEnabled(enabled) {
        await ready;
        state.enabled = enabled === true;
        await chrome.storage.local.set({ [KEY_ENABLED]: state.enabled });
        if ( state.enabled ) {
            startListening();
            await ensureEngine();
        } else if ( loggerSink !== null ) {
            // The logger page is open and still needs the observations and the engine.
            await clearLog();
        } else {
            stopListening();
            await clearLog();
            // Drop the engine and its cached snapshot: nothing stays behind when off.
            dropEngine();
            await chrome.storage.local.remove(KEY_SELFIE);
        }
        return api.getState();
    },
    async setFullUrls(fullUrls) {
        await ready;
        state.fullUrls = fullUrls === true;
        await chrome.storage.local.set({ [KEY_FULL_URLS]: state.fullUrls });
        return api.getState();
    },
    // A summary meant to be shared: totals and the filters / rules behind each
    // disagreement. It contains no page address, no full URL and no timestamps
    // of individual requests.
    async getSummary() {
        await ready;
        const m = chrome.runtime.getManifest();
        const top = (bucket, n) => Object.values(bucket).sort((a, b) => b.count - a.count).slice(0, n);
        return {
            kind: 'hybrid-diagnostics-summary', schema: 1,
            extension: { name: m.name, version: m.version },
            userAgent: navigator.userAgent,
            observedSince: new Date(agg.since).toISOString(),
            observedForMinutes: Math.round((Date.now() - agg.since) / 60000),
            engine: state.engineInfo,
            totals: counters,
            byClassAndType: agg.byClassType,
            match: { count: matchStats.count, avgMicroseconds: matchStats.count ? Math.round(matchStats.totalMs / matchStats.count * 1000) : null },
            dnrMissed: { distinct: Object.keys(agg.missed).length, top: top(agg.missed, 200) },
            dnrExtra: { distinct: Object.keys(agg.extra).length, top: top(agg.extra, 200) },
            droppedAggregates: agg.dropped,
            entityRules: await globalThis.hybridEntity?.getState().then(
                e => ({ enabled: e.enabled, sitesWithRules: e.installedSites.length, rules: e.installedRules }),
                ( ) => null
            ) ?? null,
        };
    },
    async getLog({ limit = 500, cls } = {}) {
        await ready;
        const list = cls ? entries.filter(e => e.cls === cls) : entries;
        return list.slice(-limit);
    },
    async clear() {
        await ready;
        await clearLog();
        return api.getState();
    },
    async whenEngineReady() {
        await ready;
        if ( state.enabled ) { await ensureEngine(); }
        return state.engineInfo;
    },
};

/******************************************************************************/
// For the self-check (selfcheck-sw.js): what the engine says about the given
// requests. The engine is loaded for this when it is not in use, and let go of
// afterwards, snapshot included.

export async function shadowVerdicts(requests) {
    await ready;
    const borrowed = observing() === false;
    await ensureEngine();
    if ( state.engine === null ) { throw new Error(state.engineInfo.error ?? 'the engine could not be loaded'); }
    const { snfe, fctx } = state.engine;
    const verdicts = requests.map(r => {
        fctx.fromDetails({
            originURL: r.type === 'main_frame' ? r.url : (r.initiator || r.url),
            url: r.url,
            type: KNOWN_TYPES.has(r.type) ? r.type : 'other',
        });
        fctx.setMethod(r.method ?? 'GET');
        const verdict = snfe.matchRequest(fctx);
        return { verdict, filter: verdict !== 0 ? (snfe.toLogData()?.raw ?? null) : null };
    });
    const engine = { ...state.engineInfo };
    if ( borrowed && observing() === false ) {
        dropEngine();
        await chrome.storage.local.remove(KEY_SELFIE);
    }
    return { verdicts, engine };
}

/******************************************************************************/
// For entries about popups and popunders (popunder-sw.js): the filter the
// engine matches for one, if the engine is in memory (it is while the logger
// is open). `type` is 'popup' or 'popunder'.
export function popupFilterFromEngine(url, tabUrl, type) {
    if ( state.engine === null ) { return null; }
    try {
        const { snfe, fctx } = state.engine;
        fctx.fromDetails({ originURL: tabUrl, url, type });
        return snfe.matchRequest(fctx) === 1 ? (snfe.toLogData()?.raw ?? null) : null;
    } catch {
        return null;
    }
}

/******************************************************************************/
// For the logger page (logger-sw.js)

export function setLoggerSink(fn) {
    loggerSink = fn;
    if ( fn !== null ) {
        startListening();
        ensureEngine();
    } else if ( state.enabled === false ) {
        ready.then(( ) => {
            if ( state.enabled || loggerSink !== null ) { return; }
            stopListening();
            // Free the engine's memory; its stored snapshot stays, so that the
            // logger starts quickly next time.
            dropEngine();
        });
    }
}

// Which of the enabled lists hold a network filter. As upstream: the filter is
// compiled, and the compiled form is searched for as a whole line in each
// list's compiled content.
let rulesetNames = null;

// Which of the enabled built-in lists has this cosmetic filter. uBO Lite keeps
// each list's selectors in rulesets/scripting/generic/<id>.js (JSON strings:
// one selector, or several joined by ",\n"; the list's exceptions are in a
// declaration of their own, left out here) and in specific/<id>.json (an array
// of selectors, and lists of references to it in which a negative number is an
// exception).
export async function listsFromCosmeticFilter(rawFilter) {
    const selector = /^[^#]*#@?#(.+)$/.exec(String(rawFilter ?? ''))?.[1];
    if ( selector === undefined ) { return; }
    const needle = JSON.stringify(selector).slice(1, -1);
    if ( rulesetNames === null ) {
        try {
            rulesetNames = new Map(JSON.parse(await fetchText('rulesets/ruleset-details.json')).map(r => [ r.id, r ]));
        } catch { rulesetNames = new Map(); }
    }
    const has = text => {
        for ( let pos = text.indexOf(needle); pos !== -1; pos = text.indexOf(needle, pos + 1) ) {
            const end = pos + needle.length;
            const before = text[pos - 1] === '"' || text.slice(pos - 2, pos) === '\\n';
            const after = text[end] === '"' || text.slice(end, end + 3) === ',\\n';
            if ( before && after ) { return true; }
        }
        return false;
    };
    const lists = [];
    for ( const id of await dnr.getEnabledRulesets() ) {
        const details = rulesetNames.get(id);
        if ( details === undefined ) { continue; }
        let found = false;
        const generic = await fetchText(`rulesets/scripting/generic/${id}.js`).catch(( ) => '');
        if ( generic !== '' ) {
            const from = generic.indexOf('\nconst exceptions = ');
            const to = from === -1 ? -1 : generic.indexOf('\nconst ', from + 1);
            found = has(from === -1 ? generic : generic.slice(0, from) + (to === -1 ? '' : generic.slice(to)));
        }
        if ( found === false ) {
            const specific = await fetchText(`rulesets/scripting/specific/${id}.json`).catch(( ) => '');
            if ( specific !== '' && has(specific) ) {
                try {
                    const data = JSON.parse(specific);
                    const wanted = new Set(data.selectors.flatMap((sel, i) => sel === selector ? [ String(i) ] : []));
                    found = wanted.size !== 0 && data.selectorLists.some(list => list.split(',').some(ref => wanted.has(ref)));
                } catch {
                }
            }
        }
        if ( found ) { lists.push({ assetKey: id, title: details.name ?? id, supportURL: details.homeURL ?? '' }); }
    }
    return { [rawFilter]: lists };
}

export async function listsFromNetFilter(rawFilter) {
    if ( typeof rawFilter !== 'string' || rawFilter === '' ) { return; }
    await ensureEngine();
    if ( state.engine === null ) { return; }
    const { rulesets } = state.engine;
    const parser = new sfp.AstFilterParser({ trustedSource: true, maxTokenLength: snfeMod.MAX_TOKEN_LENGTH });
    parser.parse(rawFilter);
    const writer = new io.CompiledListWriter();
    if ( parser.isNetworkFilter() === false || new snfeMod.FilterCompiler().compile(parser, writer) === false ) { return; }
    const needle = writer.last();
    if ( typeof needle !== 'string' || needle === '' ) { return; }
    if ( rulesetNames === null ) {
        try {
            rulesetNames = new Map(JSON.parse(await fetchText('rulesets/ruleset-details.json')).map(r => [ r.id, r ]));
        } catch { rulesetNames = new Map(); }
    }
    const lists = [];
    for ( const id of rulesets ) {
        const content = await fetchText(`hybrid/shadow/lists/${id}.txt`);
        let pos = 0;
        for (;;) {
            pos = content.indexOf(needle, pos);
            if ( pos === -1 ) { break; }
            const startsLine = pos === 0 || content.charCodeAt(pos - 1) === 0x0A;
            pos += needle.length;
            if ( startsLine === false || (pos !== content.length && content.charCodeAt(pos) !== 0x0A) ) { continue; }
            const details = rulesetNames.get(id);
            lists.push({ assetKey: id, title: details?.name ?? id, supportURL: details?.homeURL ?? '' });
            break;
        }
    }
    return { [rawFilter]: lists };
}

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( typeof request?.what !== 'string' || request.what.startsWith('hybrid:diag:') === false ) { return; }
    // Only this extension's own pages may talk to the diagnostics API.
    if ( sender.id !== chrome.runtime.id || sender.origin !== OWN_ORIGIN || sender.tab?.url?.startsWith(OWN_ORIGIN) === false ) {
        return;
    }
    const fn = api[request.what.slice('hybrid:diag:'.length)];
    if ( typeof fn !== 'function' ) { return; }
    fn(request.arg).then(callback, e => callback({ error: String(e?.message ?? e) }));
    return true;
});

// For automated tests driving the service worker directly.
globalThis.hybridDiag = api;
