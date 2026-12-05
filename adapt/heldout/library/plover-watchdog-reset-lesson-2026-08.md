Kestrel Dynamics (fictional company). Synthetic demo document.

# Plover lesson learned: random controller resets

Summary: the Plover main controller rebooted about twice a day with no clear trigger. The logs showed the hardware watchdog expiring.

Diagnosis: a trace around the resets showed the main loop stuck inside a sensor read on the I2C bus. When a sensor held the clock line low after a power glitch, the read waited forever, so the loop never fed the watchdog.

What we tried:
- Lengthening the watchdog timeout from 1 s to 4 s. Failed: the stuck read never ended, so resets just came later.
- Retrying the read after a reset. Failed: the bus was still held low until power cycled.

What worked: adding a 20 ms timeout to every bus transaction, a bus-recovery routine that toggles the clock line nine times, and a log entry when recovery runs. Resets dropped from twice a day to none over three weeks, with eleven recoveries logged.

Lesson: never let a hardware read block forever.
