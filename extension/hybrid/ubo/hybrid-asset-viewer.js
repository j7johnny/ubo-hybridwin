/*
    uBO Hybrid — what stands in for uBlock Origin's filter list viewer.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Reads only what is in the package: rulesets/ruleset-details.json.
*/

const zh = chrome.i18n.getUILanguage().toLowerCase().startsWith('zh');
const id = new URL(location.href).searchParams.get('url') ?? '';
const $ = sel => document.querySelector(sel);

const fact = (name, value, href) => {
    if ( value === undefined || value === '' ) { return; }
    const dt = document.createElement('dt');
    dt.textContent = name;
    const dd = document.createElement('dd');
    if ( href ) {
        const a = document.createElement('a');
        a.href = href; a.textContent = value; a.target = '_blank'; a.rel = 'noopener noreferrer';
        dd.append(a);
    } else {
        dd.textContent = value;
    }
    $('#facts').append(dt, dd);
};

const details = await fetch(chrome.runtime.getURL('rulesets/ruleset-details.json')).then(r => r.json()).catch(( ) => []);
const list = details.find(r => r.id === id);

document.title = list?.name ?? id;
$('#name').textContent = list?.name ?? id;
const external = list === undefined && /^https?:\/\//.test(id);
$('#note').textContent = external
    ? (zh ? '這是匯入的清單，由擴充功能自行下載。清單的原文在下面的位址。' : 'This is an imported list, which the extension downloads itself. The list’s text is at the address below.')
    : list === undefined
    ? (zh ? '這個套件裡沒有這份清單的資料。' : 'This package has nothing about this list.')
    : (zh
        ? '這份清單是在建置時編譯進擴充功能的，套件內沒有清單原文可以顯示。清單的原文請到它的網站查看。'
        : 'This list was compiled into the extension when it was built; the package does not hold the list’s text. See the list’s own site for it.');
if ( external ) { fact(zh ? '位址' : 'Address', id, id); }
if ( list !== undefined ) {
    const https = typeof list.homeURL === 'string' && /^https:\/\//.test(list.homeURL) ? list.homeURL : undefined;
    fact(zh ? '網站' : 'Home', https, https);
    fact(zh ? '識別名稱' : 'Identifier', list.id);
    fact(zh ? '過濾規則' : 'Filters', list.filters ? `${list.filters.accepted} / ${list.filters.total}` : undefined);
    fact(zh ? '網路規則（DNR）' : 'Network rules (DNR)', list.rules ? String(list.rules.total) : undefined);
    fact(zh ? '外觀規則' : 'Cosmetic filters', list.css ? `${list.css.specific} + ${list.css.generic}` : undefined);
}
