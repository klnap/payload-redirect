# Performance profile

This document records one bounded profile of the library against Payload and PostgreSQL. It is
evidence for the tested workload, not a latency or capacity guarantee.

## Environment and method

- Bun 1.4.4 and PostgreSQL 16 from the repository's pinned ephemeral-test image.
- The Payload collection, database pool, and write paths were equivalent between the native Payload
  baseline and the plugin run. The native baseline did not register the redirect plugin.
- The test seeded approximately 1,000 and then 10,000 synthetic redirect rows. It used the real
  Payload Local API for content mutations, manual rule mutations, and lookups.
- Five warmup pairs preceded 30 interleaved native/plugin samples for unchanged-path updates and
  published-path transitions. Each metric records median, p95, and p99 in milliseconds.
- Manual create and update used 20 samples each. Indexed lookup hit and miss used three warmups and
  30 samples each. Ten-edge validation and opposite-edge concurrency used eight samples each.
- SQL statement counts were captured from the PostgreSQL adapter for each measured operation.
  `EXPLAIN (ANALYZE, BUFFERS)` was run against exact-source hit and miss lookups. Memory was sampled
  after Bun garbage collection and after three additional update/lookup batches.
- A separate controlled contention sample per inventory held one transaction's graph lock while a
  second, PID-identified transaction waited on that lock.

Command from the repository root:

```bash
bun scripts/with-ephemeral-postgres.mjs scripts/ephemeral-postgres.config.mjs -- \
  bun test tests/integration/performance-profile.test.ts --timeout=120000
```

The wrapper starts a uniquely named, task-scoped PostgreSQL container and removes it when the
command exits. It can instead use `PAYLOAD_REDIRECT_TEST_DATABASE_URL`; that variable must point
only to a disposable PostgreSQL database. Never point the profile at application or production
data. `bun run test:int` also runs this profile as part of the sequential integration suite.

The fixture inserts synthetic manual rules with one SQL statement per inventory expansion. The
profile then times the named operations, logs statement counts, and prints aggregate JSON to stdout.
The benchmark test is preserved at
[`tests/integration/performance-profile.test.ts`](../tests/integration/performance-profile.test.ts).
To retain a future run's output, redirect stdout and stderr to a task-owned file, for example:

```bash
bun scripts/with-ephemeral-postgres.mjs scripts/ephemeral-postgres.config.mjs -- \
  bun test tests/integration/performance-profile.test.ts --timeout=120000 \
  > /tmp/payload-redirect-performance.json 2>&1
```

The temporary raw output from the documented final run was removed during cleanup. The results below
are its recorded aggregates; raw per-sample arrays and full SQL logs are not retained. Re-running
the command produces new observations rather than reproducing identical timings. Host hardware and
load details were not captured, so compare only equivalent runs in a controlled environment.

## Mutation and lookup results

Latency cells show **median / p95 / p99** in milliseconds. SQL counts are statements per operation;
ranges reflect Payload version-retention maintenance as the sample history grows.

| Workload                                 | 1,000 rules: latency; SQL     | 10,000 rules: latency; SQL   | Samples |
| ---------------------------------------- | ----------------------------- | ---------------------------- | ------: |
| Native Payload unchanged-path update     | 17.03 / 32.16 / 35.03; 10     | 17.24 / 32.17 / 34.62; 10–12 |      30 |
| Plugin unchanged-path update             | 24.32 / 47.15 / 65.04; 12–13  | 26.91 / 64.86 / 75.72; 13–16 |      30 |
| Native Payload published-path transition | 16.28 / 74.17 / 78.19; 10     | 17.55 / 37.40 / 55.61; 10–12 |      30 |
| Plugin published-path transition         | 34.39 / 73.74 / 102.33; 18–19 | 35.18 / 70.87 / 84.34; 19–22 |      30 |
| Manual redirect create                   | 9.24 / 14.70 / 17.67; 8       | 8.08 / 10.72 / 11.11; 8      |      20 |
| Manual redirect update                   | 11.41 / 17.19 / 21.08; 10     | 9.72 / 13.13 / 14.28; 10     |      20 |
| Indexed lookup hit                       | 1.62 / 2.26 / 2.56; 1         | 1.26 / 1.43 / 1.48; 1        |      30 |
| Indexed lookup miss                      | 2.47 / 10.27 / 10.90; 1       | 1.22 / 1.68 / 1.70; 1        |      30 |
| Ten-edge chain validation                | 20.25 / 78.63 / 78.63; 18     | 18.50 / 47.73 / 47.73; 18    |       8 |
| Concurrent opposite-edge cycle pair      | 12.51 / 18.02 / 18.02; 14     | 17.27 / 33.35 / 33.35; 14    |       8 |

