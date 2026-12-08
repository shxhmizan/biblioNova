"""Trusted static renderer for validated plain-text diagram specifications."""

import io
import textwrap

import matplotlib

matplotlib.use("Agg")

from matplotlib import pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
from pydantic import Field

from app.reporting.autonomy_schemas import Diagram


class SavedDiagram(Diagram):
    # Rendering preserves historical diagrams; new model output uses Diagram.
    section_id: str = Field(pattern=r"^[1-3]\.[1-9][0-9]?$", max_length=5)


def render(spec):
    if spec.get("image_file_id"):
        from app.reporting.infographics import png_bytes

        if not spec.get("image_base64"):
            raise ValueError("Saved infographic bytes are missing; regenerate the export")
        return png_bytes(spec["image_base64"])
    diagram = SavedDiagram.model_validate(
        {k: v for k, v in spec.items() if k in Diagram.model_fields}
    )
    with plt.rc_context({"text.usetex": False, "font.family": "DejaVu Sans"}):
        labels = [
            textwrap.wrap(textwrap.shorten(label, width=180, placeholder="…"), 56) or [""]
            for label in diagram.nodes
        ]
        heights = [max(0.62, len(lines) * 0.23 + 0.28) for lines in labels]
        gap = 0.28
        total = sum(heights) + gap * (len(labels) - 1) + 0.24
        fig, ax = plt.subplots(figsize=(8, total))
        ax.set_xlim(0, 10)
        ax.set_ylim(0, total)
        ax.axis("off")
        top = total - 0.12
        for i, (lines, height) in enumerate(zip(labels, heights, strict=True)):
            bottom = top - height
            ax.add_patch(
                FancyBboxPatch(
                    (1, bottom),
                    8,
                    height,
                    boxstyle="round,pad=.04",
                    facecolor="#edf4f2",
                    edgecolor="#486a60",
                )
            )
            ax.text(
                5,
                bottom + height / 2,
                "\n".join(lines),
                ha="center",
                va="center",
                fontsize=11,
                parse_math=False,
            )
            if i < len(labels) - 1:
                ax.add_patch(
                    FancyArrowPatch(
                        (5, bottom - 0.04),
                        (5, bottom - gap + 0.04),
                        arrowstyle="-|>",
                        mutation_scale=12,
                        color="#486a60",
                    )
                )
            top = bottom - gap
        stream = io.BytesIO()
        fig.savefig(stream, format="png", bbox_inches="tight", dpi=130)
        plt.close(fig)
    return stream.getvalue()
