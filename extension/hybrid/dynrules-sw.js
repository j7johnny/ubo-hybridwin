/*
    uBO Hybrid — "My rules": dynamic filtering rules, URL rules and per-site
    switches, service worker side.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    As in uBlock Origin there are two rule sets: the permanent one, which the
    user saved, and the session one, which is what is enforced right now and
    which the popup edits. The session set starts as a copy of the permanent
    set each browser session.

    Rules are kept as text and held in upstream's own objects
    (DynamicHostRuleFiltering, DynamicURLRuleFiltering, HnSwitches). They are
    compiled (dynrules.js, urlrules.js, switches.js) and installed as DNR dynamic rules plus, for some switches,
    content scripts. The browser enforces them; nothing here runs per request.
*/

import DynamicHostRuleFiltering from './engine/js/dynamic-net-filtering.js';
import HnSwitches from './engine/js/hnswitches.js';
import DynamicURLRuleFiltering from './engine/js/url-net-filtering.js';
import { DYNAMIC_ID_BASE, DYNAMIC_ID_END, compileDynamicRules } from './dynrules.js';
import { SWITCH_ID_BASE, SWITCH_ID_END, compileSwitches } from './switches.js';
import { compileUrlRules, looksLikeUrlRule } from './urlrules.js';
import { getUboSettings, onUboSettingChanged } from './settings-sw.js';
import { getFilteringModeDetails } from '../js/mode-manager.js';

const dnr = chrome.declarativeNetRequest;
const KEY_TEXT = 'hybrid.dynrules.text';
const KEY_SESSION = 'hybrid.dynrules.session';
const KEY_PLAN = 'hybrid.switches.plan';
const KEY_ENFORCED = 'hybrid.dynrules.enforced';   // session: { trusted } of the last enforce()
const ours = rule => (rule.id >= DYNAMIC_ID_BASE && rule.id <= DYNAMIC_ID_END) || (rule.id >= SWITCH_ID_BASE && rule.id <= SWITCH_ID_END);
const isSwitchLine = line => /^[a-z-]+:\s+\S+\s+\S+$/.test(line.trim());
let chain = Promise.resolve();
const serial = fn => { const run = chain.then(fn); chain = run.catch(( ) => {}); return run; };
const planListeners = new Set();

async function readTexts() {
    const permanent = (await chrome.storage.local.get(KEY_TEXT))[KEY_TEXT] ?? '';
    const session = (await chrome.storage.session.get(KEY_SESSION))[KEY_SESSION] ?? permanent;
    return { permanent, session };
}

function setFrom(text) {
    const firewall = new DynamicHostRuleFiltering();
    firewall.fromString(text);
    const switches = new HnSwitches();
    switches.fromString(text);
    const urlFiltering = new DynamicURLRuleFiltering();
    urlFiltering.fromString(text);
    return { firewall, switches, urlFiltering };
}
// Sites with no filtering ("trusted") must not be touched by any of these
// rules. uBO Lite's own allow-all rule for such sites outranks ours, but
// measured in Chrome it does not always reach a page's earliest requests
// (about 1 visit in 8 for a script on a trivial page). So the trusted
// hostnames are excluded in the rules themselves.
async function trustedHostnames() {
    const details = await getFilteringModeDetails();
    return [ ...(details.none ?? []) ].filter(h => h !== 'all-urls' && h !== '*').sort();
}
function exemptTrusted(rules, trusted) {
    if ( trusted.length === 0 ) { return rules; }
    for ( const rule of rules ) {
        const c = rule.condition;
        if ( (c.resourceTypes ?? []).includes('main_frame') ) {
            c.excludedRequestDomains = [ ...new Set([ ...(c.excludedRequestDomains ?? []), ...trusted ]) ];
        } else {
            c.excludedTopDomains = [ ...new Set([ ...(c.excludedTopDomains ?? []), ...trusted ]) ];
        }
    }
    return rules;
}

// uBO Lite trusts a site with one rule that allows everything a trusted
// document asks for (`allowAllRequests` on the document's own request). Chrome
// applies that to the document's earliest requests with a race: measured, a
// filter list rule still stops one in roughly one visit out of ten. This rule
// says the same thing in a way that does not depend on the document having
// been seen first: any request whose top-level site is trusted is allowed.
// Same priority and same coverage (subdomains included) as uBO Lite's rule,
// which stays in place.
export const TRUSTED_ALLOW_ID = 5099999;
const TRUSTED_ALLOW_PRIORITY = 2000000;
const trustedAllowRule = trusted => ({
    id: TRUSTED_ALLOW_ID,
    priority: TRUSTED_ALLOW_PRIORITY,
    action: { type: 'allow' },
    condition: { topDomains: trusted },
});

const textOf = set => [ set.firewall.toString(), set.urlFiltering.toString(), set.switches.toString() ].filter(t => t !== '').join('\n');

