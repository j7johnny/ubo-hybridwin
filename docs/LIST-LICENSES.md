# Filter-list licences: what was verified (57 lists)

This is a reading of published licence texts, not legal advice. Per-list detail and evidence URLs are in `verified.json` next to this file.

## Counts

| Verdict | Lists |
|---|---|
| compatible | 36 |
| compatible-with-conditions | 17 |
| unclear | 3 |
| incompatible | 1 |

## Not plainly "compatible"

### Incompatible (1)

- **pol-0** (Official Polish filters): CC BY-NC-SA 4.0, confirmed in the repo LICENSE and the list header. The NonCommercial term cannot be carried into a GPL work, and an adapted (compiled) form must stay BY-NC-SA. Bundling would need the maintainers' permission.

### Unclear (3)

- **pgl** (Peter Lowe): pgl.yoyo.org is not reachable from this session, so the McRae GPL claim could not be verified on the site. Three secondary sources agree: the uAssets README beside the mirrored list, ScanCode's licence data, and the uBO wiki. The reproduced text forbids redistribution or use "in any manner that could possibly be construed as making anybody any money". If the site confirms it, this is incompatible; treat it as not bundleable until checked.
- **bgr-0** (Bulgarian list): stanev.org is not reachable. No licence found; the uBO wiki lists it as "Undetermined".
- **pol-3** (CERT.PL warning list): cert.pl and hole.cert.pl are not reachable. No licence found for the data. The CERT-Polska tools repo carries a BSD-style licence for its scripts only.

### Compatible with conditions (17)

| List | Licence | Condition |
|---|---|---|
| stevoisiak-ai, mkd-0, rou-1 | MIT | Ship the copyright line and MIT notice. |
| urlhaus-full | CC0-1.0 and MIT | Ship the MIT notice; the README does not say which licence covers which files. |
| tha-0 | Apache-2.0 | Ship the Apache licence text and copyright notice; mark changes. |
| hun-0 | CC BY 4.0 | Attribution, licence link, note changes. |
| rus-0, rus-1 | CC BY 3.0 | Attribution, licence link. |
| cze-0, grc-0, lva-0 | CC BY-SA 4.0 | Attribution plus ShareAlike; compiled form can go under GPLv3 through the one-way BY-SA 4.0 → GPLv3 route (version 3 specifically). |
| ara-0 | CC BY-SA 3.0 | Attribution plus ShareAlike; GPL route only by first moving to BY-SA 4.0, which is an inference. |
| fra-0 | GPLv3 + embedded Liste FR (CC BY-SA 3.0) | GPL terms, plus attribution for Liste FR with the same caveat as ara-0. |
| irn-0 | AGPL-3.0 | May be combined under GPLv3 §13, but the list stays AGPL. |
| isl-0 | MPL-2.0 (Brave repo licence) | File stays MPL; say where the source is. Upstream origin has no stated licence. |
| hrv-0, nor-0 | Dandelicence v1.4 (custom) | Keep the licence URL; clauses on 100-country availability and limited-run sales apply. Not relabelable as GPL. |

## Surprises

- **Three "undeclared" lists do declare a licence**, in a form an English `License:` match misses: nor-0 (`Lisens / Licence:`), ltu-0 (`Licencija:` → GPL3), rus-1 (`Лицензия CC-BY:`).
- **rus-0's declared EasyList licence is misleading.** That line comes only from the included Adblock Warning Removal List. The main RU AdList file in the same repo declares CC BY 3.0, and the other included parts carry no licence line.
- **fra-0 embeds a third-party list.** AdGuard's French filter is built as "Liste FR + AdGuard French", with Liste FR's comments stripped. Liste FR declares CC BY-SA 3.0, while the published AdGuard file declares only GPLv3. chn-0 and nld-0 embed EasyList China and EasyList Dutch the same way, but those carry the EasyList dual licence, so GPL covers them.
- **The uBO wiki's licence table (last edited April 2024) is stale in places.** It lists ara-0 as BY-NC-SA 3.0 (header and README now say BY-SA 3.0), the Dandelicence as non-commercial (v1.4 allows commercial use), and Fanboy lists as CC BY 3.0 (headers now point to the EasyList licence).
- **EasyList's dual licence is confirmed, with a scope limit.** The page says GPLv3-or-later and CC BY-SA 3.0-or-later for the EasyList repositories, and adds that subscriptions other than EasyList, EasyPrivacy, EasyList Germany and EasyList Italy "may be available under other conditions". ind-0, isr-0 and spa-0 therefore rest on their own header lines.
- **Most GPL lists never say "or later".** uAssets, AdGuard, Frellwit, ABPVN, the Korean and the Lithuanian lists ship only the GPLv3 text. For a GPL-3.0-or-later project this is still fine, but those parts are effectively GPLv3.
- **Bundling the CERT.PL list has a practical problem as well.** Its tools README says the list needs refreshing about every 5 minutes to be effective.

## Limits of this check

- **Hosts not reachable from this session:** easylist.to, easylist-downloads.adblockplus.org, ublockorigin.github.io, pgl.yoyo.org, stanev.org, cert.pl, hole.cert.pl, creativecommons.org, www.gnu.org, scancode-licensedb.aboutcode.org. Only github.com, raw.githubusercontent.com and gitlab.com were readable.
- **EasyList licence page:** read from its GitHub Pages source (`easylist/easylist.github.io`), not the live site.
- **Not re-read:** the published headers of ita-0, spa-0, ind-0, bgr-0 and pol-3; for these the input's `declaredLicenses` value was taken as given.
- **Compatibility statements:** the Creative Commons and FSF positions (BY-SA 4.0 → GPLv3 one-way, CC BY 4.0, Apache-2.0) were corroborated only through web-search results, not the primary pages. The BY-SA 3.0 and CC BY 3.0 legal codes were not fetched.
- **GitHub API was unavailable**, so repo licence metadata was not used; licence files were read directly.
