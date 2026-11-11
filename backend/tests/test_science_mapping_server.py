from mcp_servers.science_mapping import analysis

RECORDS_WITH_KEYWORDS = [
    {
        "id": "a",
        "title": "A",
        "keywords": "agentic AI; LLM; healthcare",
        "times_cited": 5,
        "cited_references": [],
    },
    {
        "id": "b",
        "title": "B",
        "keywords": "agentic AI; multi-agent systems",
        "times_cited": 2,
        "cited_references": [],
    },
    {
        "id": "c",
        "title": "C",
        "keywords": "LLM; healthcare",
        "times_cited": 1,
        "cited_references": [],
    },
]


def test_co_occurrence_filters_by_min_frequency():
    result = analysis.co_occurrence_analysis(RECORDS_WITH_KEYWORDS, min_frequency=2)
    node_ids = {n["id"] for n in result["nodes"]}
    assert node_ids == {
        "agentic ai",
        "llm",
        "healthcare",
    }  # "multi-agent systems" appears once, filtered out


def test_co_occurrence_returns_empty_when_nothing_meets_threshold():
    result = analysis.co_occurrence_analysis(RECORDS_WITH_KEYWORDS, min_frequency=10)
    assert result["nodes"] == []
    assert result["edges"] == []
    assert result["keyword_frequencies"]["documents_with_terms"] == 3


def test_document_keyword_frequency_deduplicates_and_preserves_phrases():
    result = analysis.document_keyword_frequencies([
        {"keywords": "Machine Learning; machine learning; Explainable AI"},
        {"keywords": " explainable ai ; Machine Learning "},
    ])
    assert result["documents_with_terms"] == 2
    assert result["terms"] == [
        {"term": "explainable ai", "document_frequency": 2, "source": "keywords"},
        {"term": "machine learning", "document_frequency": 2, "source": "keywords"},
    ]


def test_co_occurrence_keeps_raw_and_association_strength():
    result = analysis.co_occurrence_analysis(RECORDS_WITH_KEYWORDS, min_frequency=2)
    edge = next(e for e in result["edges"] if {e["source"], e["target"]} == {"llm", "healthcare"})
    assert edge["raw_cooccurrence"] == 2
    assert edge["association_strength"] == 0.5


def test_cocitation_returns_note_when_no_reference_data():
    records = [{"id": "a", "title": "A", "cited_references": []}]
    result = analysis.cocitation_analysis(records)
    assert result["nodes"] == []
    assert "note" in result


def test_cocitation_builds_network_from_shared_citing_papers():
    records = [
        {"id": "a", "title": "A", "times_cited": 5, "cited_references": []},
        {"id": "b", "title": "B", "times_cited": 2, "cited_references": []},
        {"id": "c", "title": "C", "times_cited": 1, "cited_references": ["a", "b"]},
    ]
    result = analysis.cocitation_analysis(records)
    assert {n["id"] for n in result["nodes"]} == {"a", "b"}
    assert result["edges"] == [{"source": "a", "target": "b", "weight": 1}]


def test_cocitation_ignores_references_outside_corpus():
    records = [
        {"id": "a", "title": "A", "times_cited": 5, "cited_references": ["not_in_corpus"]},
    ]
    result = analysis.cocitation_analysis(records)
    assert result["nodes"] == []
    assert "note" in result


def test_bibliographic_coupling_returns_note_when_no_reference_data():
    records = [{"id": "a", "title": "A", "cited_references": []}]
    result = analysis.bibliographic_coupling_analysis(records)
    assert result["nodes"] == []
    assert "note" in result


def test_bibliographic_coupling_links_papers_sharing_references():
    records = [
        {"id": "a", "title": "A", "times_cited": 5, "cited_references": ["r1", "r2", "r3"]},
        {"id": "b", "title": "B", "times_cited": 2, "cited_references": ["r1", "r2", "r4"]},
        {"id": "c", "title": "C", "times_cited": 1, "cited_references": ["r5"]},
    ]
    result = analysis.bibliographic_coupling_analysis(records, min_shared_refs=2)
    assert {n["id"] for n in result["nodes"]} == {"a", "b"}
    assert result["edges"] == [{"source": "a", "target": "b", "weight": 2}]


def test_bibliographic_coupling_filters_by_min_shared_refs():
    records = [
        {"id": "a", "title": "A", "times_cited": 5, "cited_references": ["r1", "r2"]},
        {"id": "b", "title": "B", "times_cited": 2, "cited_references": ["r1", "r3"]},
    ]
    result = analysis.bibliographic_coupling_analysis(records, min_shared_refs=2)
    assert result["nodes"] == []
    assert result["edges"] == []
