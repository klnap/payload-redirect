# Security policy

Report vulnerabilities through the repository's **Private vulnerability reporting** page:

`https://github.com/klnap/payload-redirect/security/advisories/new`

Do not open a public issue for an unpatched vulnerability.

## Temporary dependency risk exception

The release and CI audit temporarily ignores only these high-severity advisories for the
development-only npm CLI dependency path below. The exception expires at **2026-12-16 18:02 UTC**
(14 days after maintainer authorization). The audit script stops applying it earlier if the locked
versions or dependency paths change. All other high and critical advisories remain blocking.

| Advisory            | Affected package/version | Locked dependency path |
| ------------------- | ------------------------ | ---------------------- |
| GHSA-25mm-r35j-6hgm | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-wpwg-r92p-fjjh | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-rgjp-p5j7-w36x | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-qv2w-fc3h-pm27 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-mpg7-vg3p-wc3m | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-mhqm-9wj8-w7r4 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-jmj2-9c5q-vw73 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-hqgx-p3r3-2cfg | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-gvrf-jx37-rjv5 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-6wwr-g865-f46r | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-4pf9-5fpx-xmr6 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-3wwj-8j6r-q339 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-98v3-7xjr-fg83 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-ffhw-4r4q-5cwv | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-7c32-79xj-j3jp | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-72fp-85cc-g945 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-ph3c-p786-j4rp | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-xm6h-2993-3ch9 | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |
| GHSA-9hmx-4f52-v64x | `tar@7.5.23`             | `npm@12.2.3` → `tar`   |

The recorded paths from the project development dependency are:

- `@klnap/payload-redirect` → `npm@12.2.3` → `tar@7.5.23`
- `@klnap/payload-redirect` → `npm@12.2.3` → `libnpmdiff@9.0.5` → `tar@7.5.23`
- `@klnap/payload-redirect` → `npm@12.2.3` → `node-gyp@13.1.0` → `tar@7.5.23`
- `@klnap/payload-redirect` → `npm@12.2.3` → `pacote@22.0.1` → `tar@7.5.23`

npm currently requires tar 7.x, while fixes for these advisories require tar 8.x. No override is
applied.

Mitigations: npm is a pinned development/release tool and is not included in the published
package's runtime dependencies. CI uses frozen lockfile installs. Release archives are generated
from protected source and their SHA-512 is checked before transfer, before publication, and against
registry integrity. Registry consumer installation disables lifecycle scripts. Residual risk:
vulnerable archive parsing remains reachable when npm handles package archives in CI; the mitigations
reduce untrusted archive exposure but do not eliminate the vulnerable code. Remove this exception as
soon as npm ships a compatible fixed tar version and no later than its expiry.
