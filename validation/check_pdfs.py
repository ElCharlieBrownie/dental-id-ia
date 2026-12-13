"""Independent structural validation of generated DEMO PDFs.

Checks (stdlib only): header, xref offsets point at object headers,
Catalog/Pages/Kids/Count consistency, each Kids entry is a /Page whose
/Contents stream /Length matches the real bytes, and text extraction
from Tj literals (octal escapes decoded as WinAnsi/latin-1).
If pypdf is available in the environment, also opens each file with
pypdf and cross-checks page count and extracted text.

Run: python validation/check_pdfs.py [dir]
"""

import re
import sys
from pathlib import Path


def check_pdf(path: Path) -> dict:
    data = path.read_bytes()
    text = data.decode("latin-1")  # 1 byte == 1 char: offsets stay exact
    assert data.startswith(b"%PDF-1.4"), "bad header"
    assert text.rstrip().endswith("%%EOF"), "missing EOF"

    # --- xref offsets ---
    startxref = int(re.search(r"startxref\n(\d+)", text).group(1))
    assert text[startxref : startxref + 4] == "xref", "startxref does not point to xref"
    header = re.match(r"xref\n0 (\d+)\n", text[startxref:])
    total = int(header.group(1))
    lines = text[startxref:].split("\n")
    offsets = []
    for obj in range(1, total):
        entry = lines[2 + obj]
        offset = int(entry[:10])
        offsets.append(offset)
        marker = f"{obj} 0 obj"
        assert text[offset : offset + len(marker)] == marker, f"xref offset wrong for object {obj}"
    trailer_size = int(re.search(r"/Size (\d+)", text).group(1))
    assert trailer_size == total, "trailer /Size mismatch"

    # --- page tree ---
    count = int(re.search(r"/Count (\d+)", text).group(1))
    kids = [int(x) for x in re.findall(r"(\d+) 0 R", re.search(r"/Kids \[([^\]]+)\]", text).group(1))]
    assert len(kids) == count, f"Kids ({len(kids)}) != Count ({count})"

    extracted = []
    for kid in kids:
        page_start = text.index(f"\n{kid} 0 obj")
        page_obj = text[page_start : page_start + 400]
        assert "/Type /Page" in page_obj and "/Parent 2 0 R" in page_obj, f"object {kid} is not a Page"
        content_id = int(re.search(r"/Contents (\d+) 0 R", page_obj).group(1))
        content_start = text.index(f"\n{content_id} 0 obj")
        declared = int(re.search(r"/Length (\d+)", text[content_start : content_start + 120]).group(1))
        stream_start = text.index("stream\n", content_start) + len("stream\n")
        stream = text[stream_start : stream_start + declared]
        assert len(stream.encode("latin-1")) == declared, "stream Length mismatch"
        assert text[stream_start + declared : stream_start + declared + 9] == "endstream"
        for literal in re.findall(r"\(((?:\\.|[^()\\])*)\)\s*Tj", stream):
            extracted.append(decode_pdf_literal(literal))

    joined = "\n".join(extracted)
    for needle in ("Dental ID AI", "SIMULADO", "no constituye", "Ante mortem", "Post mortem"):
        assert needle.lower() in joined.lower(), f"missing text: {needle}"

    result = {"file": path.name, "pages": count, "bytes": len(data), "text_chars": len(joined)}

    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        assert len(reader.pages) == count, "pypdf page count mismatch"
        pypdf_text = "\n".join((p.extract_text() or "") for p in reader.pages)
        expected_name = (
            "Incisivo central superior derecho"
            if path.name == "corto.pdf"
            else "Primer molar superior derecho"
        )
        assert expected_name in pypdf_text, f"pypdf text missing: {expected_name}"
        result["pypdf_pages"] = len(reader.pages)
        result["pypdf_text_ok"] = True
    except ImportError:
        result["pypdf"] = "not installed (skipped)"
    return result


def decode_pdf_literal(literal: str) -> str:
    out = bytearray()
    i = 0
    while i < len(literal):
        ch = literal[i]
        if ch == "\\" and i + 1 < len(literal):
            nxt = literal[i + 1]
            if nxt.isdigit():
                out.append(int(literal[i + 1 : i + 4], 8))
                i += 4
                continue
            out.extend(nxt.encode("latin-1"))
            i += 2
            continue
        out.extend(ch.encode("latin-1"))
        i += 1
    return out.decode("latin-1")


if __name__ == "__main__":
    directory = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("validation/pdf-samples")
    for pdf in sorted(directory.glob("*.pdf")):
        print(check_pdf(pdf))
    print("ALL PDF CHECKS PASSED")
