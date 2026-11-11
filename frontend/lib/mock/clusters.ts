import type { TextMiningResult } from "@/lib/types";

const CLUSTER_DEFS = [
  {
    label: "LLM Agent Planning & Tool Use",
    size: 412,
    top_keywords: ["planning", "tool-calling", "reasoning"],
    representative_titles: [
      "Autonomous Agentic Systems: A Framework for Goal-Directed Task Decomposition",
      "Tool-Augmented Large Language Models for Complex Reasoning",
      "A Taxonomy of Tool-Calling Behaviors in Language Model Agents",
    ],
  },
  {
    label: "Healthcare & Clinical Applications",
    size: 268,
    top_keywords: ["clinical", "diagnostic", "triage"],
    representative_titles: [
      "Explainable AI Approaches for Clinical Diagnostic Support",
      "Agentic Decision Support for Patient Triage in Emergency Settings",
      "Electronic Health Record Grounding for Clinical Question Answering",
    ],
  },
  {
    label: "Multi-Agent Coordination",
    size: 231,
    top_keywords: ["coordination", "multi-agent", "collaboration"],
    representative_titles: [
      "A Survey of Collaborative Multi-Agent Systems in Distributed Decision Support",
      "Coordination Strategies in Multi-Agent Reinforcement Learning",
      "Scalable Orchestration of Specialist Agents in Analysis Pipelines",
    ],
  },
  {
    label: "Evaluation, Safety & Trust",
    size: 198,
    top_keywords: ["evaluation", "safety", "trust"],
    representative_titles: [
      "Benchmarking Long-Horizon Planning in LLM-Based Agents",
      "Trust and Transparency in Agentic AI Decision-Making Systems",
      "Human-in-the-Loop Oversight for Autonomous Agents",
    ],
  },
  {
    label: "Retrieval-Augmented & Knowledge-Grounded Agents",
    size: 138,
    top_keywords: ["retrieval", "knowledge graphs", "grounding"],
    representative_titles: [
      "Retrieval-Augmented Generation for Domain-Specific Question Answering",
      "Knowledge Graph-Grounded Agents for Enterprise Applications",
      "Grounding Agent Reasoning in Structured External Memory",
    ],
  },
];

export const MOCK_TEXT_MINING_RESULT: TextMiningResult = {
  n_clusters: CLUSTER_DEFS.length,
  clusters: CLUSTER_DEFS.map((c, i) => ({
    cluster_id: i,
    label: c.label,
    size: c.size,
    top_keywords: c.top_keywords,
    representative_titles: c.representative_titles,
    record_ids: [],
  })),
};
