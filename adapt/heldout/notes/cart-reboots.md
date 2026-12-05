Kestrel Dynamics (fictional). Synthetic note.

Skua conveyor controller restarts by itself about once or twice a day with nothing in the operator log. The supervisor chip reports that the main loop stopped checking in. We made the supervisor more patient and it simply restarted later. Power cycling the controller clears it, a software restart does not. Suspect the loop gets stuck waiting on a sensor, but not sure how to confirm.
