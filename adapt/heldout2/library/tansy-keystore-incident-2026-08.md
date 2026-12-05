Larkmoor Cooperative (fictional). Synthetic note.

# Incident report: fingerprint sign-in stopped for some Android users

On 5 August a weekly support report showed 340 users reporting that the fingerprint button on the sign-in screen did nothing, or showed a generic error, until they typed their full password.

Cause: the app stores a secret key in the phone's hardware keystore and requires a fingerprint to unlock it. When a user adds or removes a fingerprint in the phone settings, the system invalidates all keys that require biometric unlock. Our code treated the resulting exception as a plain failure, so the button silently stopped working and the stale key stayed in place.

Tried and failed: a forced app update to refresh the key (the stale key survived the update), and clearing the app cache (same).

What worked: the app now catches the key-invalidated error, shows a message that the fingerprint set has changed, asks for the password once, creates a new key and re-enables the button. We also added a test step that enrolls a second finger on a lab phone. Over the next six weeks, support contacts about this fell from about 60 per week to 3.

Lesson: a credential bound to a biometric enrollment becomes invalid when that enrollment changes. Plan the recovery path when you design the binding.
