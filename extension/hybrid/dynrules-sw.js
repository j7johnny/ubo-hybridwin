/*
    uBO Hybrid — dynamic filtering rules ("My rules"), service worker side.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Stores the user's rules as text, compiles them with dynrules.js (which asks
    upstream's dynamic filtering engine for every decision) and installs the
    result as DNR dynamic rules. The browser enforces them; nothing here runs
    per request.
*/

import DynamicHostRuleFiltering from './engine/js/dynamic-net-filtering.js';
import { DYNAMIC_ID_BASE, DYNAMIC_ID_END, compileDynamicRules } from './dynrules.js';

const dnr = chrome.declarativeNetRequest;
const KEY_TEXT = 'hybrid.dynrules.text';
const ours = rule => rule.id >= DYNAMIC_ID_BASE && rule.id <= DYNAMIC_ID_END;
let chain = Promise.resolve();

async function install(text) {
    const compiled = compileDynamicRules(text, DynamicHostRuleFiltering);
    const removeRuleIds = (await dnr.getDynamicRules()).filter(ours).map(r => r.id);
    // One call: the old set is replaced by the new one atomically.
    await dnr.updateDynamicRules({ removeRuleIds, addRules: compiled.rules });
    await chrome.storage.local.set({ [KEY_TEXT]: text });
    return {
        accepted: compiled.accepted, rejected: compiled.rejected, unsupported: compiled.unsupported,
        installedRules: compiled.rules.length,
    };
}

const api = {
    async getState() {
        await chain;
        const text = (await chrome.storage.local.get(KEY_TEXT))[KEY_TEXT] ?? '';
        const installedRules = (await dnr.getDynamicRules()).filter(ours).length;
        return { text, installedRules };
    },
    // Replace the whole rule set. An empty text removes every rule.
    setRules(text) {
        const run = chain.then(( ) => install(typeof text === 'string' ? text : ''));
        chain = run.catch(( ) => {});
        return run;
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( typeof request?.what !== 'string' || request.what.startsWith('hybrid:dyn:') === false ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = api[request.what.slice('hybrid:dyn:'.length)];
    if ( typeof fn !== 'function' ) { return; }
    fn(request.arg).then(callback, e => callback({ error: String(e?.message ?? e) }));
    return true;
});

// For automated tests driving the service worker directly.
globalThis.hybridDyn = api;
