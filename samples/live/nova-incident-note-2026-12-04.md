# Nova incident note — checkout requests stalling after release 0.9.3

Northstar Engineering (fictional company). Synthetic demo document.
Date: 4 December 2026. Author: Marco Rossi (Nova backend).

Since Wednesday's rolling release of Nova 0.9.3, some checkout requests occasionally wait indefinitely and the mobile app shows a spinner until it gives up. There are no errors in the API log while requests are stuck. After we restart the connection sessions on the API workers, the healthy workers recover and orders go through again.

The release itself only changed the order confirmation screen text. We are considering adding more API workers and letting the app retry until the order succeeds. Beta is in six weeks, so we need a fix before then.
