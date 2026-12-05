Kestrel Dynamics (fictional). Synthetic note.

Fulmar telemetry frames go missing. The radio is clean on the spectrum analyser and signal strength is high everywhere. The cause was a bug in our own framing code that miscalculated the checksum for packets of certain lengths, so the receiver discarded them. Fixing the length handling brought loss to zero. Nothing to do with interference or range.
