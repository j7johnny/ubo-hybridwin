/*
    uBO Hybrid — entity-domain rules (service worker side).
    Unofficial; not affiliated with uBlock Origin.

    Filters such as `||ads.example^$domain=name.*` apply on `name.<any public
    suffix>`. declarativeNetRequest (DNR) cannot express that, so upstream's
    converter drops the condition. Here, when a tab or frame navigates to a
    host that matches one of those names, the corresponding rules are added as
    DNR *dynamic* rules for that concrete site. (Dynamic rather than session
    rules: measured in Chrome 158, adding one session rule took about 170 ms
    next to uBO Lite's own session rules, a dynamic rule about 25 ms. The
    rule must be in place before the page requests its subresources.) The rules themselves were
    produced at build time by upstream's own filter-to-DNR converter.

    The browser enforces the rules; this module only installs them.

    License: GPL-3.0-or-later.
*/

import publicSuffixList from './engine/lib/publicsuffixlist/publicsuffixlist.js';
import { ENTITY_DATA_ID, ENTITY_NAMES, ENTITY_RULES } from './entity/data.js';
import { MODE_NONE, getFilteringMode } from '../js/mode-manager.js';

const dnr = chrome.declarativeNetRequest;
const KEY_ENABLED = 'hybrid.entity.enabled';
const KEY_RULESETS = 'hybrid.entity.rulesets';
// Dynamic rule IDs reserved for this feature. uBO Lite uses IDs below
// 5,000,000 and from 8,000,000 upward for its own dynamic rules.
const ID_BASE = 7000000;
const ID_END = 7999999;
const MAX_SITES = 500;
const REFRESH_MS = 30000;

const state = {
    enabled: true, key: null, byName: new Map(), pslReady: false, bootedAt: 0,
    installed: null, nextId: ID_BASE,
    stats: { navigations: 0, sitesInstalled: 0, rulesInstalled: 0, lastInstallMs: null, lastError: null },
};
let chain = Promise.resolve();

const fetchText = async path => (await fetch(chrome.runtime.getURL(path))).text();
const toASCII = hn => {
    try { return new URL(`http://${hn}/`).hostname; } catch { return hn; }
};
const ours = rule => rule.id >= ID_BASE && rule.id <= ID_END;

async function removeAll() {
    const ids = (await dnr.getDynamicRules()).filter(ours).map(r => r.id);
    if ( ids.length !== 0 ) { await dnr.updateDynamicRules({ removeRuleIds: ids }); }
    state.installed = new Set();
    state.nextId = ID_BASE;
}

// Which sites already have their rules, read once per service worker life.
async function readInstalled() {
    const current = (await dnr.getDynamicRules()).filter(ours);
    state.installed = new Set(current.map(r => r.condition.initiatorDomains?.[0]));
    state.nextId = current.reduce((max, r) => Math.max(max, r.id), ID_BASE - 1) + 1;
}

// Everything the navigation handler needs, read once per service worker life
// and refreshed occasionally: the setting and which rulesets are enabled.
async function boot() {
    const [ stored, enabledRulesets ] = await Promise.all([
        chrome.storage.local.get([ KEY_ENABLED, KEY_RULESETS ]),
        dnr.getEnabledRulesets(),
        state.installed === null ? readInstalled() : undefined,
    ]);
    state.enabled = stored[KEY_ENABLED] !== false;
    const ids = enabledRulesets.filter(id => ENTITY_RULES[id] !== undefined).sort();
    const key = `${ENTITY_DATA_ID}:${ids.join(',')}`;
    // Rules installed from other data, for other rulesets, or while the
    // feature is now off are no longer valid.
    if ( stored[KEY_RULESETS] !== key || state.enabled === false ) {
        if ( state.installed.size !== 0 || stored[KEY_RULESETS] !== key ) { await removeAll(); }
        await chrome.storage.local.set({ [KEY_RULESETS]: key });
    }
    if ( key !== state.key ) {
        const byName = new Map();
        for ( const id of ids ) {
            for ( const t of ENTITY_RULES[id] ) {
                for ( const name of t.names ) {
                    if ( byName.has(name) === false ) { byName.set(name, []); }
                    byName.get(name).push(t.rule);
                }
            }
        }
        state.byName = byName;
        state.key = key;
    }
    state.bootedAt = Date.now();
}
let booting = boot();
const ready = ( ) => {
    if ( Date.now() - state.bootedAt > REFRESH_MS && state.bootedAt !== 0 ) {
        state.bootedAt = 0;
        booting = booting.then(boot, boot);
    }
    return booting;
};

async function ensurePSL() {
    if ( state.pslReady ) { return; }
    // The diagnostics module may already have parsed it: same module instance.
    if ( publicSuffixList.getPublicSuffix('example.co.uk') !== 'co.uk' ) {
        publicSuffixList.parse(await fetchText('hybrid/shadow/psl.dat'), toASCII);
    }
    state.pslReady = true;
}

