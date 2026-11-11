"""Pure semantic-clustering logic for the Text Mining specialist.

Kept separate from the sentence-transformers model loading so clustering and
labeling can be unit-tested with plain numpy arrays, no model download needed.
"""

import numpy as np
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.mixture import GaussianMixture
from sklearn.decomposition import PCA

_MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
_model = None  # lazy singleton — only loaded when embed_texts() is actually called


def project_records(records: list[dict], embeddings: np.ndarray, clusters: list[dict]) -> dict:
    """Project the same embeddings used for clustering; never synthesize positions."""
    vectors = np.asarray(embeddings, dtype=float)
    if vectors.ndim != 2 or len(vectors) != len(records) or not np.isfinite(vectors).all():
        raise ValueError("Projection needs one finite embedding per record")
    membership = {rid: c["cluster_id"] for c in clusters for rid in c["record_ids"]}
    if any(r["id"] not in membership for r in records):
        raise ValueError("Every projected record must have a cluster assignment")
    coordinates = np.zeros((len(records), 2))
    variance = np.zeros(2)
    components = min(2, len(records), vectors.shape[1])
    # A singleton or identical vectors have no variance; retain coincident dots.
    if len(records) > 1 and components and np.any(vectors != vectors[0]):
        pca = PCA(n_components=components, svd_solver="full")
        coordinates[:, :components] = pca.fit_transform(vectors)
        variance[:components] = pca.explained_variance_ratio_
    return {
        "method": "pca",
        "explained_variance_ratio": variance.tolist(),
        "points": [
            {"record_id": r["id"], "title": r.get("title", ""),
             "cluster_id": membership[r["id"]], "x": float(coordinates[i, 0]), "y": float(coordinates[i, 1])}
            for i, r in enumerate(records)
        ],
    }


def embed_texts(texts: list[str]) -> np.ndarray:
    global _model
    if _model is None:
        from sentence_transformers import SentenceTransformer

        _model = SentenceTransformer(_MODEL_NAME)
    return np.asarray(_model.encode(texts))


def choose_n_clusters(n_records: int) -> int:
    if n_records < 2:
        return 1
    return max(2, min(6, n_records // 8))


def _label_cluster(texts: list[str]) -> list[str]:
    if not texts:
        return []
    try:
        vectorizer = CountVectorizer(stop_words="english", max_features=3)
        vectorizer.fit(texts)
        return list(vectorizer.get_feature_names_out())
    except ValueError:
        return []  # e.g. all-stopword / empty vocabulary for a tiny cluster


def cluster_records(records: list[dict], embeddings: np.ndarray, n_clusters: int) -> dict:
    """Fit a Gaussian Mixture Model over embeddings and build labeled cluster summaries.

    Falls back to a single degenerate cluster when there are too few records to
    fit a GMM at all — sklearn requires >= 2 samples regardless of n_components,
    so a 1-record corpus (or 0) must degrade gracefully rather than crash.
    """
    if len(records) < 2:
        if not records:
            return {"n_clusters": 0, "clusters": []}
        titles = [r["title"] for r in records]
        top_keywords = _label_cluster(titles)
        return {
            "n_clusters": 1,
            "clusters": [
                {
                    "cluster_id": 0,
                    "label": ", ".join(top_keywords) if top_keywords else "All records",
                    "size": len(records),
                    "top_keywords": top_keywords,
                    "representative_titles": titles[:3],
                    "record_ids": [r["id"] for r in records],
                }
            ],
        }

    gmm = GaussianMixture(n_components=n_clusters, random_state=42)
    labels = gmm.fit_predict(embeddings)
    probabilities = gmm.predict_proba(embeddings)

    clusters = []
    for cluster_id in range(n_clusters):
        member_indices = [i for i, label in enumerate(labels) if label == cluster_id]
        if not member_indices:
            continue

        member_titles = [records[i]["title"] for i in member_indices]
        top_keywords = _label_cluster(member_titles)

        ranked = sorted(member_indices, key=lambda i: probabilities[i][cluster_id], reverse=True)
        representative_titles = [records[i]["title"] for i in ranked[:3]]

        clusters.append(
            {
                "cluster_id": cluster_id,
                "label": ", ".join(top_keywords) if top_keywords else f"Cluster {cluster_id}",
                "size": len(member_indices),
                "top_keywords": top_keywords,
                "representative_titles": representative_titles,
                "record_ids": [records[i]["id"] for i in member_indices],
            }
        )

    return {"n_clusters": len(clusters), "clusters": clusters}
