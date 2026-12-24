/*
    uBO Hybrid — "live" lists: uBO Lite's own imported-list machinery, used to
    follow lists published by the uBlock Origin project between releases.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    uBO Lite fetches, converts and periodically refreshes imported lists by
    itself. The only thing added here is a way to refresh one on request.
*/

import { registerUserScripts, updateCompiledFilters } from '../js/compiled-filters.js';
import { getImportedLists } from '../js/imported-lists.js';
import { updateUserRules } from '../js/ruleset-manager.js';

async function refresh(url) {
    const lists = await getImportedLists();
    if ( lists.some(l => l.id === url && l.enabled) === false ) { return false; }
    // Dropping the compiled copy makes uBO Lite fetch and compile the list again.
    await chrome.storage.local.remove(`rulesets.imported.compiled.${url}`);
    await updateCompiledFilters();
    await Promise.all([ registerUserScripts(), updateUserRules() ]);
    return true;
}

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:live:refresh' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    refresh(String(request.url ?? '')).then(callback, e => { console.error('[hybrid live]', e); callback(false); });
    return true;
});

globalThis.hybridLive = { refresh };