For unchanged updates, the plugin median was 7.29 ms (43%) above native Payload at 1,000 rules and
9.67 ms (56%) above it at 10,000. For published-path transitions, the median difference was
18.11 ms (111%) and 17.63 ms (100%), respectively. These additional costs are visible in the table:
publication-state/version-history reads, transaction coordination, graph and ownership validation,
and the automatic rule write on a path change. The two publication-state/version-history reads
remain necessary so the source is the prior published path rather than an intermediate draft.

Unchanged-path updates performed **zero redirect-table queries**. Later samples included more
Payload version-history reads and pruning statements as version retention advanced; those
maintenance statements also appeared in the native baseline and are Payload behavior, not redirect
graph scans. No in-memory redirect inventory or cache was used.

### Indexed lookup plan

Hit and miss lookups each issued one SQL statement. The measured plans used `Index Scan using
redirects_from_idx` with no sequential scan. PostgreSQL execution time was 0.047 ms in the 1,000-rule
hit plan and 0.084 ms in the 10,000-rule miss plan. These are database execution times, not complete
application lookup latency; the corresponding end-to-end Payload Local API medians were 1.62 ms,
2.47 ms, 1.26 ms, and 1.22 ms for 1,000-hit, 1,000-miss, 10,000-hit, and 10,000-miss.

### Graph validation and concurrency

Ten-edge validation used 18 SQL statements, including the bounded forward traversal. The
opposite-edge workload attempted `/a → /b` and `/b → /a` concurrently in eight pairs at each
inventory. In every pair, one transaction committed and the other was rejected; the final stored
graph remained acyclic.

The controlled lock sample held the writer's PostgreSQL advisory lock for 25 ms. The measured waits
were 25.17 ms and 28.32 ms; total writer transactions were 50.69 ms and 46.75 ms, with eight SQL
statements in each transaction. Each figure is one observation per inventory, not a percentile or
latency distribution.

The 10-edge and concurrent workloads had eight samples. Their p95 and p99 values are the sample
maximum and should not be read as stable tail estimates. The separate 1,000-edge regression test is
a correctness boundary test, not a latency benchmark. This profile does not claim constant-time
graph traversal or unlimited scaling.

## Memory observations

Memory is process-wide RSS and Bun heap after explicit garbage collection. The final three samples
followed repeated document-update and indexed-lookup batches:

| Inventory | Before / after profile RSS; heap   | Three post-GC batch samples RSS; heap                  |
| --------- | ---------------------------------- | ------------------------------------------------------ |
| 1,000     | 155.6 / 175.5 MiB; 31.1 / 34.1 MiB | RSS 159.8, 161.3, 161.3 MiB; heap 34.1, 34.1, 34.2 MiB |
| 10,000    | 182.6 / 169.6 MiB; 34.2 / 34.6 MiB | RSS 162.9, 162.6, 161.6 MiB; heap 34.3, 34.3, 34.3 MiB |

Heap stabilized around 34.1–34.3 MiB and RSS around 161–163 MiB across those bounded batches. This
small observation is not a universal leak test or a memory guarantee.