// Sites (`name.<public suffix>`) of this hostname that have entity rules.
// A single trailing label is always a public suffix, so the common case
// (`name.com`) needs no public suffix list; only multi-label suffixes
// (`name.co.uk`) are checked against the list.
async function matchingSites(hostname) {
    const labels = hostname.split('.');
    const sites = [];
    for ( let j = labels.length - 1; j >= 1; j-- ) {
        const rest = labels.slice(j).join('.');
        for ( let i = j - 1; i >= 0; i-- ) {
            const name = labels.slice(i, j).join('.');
            const rules = state.byName.get(name);
            if ( rules === undefined ) { continue; }
            if ( j !== labels.length - 1 ) {
                await ensurePSL();
                if ( publicSuffixList.getPublicSuffix(hostname) !== rest ) { continue; }
            } else if ( state.pslReady && publicSuffixList.getPublicSuffix(hostname) !== rest ) {
                continue;
            }
            sites.push({ site: `${name}.${rest}`, rules });
        }
    }
    return sites;
}

async function install(hostname, t0) {
    await ready();
    if ( state.enabled === false || state.byName.size === 0 ) { return; }
    const wanted = await matchingSites(hostname);
    if ( wanted.length === 0 ) { return; }
    const { installed } = state;
    // A site the user set to "no filtering" gets no entity rules at all, and
    // loses the ones it has. uBO Lite's own allow-all rule for such sites does
    // outrank ours, but measured in Chrome 158 it does not always reach the
    // first requests of a page (roughly 1 visit in 10 on a trivial page).
    let mode;
    try { mode = await getFilteringMode(hostname); } catch { mode = undefined; }
    if ( mode === MODE_NONE ) {
        const sites = new Set(wanted.map(w => w.site));
        const removeRuleIds = (await dnr.getDynamicRules()).filter(ours)
            .filter(r => sites.has(r.condition.initiatorDomains?.[0])).map(r => r.id);
        if ( removeRuleIds.length !== 0 ) {
            await dnr.updateDynamicRules({ removeRuleIds });
            for ( const site of sites ) { installed.delete(site); }
        }
        return;
    }
    const addRules = [];
    for ( const { site, rules } of wanted ) {
        if ( installed.has(site) ) { continue; }
        if ( installed.size >= MAX_SITES ) { state.stats.lastError = 'site limit reached'; break; }
        installed.add(site);
        state.stats.sitesInstalled += 1;
        for ( const rule of rules ) {
            if ( state.nextId > ID_END ) { break; }
            addRules.push({
                id: state.nextId++, priority: rule.priority, action: rule.action,
                condition: { ...rule.condition, initiatorDomains: [ site ] },
            });
        }
    }
    if ( addRules.length === 0 ) { return; }
    await dnr.updateDynamicRules({ addRules });
    state.stats.rulesInstalled += addRules.length;
    state.stats.lastInstallMs = Math.round(performance.now() - t0);
}

function onBeforeNavigate(details) {
    let hostname;
    try { hostname = new URL(details.url).hostname; } catch { return; }
    state.stats.navigations += 1;
    // One update at a time: rule IDs are allocated from the current rule list.
    const t0 = performance.now();
    chain = chain.then(( ) => install(hostname, t0)).catch(e => {
        state.stats.lastError = String(e?.message ?? e).slice(0, 200);
    });
}

// The service worker is only woken for hosts that contain one of the known
// names as a whole label; everything else never reaches this code.
if ( ENTITY_NAMES.length !== 0 ) {
    chrome.webNavigation.onBeforeNavigate.addListener(onBeforeNavigate, {
        // hostPrefix covers `name.tld`; hostContains covers `sub.name.tld`.
        // (Measured in Chrome 158/159: hostContains '.name.' alone does not
        // match a host that starts with the name.)
        url: ENTITY_NAMES.flatMap(name => [ { hostPrefix: `${name}.` }, { hostContains: `.${name}.` } ]),
    });
}

const api = {
    async getState() {
        await chain;
        await ready();
        const rules = (await dnr.getDynamicRules()).filter(ours);
        return {
            enabled: state.enabled, names: ENTITY_NAMES.length,
            installedRules: rules.length,
            installedSites: [ ...new Set(rules.map(r => r.condition.initiatorDomains?.[0])) ].sort(),
            stats: state.stats,
        };
    },
    async setEnabled(enabled) {
        await chain;
        await ready();
        state.enabled = enabled === true;
        await chrome.storage.local.set({ [KEY_ENABLED]: state.enabled });
        if ( state.enabled === false ) { await removeAll(); }
        return api.getState();
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( typeof request?.what !== 'string' || request.what.startsWith('hybrid:entity:') === false ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = api[request.what.slice('hybrid:entity:'.length)];
    if ( typeof fn !== 'function' ) { return; }
    fn(request.arg).then(callback, e => callback({ error: String(e?.message ?? e) }));
    return true;
});

// For automated tests driving the service worker directly.
globalThis.hybridEntity = api;
