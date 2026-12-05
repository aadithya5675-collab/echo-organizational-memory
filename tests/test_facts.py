"""Fact memory adapter with a stubbed graph (no Ollama, no Graphiti)."""
from datetime import datetime, timezone
from types import SimpleNamespace

from echo.facts import FactMemory
from tests.conftest import add


def raw(uuid, fact, eps, subj="Atlas", obj="Reports", valid="2026-07-09T00:00:00+00:00", inv=None, exp=None):
    return {"uuid": uuid, "fact": fact, "valid_at": valid, "invalid_at": inv, "expired_at": exp, "episodes": eps,
            "subject": subj, "object": obj}


class Stub(FactMemory):
    def __init__(self, root, edges=(), **kw):
        super().__init__(root, enabled=True, **kw)
        self.edges, self.added, self.removed, self.boom = list(edges), [], [], None

    async def _a_all(self):
        return self.edges

    async def _a_search(self, q, k):
        return self.edges[:k]

    async def _a_add(self, **kw):
        if self.boom:
            raise self.boom
        self.added.append(kw)
        return f"ep{len(self.added)}"

    async def _a_remove(self, uuid):
        self.removed.append(uuid)


def test_add_version_builds_episode(store, tmp_path):
    v = add(store, "k", "Atlas sends reports every Friday.", occurred="2026-07-09", title="Cadence")
    fm = Stub(tmp_path / "f")
    assert fm.add_version(store, v["id"]) == "done"
    kw = fm.added[0]
    assert kw["name"] == v["id"] and kw["episode_body"].startswith("Atlas sends")
    assert kw["reference_time"] == datetime(2026, 7, 9, tzinfo=timezone.utc)
    assert kw["source_description"] == "Horizon · Cadence · v1"
    assert fm._map() == {"ep1": v["id"]}
    assert fm.add_version(store, v["id"]) == "done"
    assert len(fm.added) == 1
    fm.remove_version(v["id"])
    assert fm.removed == ["ep1"] and fm._map() == {}
    fm.close()


def test_reference_time_falls_back_to_created_at(store, tmp_path):
    v = add(store, "k", "Some undated note about Atlas.", occurred=None)
    fm = Stub(tmp_path / "f")
    fm.add_version(store, v["id"])
    assert fm.added[0]["reference_time"].tzinfo is not None
    assert fm.added[0]["reference_time"].isoformat().startswith(v["created_at"][:10])


def test_errors_and_disabled(store, tmp_path):
    v = add(store, "k", "Atlas sends reports every Friday.")
    fm = Stub(tmp_path / "f")
    fm.boom = RuntimeError("secret document text " * 20)
    assert fm.add_version(store, v["id"]) == "failed"
    assert fm.last_error.startswith("RuntimeError") and len(fm.last_error) < 160
    assert fm.status()["last_error"] == fm.last_error
    off = FactMemory(tmp_path / "g", enabled=False)
    assert off.add_version(store, v["id"]) == "off" and off.search(store, "x") == [] and off.changes(store) == []
    st = off.status()
    assert st["enabled"] is False and st["reason"]


def test_source_mapping_and_filtering(store, tmp_path):
    a = add(store, "a", "Atlas weekly.", occurred="2026-07-09")
    b = add(store, "b", "Atlas fortnightly.", project="Atlas", occurred="2026-10-02")
    fm = Stub(tmp_path / "f", [raw("1", "f1", ["e1", "e2"]), raw("2", "f2", ["e2"]), raw("3", "f3", ["gone"])])
    fm._save_map({"e1": a["id"], "e2": b["id"], "gone": "deadbeef"})
    got = {f["id"]: f for f in fm.search(store, "q")}
    assert got["1"]["source_versions"] == [a["id"], b["id"]] and set(got) == {"1", "2"}
    assert [f["id"] for f in fm.search(store, "q", project="Horizon")] == ["1"]
    store.archive(b["doc_id"])
    got = {f["id"]: f for f in fm.facts(store)}
    assert set(got) == {"1"} and got["1"]["source_versions"] == [a["id"]]
    assert fm.facts(store, project="Nope") == []


def test_changes_invalidated_pairing(store, tmp_path):
    a = add(store, "d", "Atlas weekly.", occurred="2026-07-09")
    b = add(store, "d", "Atlas fortnightly.", occurred="2026-10-02", version_of=a["doc_id"])
    fm = Stub(tmp_path / "f", [
        raw("old", "Atlas sends every Friday", ["e1"], inv="2026-10-02T00:00:00+00:00"),
        raw("new", "Atlas sends fortnightly", ["e2"], valid="2026-10-02T00:00:00+00:00")])
    fm._save_map({"e1": a["id"], "e2": b["id"]})
    ch = fm.changes(store)
    assert len(ch) == 1 and ch[0]["kind"] == "invalidated"
    assert ch[0]["old"]["id"] == "old" and ch[0]["new"]["id"] == "new"


def test_possible_conflict_rule(store, tmp_path):
    a = add(store, "a", "Atlas weekly.", occurred="2026-07-09")
    b = add(store, "b", "Atlas fortnightly.", occurred="2026-08-01")
    a2 = add(store, "a", "Atlas weekly, monday.", occurred="2026-09-01", version_of=a["doc_id"])
    fm = Stub(tmp_path / "f", [raw("1", "weekly", ["e1"]), raw("2", "fortnightly", ["e2"], valid="2026-08-01T00:00:00+00:00"),
                               raw("3", "weekly monday", ["e3"], valid="2026-09-01T00:00:00+00:00")])
    fm._save_map({"e1": a["id"], "e2": b["id"], "e3": a2["id"]})
    ch = fm.changes(store)
    pairs = {tuple(f["id"] for f in c["facts"]) for c in ch}
    assert all("review" in c["kind"] for c in ch)
    assert pairs == {("1", "2"), ("2", "3")}  # 1 vs 3 share a document: not a conflict
    # non-overlapping validity is not a conflict
    fm.edges[0]["invalid_at"] = "2026-07-20T00:00:00+00:00"
    assert {tuple(f["id"] for f in c["facts"]) for c in fm.changes(store) if "review" in c["kind"]} == {("2", "3")}
