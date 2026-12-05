Kestrel Dynamics (fictional company). Synthetic demo document.

# Merlin lesson learned: lost telemetry frames

Summary: the radio link between the Merlin pod and the ground station lost 15 to 30 percent of frames inside the hangar, but was clean outdoors.

Diagnosis: a spectrum scan showed the building wireless network and several other devices sharing our 2.4 GHz channel. Interference bursts lined up with the lost frames.

What we tried:
- Raising transmit power. Failed: it did not help and the neighbours' interference grew relative to our retries.
- More frame retransmissions. Failed: latency climbed to over a second and the link still dropped.

What worked: moving the link to a 900 MHz radio and adding a channel-hop plan across eight channels, with the ground station choosing the quietest set at start. Frame loss fell to under 0.5 percent inside the hangar over a full day of testing.

Lesson: when loss correlates with place and time, scan the spectrum and move away from the crowded band.
