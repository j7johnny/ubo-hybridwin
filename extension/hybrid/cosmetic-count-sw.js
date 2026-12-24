/*
    uBO Hybrid — the number uBlock Origin's panel shows on the "no cosmetic
    filtering" switch: how many elements of the page the cosmetic filters match.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Upstream counts in the page with the selectors its content script holds
    (js/scriptlets/dom-survey-elements.js). Here uBO Lite's content scripts hand
    the style sheets they want inserted to the background ("insertCSS"); this
    module listens to the same messages and remembers, per document, which
    sheets were asked for. The count is made when the panel asks for it, by
    running the selectors of those sheets in each frame.

    The same record serves the logger: while it is open, the selectors of a
    document's sheets that match an element are reported to it, worded as
    uBlock Origin words cosmetic filters ("##.selector"). Each selector is
    reported once per document; the page is looked at shortly after a sheet
    arrives and once more a few seconds later, not continuously as upstream's
    DOM observer does.

    Not counted or logged: what procedural filters hide, and cosmetic filters delivered
    by user scripts when those have no messaging (they insert their sheet
    themselves). The sheets uBO Lite's procedural filterer inserts (one random
    attribute name each) are left out. Kept in memory only; a document's sheets
    are forgotten when the tab shows another document.

    A page whose sheets went to an earlier run of this background script has
    no record here: the count for it is "unknown" ("?" in the panel) until the
    page is loaded again. A message from a page starts the background script
    if it is not running, and the script then runs for at least 30 seconds, so
    only pages older than that when this run started can be in that case.
*/

const startedAt = Date.now();

const MAX_CSS_PER_TAB = 400000;     // characters; beyond this the count is "unknown"
const byTab = new Map();            // tabId -> { size, over, docs: Map(documentId -> Set(css)) }
let logSink = null;                 // a function while the logger is open
const surveys = new Map();          // documentId -> { timers, logged: Set(selector), url }

chrome.runtime.onMessage.addListener((request, sender) => {
    if ( request?.what !== 'insertCSS' && request?.what !== 'removeCSS' ) { return; }
    if ( sender.id !== chrome.runtime.id || sender.tab === undefined || typeof sender.documentId !== 'string' ) { return; }
    if ( typeof request.css !== 'string' || request.css === '' ) { return; }
    // What the procedural filterer inserts: "[<random token>]\n{<style>}\n".
    if ( /^\[[a-z0-9]+\]\n\{/.test(request.css) ) { return; }
    let tab = byTab.get(sender.tab.id);
    if ( tab === undefined ) { byTab.set(sender.tab.id, tab = { size: 0, over: false, docs: new Map() }); }
    let sheets = tab.docs.get(sender.documentId);
    if ( request.what === 'removeCSS' ) {
        if ( sheets?.delete(request.css) ) { tab.size -= request.css.length; }
        return;
    }
    if ( sheets === undefined ) { tab.docs.set(sender.documentId, sheets = new Set()); }
    if ( sheets.has(request.css) ) { return; }
    if ( tab.size + request.css.length > MAX_CSS_PER_TAB ) {
        // Frames that navigated may have left sheets behind: drop those, then see.
        tab.over = true;
        prune(sender.tab.id);
        return;
    }
    sheets.add(request.css);
    tab.size += request.css.length;
    if ( logSink !== null ) { scheduleSurvey(sender.tab.id, sender.documentId, sender.url ?? ''); }
    // Nothing is returned: uBO Lite's own listener answers the message.
});

function forget(tab, documentId) {
    const sheets = tab.docs.get(documentId);
    if ( sheets === undefined ) { return; }
    for ( const css of sheets ) { tab.size -= css.length; }
    tab.docs.delete(documentId);
    const state = surveys.get(documentId);
    if ( state !== undefined ) { for ( const t of state.timers ) { clearTimeout(t); } surveys.delete(documentId); }
}

// Drops the sheets of documents the tab no longer has.
async function prune(tabId) {
    const tab = byTab.get(tabId);
    if ( tab === undefined ) { return; }
    const frames = await chrome.webNavigation.getAllFrames({ tabId }).catch(( ) => null);
    if ( frames === null ) { return; }
    const current = new Set(frames.map(f => f.documentId));
    for ( const id of [ ...tab.docs.keys() ] ) { if ( current.has(id) === false ) { forget(tab, id); } }
    if ( tab.size < MAX_CSS_PER_TAB / 2 ) { tab.over = false; }
}

// The tab shows another document: everything of the ones before goes.
chrome.webNavigation.onCommitted.addListener(details => {
    if ( details.frameId !== 0 || details.documentLifecycle !== 'active' ) { return; }
    const tab = byTab.get(details.tabId);
    if ( tab === undefined ) { return; }
    for ( const id of [ ...tab.docs.keys() ] ) { if ( id !== details.documentId ) { forget(tab, id); } }
    tab.over = false;
});

chrome.tabs.onRemoved.addListener(tabId => {
    const tab = byTab.get(tabId);
    if ( tab !== undefined ) { for ( const id of [ ...tab.docs.keys() ] ) { forget(tab, id); } }
    byTab.delete(tabId);
});

// ---- for the logger ---------------------------------------------------------------


// Runs in a frame: the selectors, one by one, that match something.
function matchedIn(sheets, skip) {
    const known = new Set(skip);
    // A selector list split at its top-level commas.
    const split = text => {
        const out = [];
        let depth = 0, quote = '', start = 0;
        for ( let i = 0; i < text.length; i++ ) {
            const c = text[i];
            if ( quote !== '' ) { if ( c === '\\' ) { i += 1; } else if ( c === quote ) { quote = ''; } continue; }
            if ( c === '"' || c === "'" ) { quote = c; }
            else if ( c === '\\' ) { i += 1; }
            else if ( c === '(' || c === '[' ) { depth += 1; }
            else if ( c === ')' || c === ']' ) { depth -= 1; }
            else if ( c === ',' && depth === 0 ) { out.push(text.slice(start, i).trim()); start = i + 1; }
        }
        out.push(text.slice(start).trim());
        return out;
    };
    const matched = [];
    for ( const css of sheets ) {
        let rules;
        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            rules = sheet.cssRules;
        } catch {
            continue;
        }
        for ( const rule of rules ) {
            if ( rule.style?.getPropertyValue('display') !== 'none' ) { continue; }
            // Cheap test of the whole list first.
            try { if ( document.querySelector(rule.selectorText) === null ) { continue; } } catch { continue; }
            for ( const selector of split(rule.selectorText) ) {
                if ( selector === '' || known.has(selector) ) { continue; }
                try { if ( document.querySelector(selector) === null ) { continue; } } catch { continue; }
                known.add(selector);
                matched.push(selector);
                if ( matched.length >= 200 ) { return matched; }
            }
        }
    }
    return matched;
}

