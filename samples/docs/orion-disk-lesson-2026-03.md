# Orion lesson learned: build agents ran out of disk

Northstar Engineering (fictional company). Synthetic demo document.
Date: 19 March 2026. Author: Tomas Novak (Orion data platform).

## What happened
For two days, nightly pipeline builds failed at random steps with "no space left on device". Re-running a failed build sometimes passed, which hid the pattern.

## Root cause
Each build left its container image layers and test artefacts on the agent. The cleanup job had been disabled during a migration in February and was never turned back on, so agents filled up over about three weeks.

## Fix
We re-enabled the cleanup job, added a disk-usage alert at 80%, and made each build delete its own workspace when it finishes.

## Lesson
Random build failures that pass on retry are worth checking against free disk space first.
