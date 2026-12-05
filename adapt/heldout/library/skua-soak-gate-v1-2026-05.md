Kestrel Dynamics (fictional company). Synthetic demo document.

# Decision record: pre-release soak gate

Status: accepted.

Context: two Skua controller releases shipped with faults that appeared only after long uptime, including a slow memory leak in the line scheduler.

Decision: every release candidate must run on the bench controller for 48 hours continuously, under the standard cycling load, with zero faults logged before it can be signed off for shipping. Any fault restarts the clock.

Alternatives considered:
- A 12-hour smoke test. Rejected: it would not have caught the leak, which needed about 30 hours to show.
- No gate, rely on field feedback. Rejected: field faults cost line downtime.

Consequences: release cadence slows by about two days. The bench controller must be reserved ahead of each release. The release owner records start and end times in the release ticket.

Review: revisit this decision after three releases.
