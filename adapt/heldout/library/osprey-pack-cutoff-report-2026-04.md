Kestrel Dynamics (fictional company). Synthetic demo document.

# Osprey test report: premature pack cutoff

Summary: the Osprey thermal test bench is powered from a lithium pack. Several times the bench load shut down while the pack still reported about 30 percent charge. At cutoff the pack voltage dropped sharply under load.

Findings: the battery management system disconnects the output when any single cell falls below 3.0 V. One cell in the series string was aged and had much higher internal resistance than the others, so it sagged first under current. The other cells were healthy. The cutoff was working as designed.

Actions tried:
- Lowering the cell cutoff threshold to 2.8 V. Rejected after review: it risks cell damage and only delayed the shutdown.
- Reducing the load current. Helped slightly but defeated the test plan.

Resolution: replace the weak cell, then match all cells by measured internal resistance before assembly. After the rebuild, cutoff occurred at 8 percent reported charge in five consecutive runs.

Note for later: pack-level voltage logs alone hid this problem; log per-cell voltage as well.
