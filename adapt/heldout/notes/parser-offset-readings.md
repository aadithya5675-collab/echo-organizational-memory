Kestrel Dynamics (fictional). Synthetic note.

Merlin pod readings appear to creep upward over a run. Root cause found today: the parser used the wrong scale constant for the high range, so values grow with signal level, not with time or temperature. Corrected the constant and the creep vanished. Temperature in the enclosure was steady throughout. Noting it as a software conversion bug.
