Kestrel Dynamics (fictional company). Synthetic demo document.

# Fulmar experiment retrospective (archived)

Summary: during the bench trials of the six-axis Fulmar arm, the actuators intermittently stopped whenever the load changed abruptly, for example when a held payload was released or a joint reversed hard. The controllers came back on their own after about a second, which made the fault look random.

Diagnosis: a scope on the 24 V supply rail showed it sagging from 24.0 V to roughly 17.5 V for around 6 ms at each load step. The driver undervoltage lockout released the outputs, so the joints went limp. The cause was the supply rail collapsing, not the motors or the control code.

What we tried:
- Raised the controller current limit from 12 A to 16 A. Failed: the supply's overcurrent protection tripped, and the sag got worse.
- Added firmware retries of the motor command after a missed acknowledgement. Failed: it only masked the symptom, and the joints still dropped out.

What worked: 4,700 uF of bulk capacitance placed within 5 cm of each driver, plus a 150 ms soft-start ramp on the torque command. Rail dip fell to 0.6 V, and 400 consecutive load steps ran with no dropout.

Lesson: check the rail on a scope before touching limits or software.
