Kestrel Dynamics (fictional company). Synthetic demo document.

# Decision record: pre-release soak gate (version 2)

Status: accepted. Supersedes the May 2026 version.

Context: after three releases, the 48-hour window proved too short. A fault in the conveyor interlock timing needed roughly 60 hours to appear, and vibration-related connector faults never appeared on the stationary bench.

Decision: every release candidate must run for 72 hours continuously under the standard cycling load, and the last 12 hours must be on the vibration table. Zero faults are allowed. Any fault restarts the clock.

Alternatives considered:
- Keeping 48 hours and adding a field pilot. Rejected: pilots delay shipping more than a longer soak.
- A 96-hour soak. Rejected for now: no known fault needed more than about 65 hours.

Consequences: release cadence slows by a further day. The vibration table must be booked in advance. The old 48-hour rule is retired.

Review: revisit after four releases.
