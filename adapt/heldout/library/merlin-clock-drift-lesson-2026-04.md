Kestrel Dynamics (fictional company). Synthetic demo document.

# Merlin lesson learned: clock drift between nodes

Summary: logs from the two Merlin recorder boxes slowly disagreed about when events happened. After a week the offset was around 9 seconds, which broke our event correlation.

Diagnosis: each box used its own crystal oscillator with a tolerance of roughly 20 ppm, and neither had a time source. This had nothing to do with sensor readings; the data values were fine, only the timestamps slid.

What we tried:
- Subtracting a fixed offset in the analysis scripts. Failed: the offset kept growing.
- Rebooting both boxes together each morning. Failed: operators forgot, and a shared reboot did not help over long runs.

What worked: syncing both boxes to a small network time service every 15 minutes, with a step correction only at startup and gradual slewing afterwards. Measured offset stayed under 20 ms across a two-week run.

Lesson: nodes with free-running oscillators need a shared time reference; do not patch the offset downstream.
