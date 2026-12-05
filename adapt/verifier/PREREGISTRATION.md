# Verifier v2: decision rule, fixed before the frozen held-out v2 run

Written 2026-12-05 23:40 IST, after the development runs and before adapt/heldout2 was evaluated.

Development evidence (adapt/heldout, disclosed after its earlier runs; results/v2-dev-*):

| Dev condition | Lexical hits / false cards | Semantic hits / false cards |
|---|---|---|
| A current (no verifier) | 15/16 / 2 | 14/16 / 2 |
| V0 verifier, no examples | 14/16 / 0 | 14/16 / 0 |
| VR verifier + raw seed examples | 14/16 / 0 | 13/16 / 0 |
| VA verifier + Adaption-adapted examples | 14/16 / 0 | 13/16 / 0 |

Network ConnectErrors invalidated lexical VR/VA and semantic V0/VR in the first pass; those were rerun
(results/v2-dev-*-rerun). Examples did not help on dev and roughly double prompt tokens, so the candidate is V0.

Rule on adapt/heldout2 (both modes, same model, caps and candidates; counts are shown cards):
1. Promote V0 as the default only if, in BOTH modes, its false cards are fewer than A's and its hits are at most
   one below A's. Otherwise the default stays A (verifier off).
2. VA (Adaption examples) replaces V0 only if, in both modes, it has fewer false cards than V0 with no fewer hits,
   or more hits with no more false cards. VA is never promoted over V0 on a tie.
3. VR is reported for comparison only. No condition is re-run on heldout2 except for transport failures
   (ConnectError/timeouts), which are re-run and disclosed.
