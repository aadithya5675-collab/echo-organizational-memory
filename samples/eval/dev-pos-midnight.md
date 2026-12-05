# Nova daily settlement totals do not match the payment provider
Date: 3 December 2026. Project: Nova. Author: Leila Haddad.
Our daily settlement report disagrees with the payment provider for orders placed late in the evening. Orders after roughly midnight local time seem to be counted on the wrong day. The database stores timestamps without a zone conversion.
