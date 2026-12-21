// Test-only probe. Exposes functions on globalThis for the test runner.
import * as sfp from './engine/js/static-filtering-parser.js';
import * as io from './engine/js/static-filtering-io.js';
import * as snfeMod from './engine/js/static-net-filtering.js';
import * as ctxMod from './engine/js/filtering-context.js';
import * as textMod from './engine/js/text-utils.js';
import * as pslMod from './engine/lib/publicsuffixlist/publicsuffixlist.js';
import * as s14e from './engine/js/s14e-serializer.js';
import { makeApi } from './adapter/snfe-adapter.mjs';

const dnr = chrome.declarativeNetRequest;
const events = [];
const matched = [];
const record = name => details => {
    events.push({
        ev: name, url: details.url, type: details.type, tabId: details.tabId,
        frameId: details.frameId, parentFrameId: details.parentFrameId,
        initiator: details.initiator, documentId: details.documentId,
        frameType: details.frameType, error: details.error,
        statusCode: details.statusCode, ip: details.ip,
    });
};
const filter = { urls: [ '<all_urls>' ] };
chrome.webRequest.onBeforeRequest.addListener(record('onBeforeRequest'), filter);
chrome.webRequest.onHeadersReceived.addListener(record('onHeadersReceived'), filter, [ 'responseHeaders' ]);
chrome.webRequest.onCompleted.addListener(record('onCompleted'), filter);
chrome.webRequest.onErrorOccurred.addListener(record('onErrorOccurred'), filter);
dnr.onRuleMatchedDebug?.addListener(info => {
    matched.push({ url: info.request.url, ruleId: info.rule.ruleId, rulesetId: info.rule.rulesetId, tabId: info.request.tabId });
});

globalThis.probeStatic = async () => {
    const out = { dnrConstants: {}, api: {} };
    for ( const k of Object.keys(dnr) ) {
        if ( typeof dnr[k] === 'number' ) { out.dnrConstants[k] = dnr[k]; }
    }
    out.availableStaticRuleCount = await dnr.getAvailableStaticRuleCount();
    out.api.onRuleMatchedDebug = typeof dnr.onRuleMatchedDebug;
    out.api.webRequest_filterResponseData = typeof chrome.webRequest.filterResponseData;
    out.api.dns = typeof chrome.dns;
    out.api.publicSuffix = typeof (globalThis.browser?.publicSuffix ?? chrome.publicSuffix);
    out.api.proxy_settings = typeof chrome.proxy?.settings?.set;
    out.api.runtime_connectNative = typeof chrome.runtime.connectNative;
    out.api.offscreen = typeof chrome.offscreen?.createDocument;
    try {
        await chrome.userScripts.getScripts();
        out.api.userScripts = 'available';
    } catch (e) {
        out.api.userScripts = `unavailable: ${e?.message ?? e}`;
    }
    if ( chrome.userScripts === undefined ) { out.api.userScripts = 'undefined'; }
    try {
        // Leave the listener installed: the runner checks whether it has any effect.
        chrome.webRequest.onBeforeRequest.addListener(
            ( ) => ({ cancel: true }),
            { urls: [ '*://*/webrequest-cancel.js' ] },
            [ 'blocking' ]
        );
        out.api.webRequestBlockingListener = 'addListener did not throw';
    } catch (e) {
        out.api.webRequestBlockingListener = `rejected: ${e?.message ?? e}`;
    }
    return out;
};

globalThis.probeEvents = () => ({ events: events.splice(0), matched: matched.splice(0) });

globalThis.probeSessionRules = async rules => {
    const old = await dnr.getSessionRules();
    await dnr.updateSessionRules({ removeRuleIds: old.map(r => r.id), addRules: rules });
    return (await dnr.getSessionRules()).length;
};

globalThis.probeProxy = async pac => {
    if ( pac === null ) {
        await chrome.proxy.settings.clear({ scope: 'regular' });
    } else {
        await chrome.proxy.settings.set({
            scope: 'regular',
            value: { mode: 'pac_script', pacScript: { data: pac } },
        });
    }
    const cur = await chrome.proxy.settings.get({});
    return { mode: cur.value.mode, levelOfControl: cur.levelOfControl };
};

globalThis.probeReload = () => { chrome.runtime.reload(); };

globalThis.probeEngine = async () => {
    const api = makeApi({ sfp, io, snfeMod, ctxMod, textMod, pslMod, s14e });
    const text = async p => (await fetch(chrome.runtime.getURL(p))).text();
    const names = JSON.parse(await text('lists/index.json'));
    const t0 = performance.now();
    api.initPSL(await text('lists/psl.dat'));
    const lists = [];
    for ( const n of names ) {
        lists.push({ name: n.name, trusted: n.trusted, raw: await text(`lists/${n.file}`) });
    }
    const t1 = performance.now();
    const engine = await api.createEngine(lists);
    const t2 = performance.now();
    const ser = await engine.serialize();
    const t3 = performance.now();
    await chrome.storage.local.set({ snapshot: ser });
    const t4 = performance.now();
    const { snapshot } = await chrome.storage.local.get('snapshot');
    const t5 = performance.now();
    const restored = await api.restoreEngine(snapshot);
    const t6 = performance.now();
    const cases = [
        [ 'https://example.com/', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script' ],
        [ 'https://example.com/', 'https://www.google-analytics.com/analytics.js', 'script' ],
        [ 'https://example.com/', 'https://example.com/style.css', 'stylesheet' ],
    ];
    const decisions = cases.map(([ originURL, url, type ]) => restored.matchRequest({ originURL, url, type }));
    const N = 20000;
    const t7 = performance.now();
    for ( let i = 0; i < N; i++ ) {
        const c = cases[i % cases.length];
        restored.matchRequest({ originURL: c[0], url: `${c[1]}?i=${i}`, type: c[2] });
    }
    const t8 = performance.now();
    return {
        context: typeof ServiceWorkerGlobalScope !== 'undefined' ? 'service_worker' : 'document',
        filterCount: restored.getFilterCount(), decisions,
        fetch_lists_ms: Math.round(t1 - t0), compile_ms: Math.round(t2 - t1),
        serialize_ms: Math.round(t3 - t2), storage_write_ms: Math.round(t4 - t3),
        storage_read_ms: Math.round(t5 - t4), restore_ms: Math.round(t6 - t5),
        snapshot_chars: ser.length,
        match_us_per_request: Math.round((t8 - t7) / N * 1000 * 10) / 10,
    };
};
