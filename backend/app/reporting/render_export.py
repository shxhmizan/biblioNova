"""Killable renderer process. Only structured text and bundled code are executed."""

import json
import sys
from pathlib import Path

from app.reporting import exports

if __name__ == "__main__":
    import resource

    resource.setrlimit(resource.RLIMIT_CPU, (60, 60))
    if sys.platform == "linux":
        resource.setrlimit(resource.RLIMIT_AS, (2 * 1024**3, 2 * 1024**3))
    state = json.loads(Path(sys.argv[1]).read_text())
    content, metadata = (exports.pdf if sys.argv[3] == "pdf" else exports.docx)(state)
    Path(sys.argv[2]).write_bytes(content)
    print(json.dumps(metadata))
