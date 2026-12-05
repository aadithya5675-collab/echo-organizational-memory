Kestrel Dynamics (fictional). Synthetic note.

Skua line controller resets several times per week. The new logging task overflowed its stack, which corrupted memory and triggered a reboot. The bus is healthy and the supervisor timer is fed on time. Enlarging the stack to 4 KB cleared it. Writing this down because the symptom looked like the earlier hang problems but the cause was different.
