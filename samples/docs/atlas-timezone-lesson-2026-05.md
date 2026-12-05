# Atlas lesson learned: month-end report showed the wrong day

Northstar Engineering (fictional company). Synthetic demo document.
Date: 4 May 2026. Author: Sofia Mendes.

## What happened
The April month-end sponsor report counted transactions from 30 April 18:30 onwards as May. Totals for the last day of the month were short by about 11% (fictional figure).

## Root cause
The export job stored timestamps in UTC, but the report grouped them by calendar day without converting to India Standard Time (UTC+5:30). Anything after 18:30 UTC landed on the next day.

## What we tried
Re-running the export did not help, because the same grouping logic ran again. Manually editing the totals fixed the report once but was not repeatable.

## Fix and lesson
We now store UTC, convert to the business time zone in one shared function, and test every report with transactions placed just before and after midnight local time.
