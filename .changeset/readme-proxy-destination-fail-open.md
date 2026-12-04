---
"@klnap/payload-redirect": patch
---

Fix the README Next.js proxy example so a malformed redirect destination fails open with the page instead of throwing, and reject destinations that are not site-relative paths.
