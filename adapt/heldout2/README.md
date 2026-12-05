# Held-out evaluation set v2: ECHO proactive cross-project discovery

Provenance: fully synthetic, written by an AI assistant for TRIVORA 2026. Fictional organization "Larkmoor Cooperative"; all people, projects, figures and events are invented. Released under CC0. Written independently of `adapt/seed/`, `adapt/heldout/` and the `samples/` corpus themes.

Contents
- `library/` + `manifest.json`: 15 history documents (14 doc_keys; the Marl freeze-thaw decision has a v2 using `version_of`). Projects: Marl (hospital lab), Quillon (warehouse), Sedge (greenhouse), Brindle (textile print line), Tansy (mobile banking app).
- `notes/` + `labels.json`: 22 new notes with expected matches. Counts: 7 positive, 3 positive_no_outcome, 7 hard_negative, 2 uncertain, 2 unrelated, 1 supersession.
- `validate.py`: stdlib consistency check (`python validate.py`).

Rules
- This set is frozen. Never use it for tuning, prompt iteration, training, or in Adaption jobs.
- Do not edit labels after seeing system results; report results as-is.
- Expected doc_key for a superseded decision is the shared base key (`marl-thaw-cycles`).
- For `uncertain` notes (expect null) showing nothing is the correct behavior.
