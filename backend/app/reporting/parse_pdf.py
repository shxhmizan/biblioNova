"""Isolated PDF text extraction; invoked by a worker, never an HTTP parser."""

import json
import re
import sys


def extract(path, max_pages):
    from pypdf import PdfReader

    reader = PdfReader(path, strict=True)
    if reader.is_encrypted:
        raise ValueError("Encrypted PDFs are not supported")
    if len(reader.pages) > max_pages:
        raise ValueError("PDF page limit exceeded")
    passages, total = [], 0
    for index, page in enumerate(reader.pages):
        contents = page.get_contents()
        if contents and len(contents.get_data()) > 8000000:
            raise ValueError("Decompressed page exceeds limit")
        text = page.extract_text() or ""
        if len(text) > 60000:
            raise ValueError("Extracted page exceeds limit")
        total += len(text)
        if total > 1500000:
            raise ValueError("Document text exceeds limit")
        section = None
        for chunk in re.split(r"\n\s*\n", text):
            chunk = chunk.strip()
            if not chunk:
                continue
            # Headings are hints, not inferred author claims.
            if len(chunk) < 120 and re.match(r"^(?:\d+(?:\.\d+)*\s+)?[A-Z][A-Za-z &:-]+$", chunk):
                section = chunk[:200]
            for offset in range(0, len(chunk), 1800):
                passages.append(
                    {"page_index": index, "section": section, "text": chunk[offset : offset + 1800]}
                )
    readable = sum(len(p["text"].strip()) for p in passages)
    if readable < max(100, len(reader.pages) * 30):
        raise ValueError("No reliable text layer. OCR is unavailable; upload a searchable PDF.")
    return {
        "page_count": len(reader.pages),
        "passages": passages,
        "partial_text_warning": "OCR not used. Check pages containing scanned figures or tables.",
    }


if __name__ == "__main__":
    try:
        import resource

        # pypdf decompression is additionally isolated behind time and address-space limits.
        if sys.platform == "linux":
            resource.setrlimit(resource.RLIMIT_AS, (1024 * 1024 * 1024, 1024 * 1024 * 1024))
        resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
        print(json.dumps(extract(sys.argv[1], int(sys.argv[2]))))
    except Exception:
        print(
            json.dumps(
                {
                    "error": (
                        "PDF extraction failed or limits exceeded. A readable, unencrypted "
                        "text PDF is required; OCR is unavailable."
                    )
                }
            )
        )
        sys.exit(1)
