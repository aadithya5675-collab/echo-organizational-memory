# Held-out evaluation set: ECHO proactive cross-project discovery

Provenance: fully synthetic, written by an AI assistant for TRIVORA 2026. Fictional organization "Kestrel Dynamics"; all people, projects, figures and events are invented. Released under CC0. Written independently of `adapt/seed/` and of the `samples/` corpus themes.

Contents
- `library/` + `manifest.json`: 16 history documents (15 doc_keys; the Skua soak gate has a v2 using `version_of`). Projects: Fulmar (robotics arm), Plover (rover), Merlin (sensor pod), Osprey (thermal bench), Skua (production line).
- `notes/` + `labels.json`: 25 new notes with expected matches. Counts: 10 positive, 4 positive_no_outcome, 7 hard_negative, 2 unrelated, 2 supersession.
- `validate.py`: stdlib consistency check (`python validate.py`).

Flagship pair: note `notes/flagship-arm-brownout.md` (Plover) -> `fulmar-rail-sag`; distractor with the same jargon but a mechanical cause: `plover-binding-lesson`.

Rules
- This set is frozen. Never use it for tuning, prompt iteration, training, or in Adaption jobs.
- Do not edit labels after seeing system results; report results as-is.
- Expected doc_key for a superseded decision is the shared base key (`skua-soak-gate`).
