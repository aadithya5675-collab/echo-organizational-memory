# ECHO cross-project relevance seed (synthetic)

Provenance: fully synthetic, written by an AI assistant (Claude) for TRIVORA 2026. Fictional company "Brightwater Systems" and
7 fictional projects (Kestrel Sorting, Ledgerline Billing, Pocketfern App, Tidewater Pipeline, Wardwise Scheduling,
Skylark Firmware, Orchard Search). No real data. License: CC0.

Task taught: cross-project relevance judgment with evidence (JSON output with relation, headline, current/past problem,
tried, why_relevant, differences, suggestion). Not read or derived from `samples/` or `adapt/heldout/`.

Files
- `seed.jsonl`: 44 rows {instruction, context, output} - the only file meant for upload.
- `meta.jsonl`: per-row family/kind/projects - keep OUT of the upload; split train/test by `family`.
- `build_seed.py`: source of all rows; `validate.py`: checks (run `python validate.py`).

Counts by kind: positive 16, positive_no_outcome 8, decision 4, hard_negative 12, adversarial 4 (total 44; 22 families, 2 rows each).
Relations: same_kind_of_problem 24, same_risk 2, same_decision_or_proposal 4, not_related 14.

Families
- positive: mem-growth, retry-storm, sensor-drift, schema-change, cache-stale, ota-lowbattery, race-double-booking, slow-query
- positive_no_outcome: api-ratelimit, rounding, permission-dropoff, glare-misread
- decision: bigbang-release, last-write-wins
- hard_negative: hn-timeout, hn-byline, hn-scheduler, hn-calibration, hn-latency, hn-queue
- adversarial: adv-upgrade (positive despite injected text), adv-negative (not_related despite injected text)

Reserved evaluation themes deliberately excluded: connection-pool stalls after deploys, TLS certificate expiry,
timezone/midnight report errors, CI disk-full flakiness, duplicate notifications from feature flags, status-report cadence
changes, actuator/voltage collapse in robotics. (`validate.py` greps for the keywords.)

Notes: within a family the second row often reuses the same older (H) excerpts with a different new (C) record, so always
split by family. Two rows in the same family are never to be separated.
