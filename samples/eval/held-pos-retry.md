# Proposal: keep retrying payment confirmation until it succeeds
Date: 6 December 2026. Project: Nova. Author: Leila Haddad.
When the payment confirmation call to our database layer fails, the app should simply keep retrying until it works, with no upper limit, so that customers never see an error. Timeouts could also be raised to 60 seconds.