async function survey(tabId, documentId) {
    const state = surveys.get(documentId);
    const sheets = byTab.get(tabId)?.docs.get(documentId);
    if ( logSink === null || state === undefined || sheets === undefined ) { return; }
    const [ r ] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [ documentId ] }, func: matchedIn, args: [ [ ...sheets ], [ ...state.logged ] ] }).catch(( ) => []);
    const found = (r?.result ?? []).filter(sel => state.logged.has(sel) === false);
    if ( found.length === 0 || logSink === null ) { return; }
    for ( const sel of found ) { state.logged.add(sel); }
    logSink({ tabId, frameUrl: state.url, selectors: found });
}

function scheduleSurvey(tabId, documentId, url) {
    let state = surveys.get(documentId);
    if ( state === undefined ) { surveys.set(documentId, state = { timers: [], logged: new Set(), url }); }
    if ( url !== '' ) { state.url = url; }
    for ( const t of state.timers ) { clearTimeout(t); }
    state.timers = [ 1200, 5000 ].map(ms => setTimeout(( ) => { survey(tabId, documentId); }, ms));
    if ( surveys.size > 500 ) { surveys.delete(surveys.keys().next().value); }
}

// Called by the logger when it opens (with a function) and when it closes (null).
export async function setCosmeticLogSink(fn) {
    logSink = fn;
    for ( const state of surveys.values() ) { for ( const t of state.timers ) { clearTimeout(t); } }
    surveys.clear();
    if ( fn === null ) { return; }
    // The documents that are open now.
    for ( const [ tabId, tab ] of byTab ) {
        const frames = await chrome.webNavigation.getAllFrames({ tabId }).catch(( ) => null) ?? [];
        for ( const frame of frames ) {
            if ( tab.docs.has(frame.documentId) === false ) { continue; }
            surveys.set(frame.documentId, { timers: [], logged: new Set(), url: frame.url });
            survey(tabId, frame.documentId);
        }
    }
}

// Runs in a frame: the elements matched by the rules that hide.
function countIn(sheets) {
    const selectors = [];
    for ( const css of sheets ) {
        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            for ( const rule of sheet.cssRules ) {
                if ( rule.style?.getPropertyValue('display') === 'none' ) { selectors.push(rule.selectorText); }
            }
        } catch {
        }
    }
    const seen = new Set();
    for ( const selector of selectors ) {
        try {
            for ( const elem of document.querySelectorAll(selector) ) {
                seen.add(elem);
                if ( seen.size >= 99 ) { return 99; }
            }
        } catch {
        }
    }
    return seen.size;
}

// Nothing on record for the tab: that is a count of zero, unless the page was
// there before this script started.
async function olderThanThisScript(tabId) {
    const [ r ] = await chrome.scripting.executeScript({ target: { tabId }, func: ( ) => performance.timeOrigin }).catch(( ) => []);
    return typeof r?.result === 'number' && r.result < startedAt - 25000 ? -1 : 0;
}

// As upstream: a number, or -1 when it cannot be told.
export async function hiddenElementCount(tabId) {
    const tab = byTab.get(tabId);
    if ( tab === undefined ) { return olderThanThisScript(tabId); }
    await prune(tabId);
    if ( tab.docs.size === 0 ) { return tab.over ? -1 : olderThanThisScript(tabId); }
    let total = 0;
    for ( const [ documentId, sheets ] of tab.docs ) {
        const [ r ] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [ documentId ] }, func: countIn, args: [ [ ...sheets ] ] }).catch(( ) => []);
        total += r?.result ?? 0;
        if ( total >= 99 ) { return 99; }
    }
    return total === 0 && tab.over ? -1 : total;
}

// For automated tests.
globalThis.hybridCosmeticCount = { count: hiddenElementCount, state: ( ) => Object.fromEntries([ ...byTab ].map(([ id, t ]) => [ id, { size: t.size, over: t.over, docs: t.docs.size } ])) };
