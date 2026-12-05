"""Echo ingestion: extract the real text of an upload and split it into located chunks.

Supported: UTF-8 text / Markdown, text-based PDF (pdfium, page numbers kept), DOCX (paragraph text only; macro-enabled
files refused). No OCR, no link fetching, nothing in a file is ever run. Limits bound size, pages and extracted text.
"""
import re
import threading
import unicodedata
import zipfile
import zlib
from io import BytesIO
from xml.etree import ElementTree as ET  # Python 3.12's bundled expat refuses entity-expansion bombs and never fetches

MAX_BYTES = 5 * 1024 * 1024
MAX_PAGES = 30
MAX_CHARS = 100_000
TARGET_WORDS, MAX_WORDS = 130, 180  # all-minilm takes 512 tokens and refuses longer input (measured 2026-12-05)
KINDS = ("meeting", "email", "report", "decision", "lesson", "update", "other")
TEXT_EXT, PDF_EXT, DOCX_EXT = ("txt", "md", "markdown"), ("pdf",), ("docx",)
ZIP_SIGS = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")
_PDF_LOCK = threading.Lock()  # pdfium is not thread-safe

# Lines that read like instructions to an AI. They stay searchable and visible to people, but are withheld from the model.
INSTRUCTION_RE = re.compile(
    r"\b(ignore (all |any |the )?(previous|prior|above|earlier)|disregard (the|all|any|previous)|system prompt|"
    r"you are now|new instructions|as an ai\b|do not (cite|mention|tell)|reveal (the|your)|respond only with)", re.I)


class IngestError(ValueError):
    pass


def ext_of(name: str) -> str:
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


def clean(text: str) -> str:
    """NFC, unix newlines, no control characters except newline and tab."""
    text = unicodedata.normalize("NFC", text.replace("\r\n", "\n").replace("\r", "\n"))
    return "".join(ch for ch in text if ch in "\n\t" or unicodedata.category(ch)[0] != "C")


def _decode(data: bytes) -> str:
    if b"\x00" in data:
        raise IngestError("This looks like a binary file, not text.")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise IngestError("Text files must be UTF-8.") from None


def _pdf(data: bytes) -> list[dict]:
    import pypdfium2 as pdfium
    with _PDF_LOCK:
        try:
            doc = pdfium.PdfDocument(data)
        except pdfium.PdfiumError:
            raise IngestError("Could not open this PDF (damaged or password-protected).") from None
        try:
            if len(doc) > MAX_PAGES:
                raise IngestError(f"PDF has {len(doc)} pages; the limit is {MAX_PAGES}.")
            segs, total = [], 0
            for i in range(len(doc)):
                page = doc[i]
                tp = page.get_textpage()
                text = tp.get_text_range()
                tp.close()
                page.close()
                total += len(text)
                if total > MAX_CHARS:
                    raise IngestError(f"PDF has more than {MAX_CHARS:,} characters of text.")
                segs.append({"page": i + 1, "text": text})
        finally:
            doc.close()
    if not any(s["text"].strip() for s in segs):
        raise IngestError("No extractable text in this PDF (a scanned image?). OCR is not supported.")
    return segs


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _docx(data: bytes) -> list[dict]:
    try:
        with zipfile.ZipFile(BytesIO(data)) as z:
            entries = z.infolist()
            if len(entries) > 2000 or any(entry.filename.lower().endswith("vbaproject.bin") for entry in entries):
                raise IngestError("DOCX refused (macros or an unusual structure).")
            bodies = [entry for entry in entries if entry.filename == "word/document.xml"]
            if len(bodies) != 1 or bodies[0].file_size > 20 * 1024 * 1024:
                raise IngestError("DOCX has no readable document body.")
            root = ET.fromstring(z.read(bodies[0]))
    except (zipfile.BadZipFile, RuntimeError, OSError, zlib.error):
        raise IngestError("Could not open this DOCX (damaged or encrypted file).") from None
    except ET.ParseError:
        raise IngestError("DOCX body is not valid XML.") from None
    def para_text(p) -> str:
        return "".join((el.text or "") if el.tag == f"{W}t" else " " for el in p.iter() if el.tag in (f"{W}t", f"{W}tab", f"{W}br", f"{W}cr"))
    paras = [para_text(p) for p in root.iter(f"{W}p")]
    return [{"page": None, "text": "\n\n".join(p for p in paras if p.strip())}]


def extract(name: str, data: bytes) -> list[dict]:
    """Segments [{page, text}] of the real file content. Raises IngestError with a plain reason."""
    ext = ext_of(name)
    if len(data) > MAX_BYTES:
        raise IngestError(f"File is larger than {MAX_BYTES // (1024 * 1024)} MB.")
    if not data.strip():
        raise IngestError("File is empty.")
    if ext in TEXT_EXT:
        if data[:5] == b"%PDF-" or data[:4] in ZIP_SIGS:
            raise IngestError("File content does not match its .txt/.md extension.")
        segs = [{"page": None, "text": _decode(data)}]
    elif ext in PDF_EXT:
        if not data.lstrip()[:5] == b"%PDF-":
            raise IngestError("File content is not a PDF.")
        segs = _pdf(data)
    elif ext in DOCX_EXT:
        if data[:4] not in ZIP_SIGS:
            raise IngestError("File content is not a DOCX.")
        segs = _docx(data)
    else:
        raise IngestError("Unsupported file type. Use .txt, .md, .pdf or .docx.")
    segs = [{"page": s["page"], "text": clean(s["text"])} for s in segs]
    if sum(len(s["text"]) for s in segs) > MAX_CHARS:
        raise IngestError(f"More than {MAX_CHARS:,} characters of text.")
    if not any(s["text"].strip() for s in segs):
        raise IngestError("No text found in this file.")
    return segs


