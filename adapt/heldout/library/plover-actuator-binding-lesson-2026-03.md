Kestrel Dynamics (fictional company). Synthetic demo document.

# Plover lesson learned: actuator stalls

Summary: the lift actuators on the Plover rover stalled at the same stroke positions, mostly on cold mornings. The motor current spiked, the controller flagged a stall, and the actuator stopped.

Diagnosis: the supply voltage held steady at 12 V throughout every stall, so power was ruled out early. Turned by hand with the motor disconnected, the actuator felt tight and gritty at those positions. A teardown showed a slightly bent guide rail and dried grease in the lead screw nut.

What we tried:
- Increased the stall-detect threshold. Failed: the actuator then pushed harder into the bind and wore the nut.
- Added motor command retries after a stall. Failed: repeated attempts heated the winding.

What worked: straightening the guide rail, cleaning out the old grease, and re-lubricating with a low-temperature lithium grease. After this, stall events dropped from about 5 per day to none in two weeks of trials.

Lesson: when an actuator stalls at repeatable positions, check for mechanical binding by hand before changing electrical limits.
