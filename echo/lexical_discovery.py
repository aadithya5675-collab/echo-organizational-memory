"""Local lexical evidence for discovery when sentence embeddings are unavailable."""
import math
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from heapq import nsmallest
from itertools import chain
from typing import NamedTuple

from .ingest import INSTRUCTION_RE
from .retrieval import sentences, terms

METHOD = "passage-overlap-v1"
BOILERPLATE = {"new", "old", "team", "project", "note", "notes", "use", "used"}


class Passage(NamedTuple):
    version_id: str
    chunk_id: str
    text: str
    words: set[str]


def _passages(chunks):
    seen = set()
    for chunk in chunks:
        for text in sentences(chunk["text"]):
            key = (chunk["version_id"], text.casefold())
            if key in seen or INSTRUCTION_RE.search(text):
                continue
            seen.add(key)
            words = set(terms(text)) - BOILERPLATE
            words = {word for word in words if not word.isdecimal()}
            if words:
                yield Passage(chunk["version_id"], chunk["id"], text, words)


def _stems(words: list[str]) -> dict[str, str]:
    # Use the same Porter tokenizer as the search index, including its Unicode handling.
    with closing(sqlite3.connect(":memory:")) as c:
        c.execute("CREATE VIRTUAL TABLE tokens USING fts5(body, tokenize='porter unicode61')")
        c.execute("CREATE VIRTUAL TABLE vocab USING fts5vocab(tokens, 'instance')")
        c.executemany("INSERT INTO tokens(body) VALUES(?)", ((word,) for word in words))
        return {words[rowid - 1]: stem for stem, rowid in c.execute("SELECT term, doc FROM vocab")}


def rank(new_chunks, old_chunks) -> dict[str, dict]:
    """Score shared terms in context, returning source passages for each version with evidence."""
    new = list(_passages(new_chunks))
    if not new:
        return {}
    old = list(_passages(old_chunks))
    if not old:
        return {}
    words = sorted({word for passage in chain(new, old) for word in passage.words})
    stems = _stems(words)
    surface = {stems[w]: w for passage in new for w in sorted(passage.words) if w in stems}
    new_terms = [{stems[w] for w in passage.words if w in stems} for passage in new]
    old_terms = [{stems[w] for w in passage.words if w in stems} for passage in old]
    new_doc = set().union(*new_terms)
    old_docs = defaultdict(set)
    postings = defaultdict(list)
    for passage, ts in zip(old, old_terms):
        old_docs[passage.version_id].update(ts)
    for i, ts in enumerate(new_terms):
        for t in ts:
            postings[t].append(i)
    freq = Counter(t for ts in old_docs.values() for t in ts)
    weights = {t: math.log1p(len(old_docs) / (freq[t] + 1)) for t in set(freq) | new_doc}

    def weight(ts):
        return math.fsum(weights[t] for t in ts)

    def norm(ts):
        return math.sqrt(weight(ts)) or 1

    new_norm = [norm(ts) for ts in new_terms]
    eligible = {vid for vid, ts in old_docs.items() if len(ts & new_doc) >= 3}
    matches = defaultdict(list)
    for j, ts in enumerate(old_terms):
        vid = old[j].version_id
        if vid not in eligible:
            continue
        old_norm = norm(ts)
        pairs = ((weight(ts & new_terms[i]) / (new_norm[i] * old_norm), i, j)
                 for i, common in Counter(i for t in ts for i in postings[t]).items() if common >= 2)
        # Only the best two matches for an older passage can contribute to two independent pairs.
        matches[vid].extend(nsmallest(2, pairs, key=lambda pair: (-pair[0], pair[1])))

    doc_norm = norm(new_doc)
    ranked = {}
    for vid, pairs in matches.items():
        if not pairs:
            continue
        pairs.sort(key=lambda pair: (-pair[0], pair[1], pair[2]))
        first = pairs[0]
        second = next((pair for pair in pairs[1:] if pair[1] != first[1] and pair[2] != first[2]), None)
        shared = new_doc & old_docs[vid]
        doc_score = weight(shared) / (doc_norm * norm(old_docs[vid]))
        score = 0.50 * doc_score + 0.35 * first[0] + 0.15 * (second[0] if second else 0)
        evidence = [first, second] if second else [first]
        overlapping = set().union(*(new_terms[i] & old_terms[j] for _, i, j in evidence))
        ranked[vid] = {
            "score": score,
            "shared_terms": [surface[t] for t in sorted(overlapping, key=lambda t: (-weights[t], t))[:8]],
            "pairs": [{"new_chunk": new[i].chunk_id, "old_chunk": old[j].chunk_id,
                       "new_sentence": new[i].text, "old_sentence": old[j].text, "similarity": round(similarity, 4)}
                      for similarity, i, j in evidence],
        }
    return ranked
