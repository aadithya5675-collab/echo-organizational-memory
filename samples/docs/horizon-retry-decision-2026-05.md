# Decision record: bounded connection retries for Horizon

Northstar Engineering (fictional company). Synthetic demo document.
Decision date: 7 May 2026. Owner: Priya Raman. Status: approved.

## Context
During the April incident after release 4.2 (see the release 4.2 retrospective), clients retried failed acknowledgement calls without limit. Unlimited retries filled the dispatch queue to 100% within eleven minutes and turned a partial slowdown into a full outage. This made the incident worse rather than better.

## Decision
We chose bounded connection-pool retries: at most 3 attempts per request, exponential backoff starting at 200 ms with random jitter, and a circuit breaker that opens after 20 consecutive failures for 30 seconds.

## Rationale
- Unlimited retries amplified load exactly when the database connections were unhealthy.
- Bounded retries keep the queue below 60% in the replayed April traffic (fictional test figure).
- Failing fast lets the health-check guard replace the bad connection instead of waiting on it.

## Alternatives rejected
- Unlimited retries with a longer timeout: rejected, it caused the April queue saturation.
- Doubling the worker count: rejected, the retrospective showed more workers simply held more stale connections.
