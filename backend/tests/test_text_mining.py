import numpy as np

from agents.text_mining_analysis import choose_n_clusters, cluster_records


def test_choose_n_clusters_scales_with_corpus_size():
    assert choose_n_clusters(1) == 1
    assert choose_n_clusters(10) == 2
    assert choose_n_clusters(100) == 6  # capped at 6


def test_cluster_records_assigns_every_record_and_labels_clusters():
    records = [
        {"id": "a", "title": "Agentic AI planning methods"},
        {"id": "b", "title": "Agentic AI planning approaches"},
        {"id": "c", "title": "Healthcare diagnostic imaging models"},
        {"id": "d", "title": "Healthcare diagnostic imaging techniques"},
    ]
    # Two well-separated blobs so GMM has an easy, deterministic job.
    rng = np.random.default_rng(0)
    embeddings = np.vstack(
        [
            rng.normal(loc=0.0, scale=0.05, size=(2, 4)),
            rng.normal(loc=10.0, scale=0.05, size=(2, 4)),
        ]
    )

    result = cluster_records(records, embeddings, n_clusters=2)

    assert result["n_clusters"] == 2
    assert sum(c["size"] for c in result["clusters"]) == 4
    all_record_ids = {rid for c in result["clusters"] for rid in c["record_ids"]}
    assert all_record_ids == {"a", "b", "c", "d"}
    for cluster in result["clusters"]:
        assert cluster["label"]
        assert len(cluster["representative_titles"]) <= 3


def test_cluster_records_degrades_gracefully_for_single_record_corpus():
    # sklearn's GaussianMixture requires >= 2 samples regardless of
    # n_components — a 1-record corpus must not crash the pipeline.
    records = [{"id": "a", "title": "Agentic AI planning methods"}]
    embeddings = np.random.default_rng(0).normal(size=(1, 384))

    result = cluster_records(records, embeddings, n_clusters=1)

    assert result["n_clusters"] == 1
    assert result["clusters"][0]["size"] == 1
    assert result["clusters"][0]["record_ids"] == ["a"]


def test_cluster_records_handles_empty_corpus():
    result = cluster_records([], np.empty((0, 384)), n_clusters=1)
    assert result == {"n_clusters": 0, "clusters": []}


def test_real_projection_preserves_2d_geometry_and_id_membership():
    from agents.text_mining_analysis import project_records
    records = [{"id": rid, "title": rid} for rid in ["c", "a", "b"]]
    vectors = np.array([[0., 0.], [2., 0.], [0., 1.]])
    clusters = [{"cluster_id": 8, "record_ids": ["a"]}, {"cluster_id": 3, "record_ids": ["b", "c"]}]
    projection = project_records(records, vectors, clusters)
    points = projection["points"]
    assert [p["record_id"] for p in points] == ["c", "a", "b"]
    assert [p["cluster_id"] for p in points] == [3, 8, 3]
    coords = np.array([[p["x"], p["y"]] for p in points])
    original_distances = np.linalg.norm(vectors[:, None] - vectors[None, :], axis=2)
    projected_distances = np.linalg.norm(coords[:, None] - coords[None, :], axis=2)
    np.testing.assert_allclose(original_distances, projected_distances, atol=1e-12)
    assert np.isclose(sum(projection["explained_variance_ratio"]), 1.)
    assert project_records(records, vectors, clusters) == projection


def test_projection_degenerate_inputs_remain_finite_and_do_not_invent_spread():
    import json
    from agents.text_mining_analysis import project_records
    for n in (0, 1, 3):
        records = [{"id": str(i)} for i in range(n)]
        clusters = [{"cluster_id": 0, "record_ids": [r["id"] for r in records]}]
        projection = project_records(records, np.ones((n, 4)), clusters)
        assert len(projection["points"]) == n
        assert all(p["x"] == p["y"] == 0 for p in projection["points"])
        assert projection["explained_variance_ratio"] == [0., 0.]
        json.dumps(projection, allow_nan=False)


def test_projection_rejects_broken_record_alignment():
    import pytest
    from agents.text_mining_analysis import project_records
    with pytest.raises(ValueError):
        project_records([{"id": "a"}], np.zeros((2, 4)), [])
    with pytest.raises(ValueError):
        project_records([{"id": "a"}], np.array([[np.nan]]), [])
    with pytest.raises(ValueError):
        project_records([{"id": "a"}], np.zeros((1, 4)), [])


def test_node_returns_real_coordinates_without_sending_them_to_summary_llm():
    import asyncio
    from agents.nodes.text_mining import text_mining_node
    records = [{"id": str(i), "title": f"Research topic {i}"} for i in range(4)]
    vectors = np.array([[0., 1., 0.], [0.1, 1., 0.], [3., 0., 1.], [3.1, 0., 1.]])

    async def summarize(goal, result):
        assert "projection" not in result
        return "Test summary"

    state = {"goal": "Explore themes", "records": records, "routing_decision": {"activated": ["text_mining"]}}
    result = asyncio.run(text_mining_node(state, embed_fn=lambda texts: vectors, summarize_fn=summarize))
    mining = result["results"]["text_mining"]
    points = mining["projection"]["points"]
    assert len(points) == len(records)
    assert {p["record_id"] for p in points} == {r["id"] for r in records}
    for cluster in mining["clusters"]:
        assert {p["record_id"] for p in points if p["cluster_id"] == cluster["cluster_id"]} == set(cluster["record_ids"])
