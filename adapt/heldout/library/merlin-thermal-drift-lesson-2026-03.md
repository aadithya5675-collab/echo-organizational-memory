Kestrel Dynamics (fictional company). Synthetic demo document.

# Merlin lesson learned: temperature-driven bias

Summary: the inertial unit in the Merlin sensor pod reported a slowly growing rotation rate while the pod sat still. After an hour in the sealed enclosure the false rate reached about 0.4 degrees per second, enough to ruin heading estimates.

Diagnosis: the error tracked enclosure temperature almost linearly, rising from 22 C at power-on to 47 C. Bias sensitivity to temperature varied from unit to unit.

What we tried:
- A heavier low-pass filter on the rate output. Failed: it delayed real motion and left the slow creep intact.
- Re-zeroing the bias at every boot. Failed: the bias moved again as the pod warmed.

What worked: characterizing each unit in a thermal chamber from 10 C to 55 C and storing a per-unit correction table in flash. The firmware subtracts the interpolated bias using the onboard temperature sensor. Residual drift fell to 0.03 degrees per second across the range.

Lesson: when a sensor offset follows temperature, calibrate against temperature rather than filtering.