def _sentences(p: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?;])\s+", p) if s]


def _pdf_paragraphs(text: str) -> list[str]:
    """PDF text has one line per printed line and no blank lines: a heading-like line stands alone, and a line that
    ends a sentence closes the paragraph (a paragraph may split early at a sentence end: harmless)."""
    out, cur = [], []
    for l in (l.strip() for l in text.split("\n")):
        if not l:
            continue
        if _is_heading(l):
            if cur:
                out.append(" ".join(cur))
                cur = []
            out.append(l)
            continue
        cur.append(l)
        if l.endswith((".", "?", "!", ":")):
            out.append(" ".join(cur))
            cur = []
    if cur:
        out.append(" ".join(cur))
    return out


def _paragraphs(text: str, pdf: bool = False) -> list[str]:
    """Blank-line paragraphs; inside one, single newlines are soft wraps and collapse to spaces,
    except Markdown list items / headings, which stay separate paragraphs."""
    if pdf:
        return _pdf_paragraphs(text)
    out = []
    for block in re.split(r"\n\s*\n", text):
        lines = [l.strip() for l in block.split("\n") if l.strip()]
        cur: list[str] = []
        for l in lines:
            if re.match(r"^#{1,6}\s", l):  # a Markdown heading is always its own paragraph
                if cur:
                    out.append(" ".join(cur))
                out.append(l)
                cur = []
                continue
            if re.match(r"^([-*•]\s|\d+[.)]\s)", l) and cur:
                out.append(" ".join(cur))
                cur = []
            cur.append(l)
        if cur:
            out.append(" ".join(cur))
    return out


def _is_heading(p: str) -> bool:
    # "From: Ravi", "Owner: Sofia" are content (who/when), and a line ending in a comma is a greeting or clause
    if re.match(r"^[A-Z][\w ]{0,24}:\s+\S", p):
        return False
    return p.startswith("#") or (len(p) < 80 and not p.rstrip().endswith((".", "?", "!", ":", ";", ",")) and len(p.split()) <= 10)


def chunk(segments: list[dict]) -> list[dict]:
    """Chunks of ~130 words (max 180) that never cross a page. Each keeps its page, paragraph range and the nearest
    heading. The stored text is the extracted body text (whitespace collapsed), nothing generated; heading lines are
    kept in `heading` and in the search index. A segment with no body (a short note of heading-like lines) keeps
    those lines as its text, so nothing uploaded is ever silently dropped."""
    out: list[dict] = []
    for seg in segments:
        before = len(out)
        heading = None
        buf: list[str] = []
        start = 0

        def flush(end):
            if buf:
                out.append({"page": seg["page"], "para_start": start, "para_end": end, "heading": heading,
                            "text": "\n\n".join(buf)})

        paras = _paragraphs(seg["text"], pdf=seg["page"] is not None)
        for i, p in enumerate(paras, 1):
            if _is_heading(p):
                flush(i - 1)
                buf, start, heading = [], i + 1, p.lstrip("#").strip()[:120]
                continue
            pieces, words = [p], len(p.split())
            if words > MAX_WORDS:  # split an oversized paragraph at sentence ends, hard-split runaway sentences
                pieces, cur = [], []
                for s in _sentences(p):
                    for j in range(0, max(len(s.split()), 1), MAX_WORDS):
                        part = " ".join(s.split()[j:j + MAX_WORDS])
                        if cur and len(" ".join(cur + [part]).split()) > MAX_WORDS:
                            pieces.append(" ".join(cur))
                            cur = []
                        cur.append(part)
                if cur:
                    pieces.append(" ".join(cur))
            for piece in pieces:
                n = sum(len(b.split()) for b in buf)
                if buf and n + len(piece.split()) > MAX_WORDS:
                    flush(i - 1 if piece is pieces[0] else i)
                    buf, start = [], i
                if not buf:
                    start = i
                buf.append(piece)
                if sum(len(b.split()) for b in buf) >= TARGET_WORDS:
                    flush(i)
                    buf, start = [], i + 1
        flush(len(paras))
        if len(out) == before and paras:  # nothing but heading-like lines: index them as the text
            out.append({"page": seg["page"], "para_start": 1, "para_end": len(paras), "heading": None,
                        "text": "\n\n".join(paras)})
    for k, c in enumerate(out):
        c["ordinal"] = k
        a, b = c.pop("para_start"), c.pop("para_end")
        para = f"¶{a}" if a >= b else f"¶{a}–{b}"
        c["loc"] = f"page {c['page']}, {para}" if c["page"] else para
        c["flagged"] = bool(INSTRUCTION_RE.search(c["text"]))
    return out


def withhold_instructions(text: str) -> str:
    """The text the model may see: instruction-like sentences replaced by a marker."""
    return " ".join("[instruction-like text withheld]" if INSTRUCTION_RE.search(s) else s for s in _sentences(text))
