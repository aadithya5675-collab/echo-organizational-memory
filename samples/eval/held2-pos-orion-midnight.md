# Orion nightly batch: yesterday's rows appear under today
Date: 7 December 2026. Project: Orion. Author: Tomas Novak.
In the new partner usage report, rows loaded late in the evening are grouped under the following calendar day. The loader writes timestamps exactly as it receives them and the report groups by date without any conversion.
