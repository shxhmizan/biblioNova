"""Generate a private Markdown handoff and hashed, single-use database vouchers.

Run from backend: .venv/bin/python scripts/generate_vouchers.py
The hash manifest can be imported into another environment using --import-manifest.
"""

import argparse
import json
import os
import secrets
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.billing import voucher_hash  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.models import PlanVoucher  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output", type=Path, default=Path("../docs/private-vouchers-2026-12-08.md")
    )
    parser.add_argument(
        "--manifest", type=Path, default=Path("../docs/voucher-manifest-2026-12-08.json")
    )
    parser.add_argument("--import-manifest", type=Path)
    parser.add_argument("--generate-only", action="store_true")
    args = parser.parse_args()
    if args.import_manifest:
        entries = json.loads(args.import_manifest.read_text())
    else:
        expires = datetime.now(UTC) + timedelta(days=90)
        entries, rows = [], []
        for plan in ("researcher", "lab"):
            for i in range(5):
                code = f"BN-{plan[:3].upper()}-{secrets.token_hex(10).upper()}"
                entries.append(
                    {
                        "code_hash": voucher_hash(code),
                        "plan": plan,
                        "days": 30,
                        "redeem_before": expires.isoformat(),
                    }
                )
                rows.append(f"| {plan.title()} {i + 1} | `{code}` | 30 days | Single use |")
        content = (
            "# Private BiblioNova vouchers\n\n"
            f"Generated {datetime.now(UTC).isoformat()}. Redeem before {expires.isoformat()}.\n\n"
            "Keep this file private: anyone holding a code can claim it once. Codes are not "
            "exposed in frontend assets or stored as plaintext in the database.\n\n"
            "Sign in → Settings → Plan and billing → Redeem voucher. Access starts immediately "
            "for 30 days, without a card or automatic renewal. Existing subscriptions are not "
            "cancelled. Same or lower-plan codes are rejected without consuming them. "
            "Upgrading an active voucher preserves its later expiry; vouchers do not stack.\n\n"
            "| Voucher | Code | Access | Redemption |\n|---|---|---|---|\n"
            + "\n".join(rows)
            + "\n\nRegistration: import the accompanying hash manifest into the target database "
            "after running migrations. Generation alone does not activate the codes.\n"
        )
        # Exclusive creation prevents accidentally replacing an existing handoff.
        with args.output.open("x") as file:
            os.chmod(args.output, 0o600)
            file.write(content)
        with args.manifest.open("x") as file:
            json.dump(entries, file, indent=2)
        print(f"Created {args.output} and {args.manifest}; codes omitted from terminal output.")
    if not args.generate_only:
        with SessionLocal() as db:
            added = 0
            for entry in entries:
                if not db.get(PlanVoucher, entry["code_hash"]):
                    db.add(
                        PlanVoucher(
                            **{
                                **entry,
                                "redeem_before": datetime.fromisoformat(entry["redeem_before"]),
                            }
                        )
                    )
                    added += 1
            db.commit()
        print(f"Registered {added} vouchers. Existing claims were preserved.")


if __name__ == "__main__":
    main()
