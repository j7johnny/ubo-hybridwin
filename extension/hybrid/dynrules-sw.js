/*
    uBO Hybrid — dynamic filtering rules ("My rules"), service worker side.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    As in uBlock Origin there are two rule sets: the permanent one, which the
    user saved, and the session one, which is what is enforced right now and
    which the popup's firewall pane edits. The session set starts as a copy
    of the permanent set each browser session.

    Rules are kept as text, compiled with dynrules.js (which asks upstream's
    dynamic filtering engine for every decision) and installed as DNR dynamic
    rules. The browser enforces them; nothing here runs per request.
*/

import DynamicHostRuleFiltering from './engine/js/dynamic-net-filtering.js';
import { DYNAMIC_ID_BASE, DYNAMIC_ID_END, compileDynamicRules } from './dynrules.js';

const dnr = chrome.declarativeNetRequest;
const KEY_TEXT = 'hybrid.dynrules.text';
const KEY_SESSION = 'hybrid.dynrules.session';
const ours = rule => rule.id >= DYNAMIC_ID_BASE && rule.id <= DYNAMIC_ID_END;
let chain = Promise.resolve();
const serial = fn => { const run = chain.then(fn); chain = run.catch(( ) => {}); return run; };

async function readTexts() {
    const permanent = (await chrome.storage.local.get(KEY_TEXT))[KEY_TEXT] ?? '';
    const session = (await chrome.storage.session.get(KEY_SESSION))[KEY_SESSION] ?? permanent;
    return { permanent, session };
}

// Enforce `text` (one DNR update: the old set is replaced atomically).
async function enforce(text) {
    const compiled = compileDynamicRules(text, DynamicHostRuleFiltering);
    const removeRuleIds = (await dnr.getDynamicRules()).filter(ours).map(r => r.id);
    await dnr.updateDynamicRules({ removeRuleIds, addRules: compiled.rules });
    return {
        accepted: compiled.accepted, rejected: compiled.rejected, unsupported: compiled.unsupported,
        installedRules: compiled.rules.length,
    };
}

const engineFrom = text => { const e = new DynamicHostRuleFiltering(); e.fromString(text); return e; };

const api = {
    async getState() {
        await chain;
        const { permanent, session } = await readTexts();
        const installedRules = (await dnr.getDynamicRules()).filter(ours).length;
        return { text: permanent, sessionText: session, sessionDiffers: session !== permanent, installedRules };
    },
    // Replace the whole permanent rule set and enforce it. An empty text removes every rule.
    setRules(text) {
        return serial(async ( ) => {
            const t = typeof text === 'string' ? text : '';
            const r = await enforce(t);
            await chrome.storage.local.set({ [KEY_TEXT]: t });
            await chrome.storage.session.set({ [KEY_SESSION]: t });
            return r;
        });
    },
    // Used by the popup's firewall pane: `change` receives upstream engine
    // objects for the session and permanent sets and may modify either.
    edit(change) {
        return serial(async ( ) => {
            const before = await readTexts();
            const session = engineFrom(before.session);
            const permanent = engineFrom(before.permanent);
            const norm = { session: session.toString(), permanent: permanent.toString() };
            const result = await change({ session, permanent });
            const after = { session: session.toString(), permanent: permanent.toString() };
            if ( after.session !== norm.session ) {
                await enforce(after.session);
                await chrome.storage.session.set({ [KEY_SESSION]: after.session });
            }
            if ( after.permanent !== norm.permanent ) {
                // Keep the lines the engine does not hold (comments, rule kinds not supported here).
                const probe = new DynamicHostRuleFiltering();
                const extras = before.permanent.split('\n').filter(line => line.trim() !== '' && probe.addFromRuleParts(line.trim().split(/\s+/)) !== true);
                await chrome.storage.local.set({ [KEY_TEXT]: [ after.permanent, ...extras ].filter(t => t !== '').join('\n') });
            }
            return result;
        });
    },
    // Read-only access to both sets as upstream engine objects.
    async engines() {
        await chain;
        const t = await readTexts();
        return { session: engineFrom(t.session), permanent: engineFrom(t.permanent) };
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( typeof request?.what !== 'string' || request.what.startsWith('hybrid:dyn:') === false ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const name = request.what.slice('hybrid:dyn:'.length);
    if ( name !== 'getState' && name !== 'setRules' ) { return; }
    api[name](request.arg).then(callback, e => callback({ error: String(e?.message ?? e) }));
    return true;
});

// A new browser session starts from the permanent rules: if what is enforced
// was left over from session-only edits, put the permanent set back.
chrome.runtime.onStartup.addListener(( ) => {
    serial(async ( ) => {
        const permanent = (await chrome.storage.local.get(KEY_TEXT))[KEY_TEXT] ?? '';
        await chrome.storage.session.remove(KEY_SESSION);
        await enforce(permanent);
    });
});

export { api as dynStore };

// For automated tests driving the service worker directly.
globalThis.hybridDyn = api;
