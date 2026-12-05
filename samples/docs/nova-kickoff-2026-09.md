# Nova project kickoff

Northstar Engineering (fictional company). Synthetic demo document.
Date: 15 September 2026. Attendees: Leila Haddad (Nova lead), Marco Rossi (backend), Yuki Tanaka (mobile), Arun Pillai (product).

## Goal
Nova is the new mobile checkout service. Customers place an order in the app; Nova confirms payment and sends the order to fulfilment.

## Architecture
Nova uses a pool of API workers that talk to a PostgreSQL database through a connection pooler, and a message queue for fulfilment events. Releases will be rolling deployments twice a week.

## Decisions
- We decided to target a public beta on 15 January 2027.
- We agreed to use the company-standard connection pooler rather than building our own.

## Risks
Marco noted that the team has not run a production release under real traffic yet.
