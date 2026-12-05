# Orion decision: nightly batch loads instead of streaming

Northstar Engineering (fictional company). Synthetic demo document.
Decision date: 28 April 2026. Owner: Tomas Novak.

We decided to keep nightly batch loads into the Orion warehouse for 2026 instead of moving to streaming ingestion.

Rationale: no consumer of the warehouse needs data fresher than the next morning, and streaming would need an extra on-call rotation. We will revisit if a team requests same-day data.
