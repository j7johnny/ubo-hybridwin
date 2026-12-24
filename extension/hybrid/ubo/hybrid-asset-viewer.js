/*
    uBO Hybrid — what stands in for uBlock Origin's filter list viewer.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Reads only what is in the package: rulesets/ruleset-details.json.

    With "subscribe=1" (from the context menu entry "Subscribe to filter
    list…", as upstream): shows the address the link named and asks. Nothing
    is fetched before the button is pressed; then uBO Lite's own import of
    lists does the rest, as the "Import" box of the Filter lists pane does.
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
const params = new URL(location.href).searchParams;
const subscribing = external && params.get('subscribe') !== null;
if ( subscribing ) {
    const title = params.get('title') ?? '';
    $('#name').textContent = title !== '' && title !== '?' ? title : id;
    document.title = $('#name').textContent;
}
$('#note').textContent = subscribing
    ? (zh
        ? '這個連結提供一份過濾清單。訂閱後，擴充功能會自行從下面的位址下載這份清單並定期更新；該伺服器會看到您的 IP 位址。清單裡的外觀規則與 scriptlet 需要在 chrome://extensions 本擴充功能的「詳細資料」開啟「允許使用者指令碼」才會生效。'
        : 'This link offers a filter list. If you subscribe, the extension itself downloads the list from the address below, now and again later to keep it current; that server sees your IP address. Cosmetic filters and scriptlets of the list need “Allow User Scripts” switched on for this extension in chrome://extensions.')
    : external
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

if ( subscribing ) {
    const button = $('#subscribeButton'), status = $('#subscribeStatus');
    const isSubscribed = async ( ) => ((await chrome.runtime.sendMessage({ what: 'getImportedLists' }).catch(( ) => [])) ?? []).some(l => l.id === id || l.url === id);
    const show = subscribed => {
        button.hidden = subscribed;
        status.textContent = subscribed ? (zh ? '已訂閱。可在「過濾規則清單」分頁管理或移除。' : 'Subscribed. Manage or remove it on the Filter lists pane.') : '';
    };
    button.textContent = chrome.i18n.getMessage('subscribeButton') || (zh ? '訂閱' : 'Subscribe');
    $('#subscribe').hidden = false;
    if ( /^https:\/\//.test(id) === false ) {
        button.hidden = true;
        status.textContent = zh ? '只能訂閱 https 位址的清單。' : 'Only lists at an https address can be subscribed to.';
    } else {
        show(await isSubscribed());
        button.addEventListener('click', async ( ) => {
            button.disabled = true;
            status.textContent = zh ? '下載中…' : 'Fetching…';
            await chrome.runtime.sendMessage({ what: 'importFilterList', url: id }).catch(( ) => {});
            const done = await isSubscribed();
            button.disabled = false;
            show(done);
            if ( done === false ) { status.textContent = zh ? '沒有成功：無法下載，或內容不是過濾清單。' : 'That did not work: the list could not be fetched, or it is not a filter list.'; }
        });
    }
}
