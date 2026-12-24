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

    Not counted: what procedural filters hide, and cosmetic filters delivered
    by user scripts when those have no messaging (they insert their sheet
    themselves). Kept in memory only; a document's sheets are forgotten when
    the document is gone. A page that was loaded before this background script
    last started has no record here: the count for it is "unknown" ("?" in the
    panel) until the page is loaded again.
*/

const startedAt = Date.now();

const MAX_CSS_PER_TAB = 400000;     // characters; beyond this the count is "unknown"
const byTab = new Map();            // tabId -> { size, over, docs: Map(documentId -> Set(css)) }

chrome.runtime.onMessage.addListener((request, sender) => {
    if ( request?.what !== 'insertCSS' && request?.what !== 'removeCSS' ) { return; }
    if ( sender.id !== chrome.runtime.id || sender.tab === undefined || typeof sender.documentId !== 'string' ) { return; }
    if ( typeof request.css !== 'string' || request.css === '' ) { return; }
    let tab = byTab.get(sender.tab.id);
    if ( tab === undefined ) { byTab.set(sender.tab.id, tab = { size: 0, over: false, docs: new Map() }); }
    let sheets = tab.docs.get(sender.documentId);
    if ( request.what === 'removeCSS' ) {
        if ( sheets?.delete(request.css) ) { tab.size -= request.css.length; }
        return;
    }
    if ( sheets === undefined ) { tab.docs.set(sender.documentId, sheets = new Set()); }
    if ( sheets.has(request.css) ) { return; }
    if ( tab.size + request.css.length > MAX_CSS_PER_TAB ) { tab.over = true; return; }
    sheets.add(request.css);
    tab.size += request.css.length;
    // Nothing is returned: uBO Lite's own listener answers the message.
});

chrome.tabs.onRemoved.addListener(tabId => { byTab.delete(tabId); });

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
    return typeof r?.result === 'number' && r.result < startedAt ? -1 : 0;
}

// As upstream: a number, or -1 when it cannot be told.
export async function hiddenElementCount(tabId) {
    const tab = byTab.get(tabId);
    if ( tab === undefined ) { return olderThanThisScript(tabId); }
    const frames = await chrome.webNavigation.getAllFrames({ tabId }).catch(( ) => null) ?? [];
    const current = new Set(frames.map(f => f.documentId));
    for ( const [ id, sheets ] of tab.docs ) {
        if ( current.has(id) ) { continue; }
        for ( const css of sheets ) { tab.size -= css.length; }
        tab.docs.delete(id);
    }
    if ( tab.docs.size === 0 ) { tab.over = false; return olderThanThisScript(tabId); }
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
