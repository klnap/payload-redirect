---
"@klnap/payload-redirect": patch
---

Detect redirect cycles through the key a browser request presents. A destination such as `/café` or `/a b` now matches a rule whose source is `/caf%C3%A9` or `/a%20b`, in paths and query values, so `/start -> /café` plus `/caf%C3%A9 -> /start` is refused as a loop. Existing percent escapes are kept, distinct encodings stay distinct, and fragments are ignored. Stored rules are not rewritten.
