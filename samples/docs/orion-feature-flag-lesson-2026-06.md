# Orion lesson learned: forgotten feature flag sent duplicate emails

Northstar Engineering (fictional company). Synthetic demo document.
Date: 11 June 2026. Author: Tomas Novak.

## What happened
After the June release, about 2,000 customers received the weekly data digest email twice.

## Root cause
A feature flag that enabled the new digest sender was switched on, but the old sender was never switched off. Both senders ran.

## What we tried
Pausing the email queue stopped further duplicates but also delayed every other notification for three hours, which caused a second wave of complaints.

## Fix and lesson
We removed the old sender and added a release checklist item: every new flag names the code path it replaces and the date the old path is deleted.
