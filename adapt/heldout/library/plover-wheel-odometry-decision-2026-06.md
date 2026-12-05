Kestrel Dynamics (fictional company). Synthetic demo document.

# Decision record: odometry source for Plover

Status: accepted.

Context: Plover estimated its position from wheel encoders alone. On ramps and wet floors the wheels slipped, and position error reached 1.5 m after a 40 m run, which sent the rover to the wrong docking bay.

Decision: fuse the wheel encoder counts with the inertial unit using a complementary filter, and reject encoder increments that disagree with the inertial acceleration by more than a set threshold. Wheel slip events are logged.

Alternatives considered:
- Adding a camera-based visual odometry stage. Rejected for now: it needs more compute and good lighting.
- Larger wheels with better tread. Rejected: it reduced slip only slightly.

Consequences: on a 40 m test run on the wet ramp, position error fell from 1.5 m to 0.2 m. Calibration of the inertial mounting is now part of assembly.

Review: revisit if the vision stage becomes affordable.
