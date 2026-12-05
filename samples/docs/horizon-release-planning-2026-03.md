# Horizon release 4.x planning meeting — transcript summary

Northstar Engineering (fictional company). Synthetic demo document.
Date: 12 March 2026. Attendees: Priya Raman (tech lead), Daniel Ortiz (platform), Mei Lin (QA), Arun Pillai (product).

## Discussion
Arun asked whether release 4.2 can ship the new acknowledgement service before the April customer campaign. Daniel explained that the acknowledgement service talks to the orders database through the shared connection pool, and that the pool is restarted during every deployment.

Mei raised that the staging environment does not reproduce a pool failover, so connection behaviour during a rolling deploy has never been tested.

## Decisions
- We decided to ship release 4.2 on 7 April with a rolling deployment.
- We agreed to keep the session-mode connection pooler because the acknowledgement service relies on prepared statements.
- Load testing of a pool failover is deferred to Q2 (owner: Mei).

## Actions
- Daniel: document the deployment runbook for the pool restart.
- Priya: confirm the campaign date with product.
