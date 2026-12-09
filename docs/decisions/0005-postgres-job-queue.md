# 0005 — Postgres-backed background job queue

**Status:** Proposed (2026-12-09)

## Context
The spec needs background jobs (scheduled deliveries, invalidation, recalculation, imports) and requires that profile or recipe changes cancel queued deliveries and invalidate cached plans.

## Decision
Use a Postgres-backed queue (candidate: pg-boss; choose after checking current docs and maintenance status) run by `apps/worker`. Invalidation jobs are enqueued in the same transaction as the change that requires them. Every delivery job re-runs the delivery-time gate check before sending.

## Consequences
No extra infrastructure (no Redis). Transactional enqueue avoids "changed but not invalidated" races. Throughput limits are irrelevant at MVP scale.
