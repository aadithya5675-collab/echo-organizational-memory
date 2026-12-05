# Checkout calls hang after every rollout
Date: 6 December 2026. Project: Nova. Author: Marco Rossi.
After each rolling deploy, a share of checkout API calls just hang with no error for a long time. Bouncing the database sessions of the affected workers makes them healthy again. CPU and memory are normal.
