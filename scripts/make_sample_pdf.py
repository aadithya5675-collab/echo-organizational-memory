"""Builds samples/docs/horizon-release-4.2-retrospective-2026-04.pdf (synthetic, text-based, 2 pages).
Dev-only: needs reportlab (`pip install reportlab`). The generated PDF is committed so Echo itself never needs it."""
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

OUT = Path(__file__).resolve().parent.parent / "samples" / "docs" / "horizon-release-4.2-retrospective-2026-04.pdf"
ss = getSampleStyleSheet()
H1, H2, P = ss["Title"], ss["Heading2"], ss["BodyText"]

page1 = [
    ("h1", "Horizon release 4.2 technical retrospective"),
    ("p", "Northstar Engineering (fictional company). Synthetic demo document."),
    ("p", "Date: 16 April 2026. Authors: Priya Raman, Daniel Ortiz. Project: Horizon (customer acknowledgement service)."),
    ("h2", "Summary"),
    ("p", "After the release 4.2 deployment on 7 April, customers periodically received order acknowledgements late. "
          "Some requests hung for more than 40 seconds and then completed, others timed out. The pattern repeated for "
          "three days, mostly in the hour after each deployment or pool restart. All figures in this document are fictional."),
    ("h2", "Symptoms"),
    ("p", "Requests waited without any error, then a subset of workers recovered on their own after their database "
          "sessions were re-established. CPU and memory looked normal. Workers that were restarted by hand were healthy again."),
    ("h2", "Root cause"),
    ("p", "During the rolling deployment the connection pool failed over to the standby database. Connection workers kept "
          "stale database handles to the old primary and kept waiting on sockets that would never answer. Nothing checked a "
          "connection before handing it to a request, so stale handles were reused until the operating system timed them out."),
]
page2 = [
    ("h2", "What we tried"),
    ("p", "Attempt 1 - doubling the number of workers. Outcome: failed; it made things worse, because the new workers also "
          "picked up stale connections and the wait queue grew."),
    ("p", "Attempt 2 - letting clients retry without limit. Outcome: failed; unlimited retries saturated the dispatch queue "
          "and caused a full outage for eleven minutes."),
    ("p", "Attempt 3 - recycling every connection after 500 requests or 10 minutes, whichever comes first, plus a health-check "
          "guard that validates a connection before checkout and drains the pool on every deploy. Outcome: worked; "
          "delayed acknowledgements stopped within an hour."),
    ("h2", "Lessons"),
    ("p", "Lesson: after a deployment or failover, suspect stale pooled connections when requests wait silently and recover "
          "after sessions are restarted. Validate connections before use and recycle them on a threshold."),
    ("p", "Lesson: never answer a connection problem with unlimited retries; bound them (see the May retry decision)."),
    ("h2", "Follow-up actions"),
    ("p", "Add a failover scenario to the load test (owner: Mei Lin). Record a decision on retry limits (owner: Priya Raman)."),
]


def flow(items):
    out = []
    for kind, text in items:
        out.append(Paragraph(text, {"h1": H1, "h2": H2, "p": P}[kind]))
        out.append(Spacer(1, 4))
    return out


SimpleDocTemplate(str(OUT), pagesize=A4, title="Horizon release 4.2 technical retrospective",
                  author="Northstar Engineering (fictional)").build(flow(page1) + [PageBreak()] + flow(page2))
print(OUT)