// Enforce `text`: one DNR update replaces the old rules atomically; content
// scripts are re-registered only when what they need has changed.
async function enforce(text) {
    const lines = text.split('\n');
    const set = setFrom(text);
    // URL rules go to their own compiler; a line shaped like one that the engine
    // did not take (unknown action, a document type) is counted as rejected.
    const isUrlLine = l => looksLikeUrlRule(l.trim().split(/\s+/));
    const urlLines = lines.filter(isUrlLine);
    const urlProbe = new DynamicURLRuleFiltering();
    const urlRejected = urlLines.map(l => l.trim()).filter(l => urlProbe.addFromRuleParts(l.split(/\s+/)) !== true);
    const url = compileUrlRules(set.urlFiltering);
    const compiled = compileDynamicRules(lines.filter(l => isSwitchLine(l) === false && isUrlLine(l) === false).join('\n'), DynamicHostRuleFiltering);
    const sw = compileSwitches(set.switches, { largeMediaKB: (await getUboSettings()).largeMediaSize });
    const removeRuleIds = (await dnr.getDynamicRules()).filter(ours).map(r => r.id);
    const trusted = await trustedHostnames();
    await dnr.updateDynamicRules({
        removeRuleIds: [ ...removeRuleIds, TRUSTED_ALLOW_ID ],
        addRules: [ ...exemptTrusted([ ...compiled.rules, ...url.rules, ...sw.rules ], trusted), ...(trusted.length !== 0 ? [ trustedAllowRule(trusted) ] : []) ],
    });
    await chrome.storage.session.set({ [KEY_ENFORCED]: { trusted: trusted.join(' ') } });
    const before = JSON.stringify((await chrome.storage.session.get(KEY_PLAN))[KEY_PLAN] ?? null);
    if ( JSON.stringify(sw.plan) !== before ) {
        await chrome.storage.session.set({ [KEY_PLAN]: sw.plan });
        // Not awaited: listeners read the plan back through plan(), which waits for this update to finish.
        for ( const fn of planListeners ) { Promise.resolve().then(( ) => fn(sw.plan, JSON.parse(before))).catch(e => console.error('[hybrid switches]', e)); }
    }
    const switchLines = set.switches.toArray().length;
    return {
        accepted: compiled.accepted + url.accepted + switchLines - sw.unsupported.length,
        rejected: [ ...compiled.rejected, ...urlRejected ],
        unsupported: [ ...compiled.unsupported, ...url.unsupported, ...sw.unsupported.map(line => ({ line, reason: 'switch not available in this build' })) ],
        installedRules: compiled.rules.length + url.rules.length + sw.rules.length,
    };
}

const api = {
    async getState() {
        await chain;
        const { permanent, session } = await readTexts();
        const installedRules = (await dnr.getDynamicRules()).filter(ours).length;
        return { text: permanent, sessionText: session, sessionDiffers: textOf(setFrom(session)) !== textOf(setFrom(permanent)), installedRules };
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
    // `change` receives upstream objects for the session and permanent sets
    // ({ firewall, switches, urlFiltering } each) and may modify either.
    edit(change) {
        return serial(async ( ) => {
            const before = await readTexts();
            const session = setFrom(before.session);
            const permanent = setFrom(before.permanent);
            const norm = { session: textOf(session), permanent: textOf(permanent) };
            const result = await change({ session, permanent });
            const after = { session: textOf(session), permanent: textOf(permanent) };
            if ( after.session !== norm.session ) {
                await enforce(after.session);
                await chrome.storage.session.set({ [KEY_SESSION]: after.session });
            }
            if ( after.permanent !== norm.permanent ) {
                // Keep the lines neither object holds (comments, rule kinds not supported here).
                const probe = setFrom('');
                const extras = before.permanent.split('\n').filter(line => {
                    const parts = line.trim().split(/\s+/);
                    return line.trim() !== '' && probe.firewall.addFromRuleParts(parts) !== true && probe.switches.addFromRuleParts(parts) !== true && probe.urlFiltering.addFromRuleParts(parts) !== true;
                });
                await chrome.storage.local.set({ [KEY_TEXT]: [ after.permanent, ...extras ].filter(t => t !== '').join('\n') });
            }
            return result;
        });
    },
    // Read-only access to both sets as upstream objects.
    async sets() {
        await chain;
        const t = await readTexts();
        return { session: setFrom(t.session), permanent: setFrom(t.permanent) };
    },
    // What content scripts need for the switches (see switches.js).
    async plan() {
        await chain;
        const stored = (await chrome.storage.session.get(KEY_PLAN))[KEY_PLAN];
        if ( stored ) { return stored; }
        return compileSwitches(setFrom((await readTexts()).session).switches).plan;
    },
    onPlanChanged(fn) { planListeners.add(fn); },
    // Called whenever uBO Lite's filtering modes may have changed: recompile if
    // the set of trusted sites is no longer the one the rules were built with.
    async trustedMayHaveChanged() {
        const enforced = (await chrome.storage.session.get(KEY_ENFORCED))[KEY_ENFORCED];
        if ( enforced !== undefined && (await trustedHostnames()).join(' ') === enforced.trusted ) { return false; }
        await serial(async ( ) => { await enforce((await readTexts()).session); });
        return true;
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

// The size limit of the large-media switch is part of the compiled rules.
onUboSettingChanged(name => {
    if ( name !== 'largeMediaSize' ) { return; }
    return serial(async ( ) => { await enforce((await readTexts()).session); });
});

// Session storage is empty after the browser starts and after the extension is
// reloaded or updated, while the browser keeps dynamic rules. In both cases what
// is enforced must become the permanent set again (the session set is gone).
serial(async ( ) => {
    const enforced = (await chrome.storage.session.get(KEY_ENFORCED))[KEY_ENFORCED];
    if ( enforced === undefined ) { await enforce((await readTexts()).session); }
});

export { api as dynStore };

// For automated tests driving the service worker directly.
globalThis.hybridDyn = api;
