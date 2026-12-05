Kestrel Dynamics (fictional company). Synthetic demo document.

# Osprey lesson learned: noisy temperature channel

Summary: the thermocouple channels on the Osprey bench showed spikes of 3 to 5 degrees every time the coolant circulation pump switched on, though the real temperature did not move.

Diagnosis: a scope on the amplifier input showed common-mode interference coupling in through a ground loop. The thermocouple sheath and the pump frame were both grounded at different points, so pump current flowed through the signal reference.

What we tried:
- A median filter in software. Failed: it hid short spikes but long pump runs still shifted readings, and it masked the real problem.
- Swapping to shielded cable. Little effect, because the shield itself closed the loop.

What worked: grounding the shield at one end only, moving the pump to its own supply, and putting an isolated amplifier stage on the thermocouple input. Noise fell from 4 degrees peak to 0.2 degrees, and the pump no longer showed up in the data.

Lesson: look for ground loops before filtering a noisy channel.
