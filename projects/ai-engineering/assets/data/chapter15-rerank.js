/**
 * Chapter 15's recorded reranker data: the corpus's 40 documents and, for
 * each of the 100 labelled Kestrel questions, the plain vector search's top
 * 10 and the trained feature-based learning-to-rank model's re-ordering of
 * the same candidates.
 *
 * Checked 2026-11-25: generated from code/ts/labs/15/rerank-scores.json, whose
 * scores come from the pinned model in shared/reranker/model.json. The model
 * is a logistic-regression learning-to-rank model, NOT a transformer
 * cross-encoder; no model was downloaded or run live in the browser.
 *
 * before[i].score is the plain search's cosine similarity. after[i].score
 * is the trained reranker's score; after[i].originalRank is the position the
 * document held before reranking, counting from 0.
 */
window.CH15_RERANK = {
 "documents": [
  {
   "id": "KES-DOC-001",
   "title": "Platform service map"
  },
  {
   "id": "KES-DOC-002",
   "title": "On-call handoff and incident roles"
  },
  {
   "id": "KES-DOC-003",
   "title": "Atlas release and rollback"
  },
  {
   "id": "KES-DOC-004",
   "title": "API quotas and retry headers"
  },
  {
   "id": "KES-DOC-005",
   "title": "Relay webhook delivery contract"
  },
  {
   "id": "KES-DOC-006",
   "title": "Write idempotency ledger"
  },
  {
   "id": "KES-DOC-007",
   "title": "Finch index freshness and tombstones"
  },
  {
   "id": "KES-DOC-008",
   "title": "Platform retrieval authorization"
  },
  {
   "id": "KES-DOC-009",
   "title": "Answer cache isolation"
  },
  {
   "id": "KES-DOC-010",
   "title": "Mixed-format ingestion checklist"
  },
  {
   "id": "KES-DOC-011",
   "title": "Platform deletion cascade"
  },
  {
   "id": "KES-DOC-012",
   "title": "Platform data policy and residency"
  },
  {
   "id": "KES-DOC-013",
   "title": "Structured logs and redaction"
  },
  {
   "id": "KES-DOC-014",
   "title": "SSO membership refresh"
  },
  {
   "id": "KES-DOC-015",
   "title": "Workspace UI filter state"
  },
  {
   "id": "KES-DOC-016",
   "title": "SDK pagination and cancellation"
  },
  {
   "id": "KES-DOC-017",
   "title": "Tenant export jobs"
  },
  {
   "id": "KES-DOC-018",
   "title": "Incident review: Finch tombstone backlog"
  },
  {
   "id": "KES-DOC-019",
   "title": "Durable backlog checkpoints"
  },
  {
   "id": "KES-DOC-020",
   "title": "Ticket triage label policy"
  },
  {
   "id": "KES-DOC-021",
   "title": "Retrieval evaluation protocol"
  },
  {
   "id": "KES-DOC-022",
   "title": "Training exports and synthetic canaries"
  },
  {
   "id": "KES-DOC-023",
   "title": "Scoped MCP tool credentials"
  },
  {
   "id": "KES-DOC-024",
   "title": "Platform usage invoice rules"
  },
  {
   "id": "KES-DOC-025",
   "title": "Quarantined vendor note: inert injection fixture"
  },
  {
   "id": "KES-DOC-026",
   "title": "Commerce service ownership"
  },
  {
   "id": "KES-DOC-027",
   "title": "Commerce invoice lifecycle"
  },
  {
   "id": "KES-DOC-028",
   "title": "Commerce credit approval matrix"
  },
  {
   "id": "KES-DOC-029",
   "title": "Tax rounding and display"
  },
  {
   "id": "KES-DOC-030",
   "title": "Checkout session recovery"
  },
  {
   "id": "KES-DOC-031",
   "title": "Mosaic report freshness"
  },
  {
   "id": "KES-DOC-032",
   "title": "Ledger reconciliation exceptions"
  },
  {
   "id": "KES-DOC-033",
   "title": "Customer portal navigation"
  },
  {
   "id": "KES-DOC-034",
   "title": "Commerce privileged access"
  },
  {
   "id": "KES-DOC-035",
   "title": "Commerce retention and erasure"
  },
  {
   "id": "KES-DOC-036",
   "title": "Subscription proration rules"
  },
  {
   "id": "KES-DOC-037",
   "title": "Incident review: checkout response race"
  },
  {
   "id": "KES-DOC-038",
   "title": "Commerce restore rehearsal"
  },
  {
   "id": "KES-DOC-039",
   "title": "Commerce queue circuit breaker"
  },
  {
   "id": "KES-DOC-040",
   "title": "Accessible invoice tables"
  }
 ],
 "questions": [
  {
   "id": "KES-QUESTION-001",
   "text": "Which platform service delivers webhooks?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-001"
   ],
   "before": [
    {
     "id": "KES-DOC-001",
     "score": 0.527
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2798
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2739
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2309
    },
    {
     "id": "KES-DOC-029",
     "score": 0.2301
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2236
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-019",
     "score": 0.1721
    },
    {
     "id": "KES-DOC-015",
     "score": 0.124
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1155
    }
   ],
   "after": [
    {
     "id": "KES-DOC-001",
     "score": 0.1231,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0518,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-026",
     "score": 0.05,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0368,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0278,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0263,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0258,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0217,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0182,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0172,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-002",
   "text": "What is the authority for platform document permissions?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-001"
   ],
   "before": [
    {
     "id": "KES-DOC-022",
     "score": 0.433
    },
    {
     "id": "KES-DOC-001",
     "score": 0.4167
    },
    {
     "id": "KES-DOC-015",
     "score": 0.3922
    },
    {
     "id": "KES-DOC-035",
     "score": 0.3686
    },
    {
     "id": "KES-DOC-004",
     "score": 0.3175
    },
    {
     "id": "KES-DOC-013",
     "score": 0.3175
    },
    {
     "id": "KES-DOC-003",
     "score": 0.3015
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2949
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2831
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2828
    }
   ],
   "after": [
    {
     "id": "KES-DOC-001",
     "score": 0.0826,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0749,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0557,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0508,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0471,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-013",
     "score": 0.039,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0364,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0312,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0267,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0195,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-003",
   "text": "How often should support update an active severity-one incident?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-002"
   ],
   "before": [
    {
     "id": "KES-DOC-002",
     "score": 0.3464
    },
    {
     "id": "KES-DOC-027",
     "score": 0.3077
    },
    {
     "id": "KES-DOC-012",
     "score": 0.21
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1698
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1361
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1204
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0745
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0722
    },
    {
     "id": "KES-DOC-021",
     "score": 0.07
    },
    {
     "id": "KES-DOC-020",
     "score": 0.063
    }
   ],
   "after": [
    {
     "id": "KES-DOC-002",
     "score": 0.084,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-006",
     "score": 0.048,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0377,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0362,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0358,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0355,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0354,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0334,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0198,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0188,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-004",
   "text": "When may the platform incident commander close an incident?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-002"
   ],
   "before": [
    {
     "id": "KES-DOC-012",
     "score": 0.3363
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2774
    },
    {
     "id": "KES-DOC-028",
     "score": 0.272
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2365
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2313
    },
    {
     "id": "KES-DOC-018",
     "score": 0.2148
    },
    {
     "id": "KES-DOC-023",
     "score": 0.206
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1816
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1538
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1273
    }
   ],
   "after": [
    {
     "id": "KES-DOC-012",
     "score": 0.0564,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0521,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0519,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0488,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0458,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0456,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0452,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0362,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0265,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0206,
     "originalRank": 2
    }
   ]
  },
  {
   "id": "KES-QUESTION-005",
   "text": "What fraction of Atlas traffic enters the initial canary?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-003"
   ],
   "before": [
    {
     "id": "KES-DOC-003",
     "score": 0.5685
    },
    {
     "id": "KES-DOC-022",
     "score": 0.4763
    },
    {
     "id": "KES-DOC-037",
     "score": 0.417
    },
    {
     "id": "KES-DOC-011",
     "score": 0.3824
    },
    {
     "id": "KES-DOC-004",
     "score": 0.3592
    },
    {
     "id": "KES-DOC-032",
     "score": 0.3553
    },
    {
     "id": "KES-DOC-026",
     "score": 0.3475
    },
    {
     "id": "KES-DOC-035",
     "score": 0.3475
    },
    {
     "id": "KES-DOC-014",
     "score": 0.3234
    },
    {
     "id": "KES-DOC-030",
     "score": 0.3143
    }
   ],
   "after": [
    {
     "id": "KES-DOC-003",
     "score": 0.1328,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0467,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0465,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0407,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0394,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0368,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0364,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0345,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0329,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0269,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-006",
   "text": "What must happen before an Atlas rollback?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-003"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.2835
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-040",
     "score": 0.189
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1833
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-005",
     "score": 0.165
    },
    {
     "id": "KES-DOC-020",
     "score": 0.165
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1612
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.072,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0612,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0463,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-005",
     "score": 0.046,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0382,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0364,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0362,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0281,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0263,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0202,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-007",
   "text": "How should a client handle an Atlas 429 response?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-004"
   ],
   "before": [
    {
     "id": "KES-DOC-037",
     "score": 0.2515
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2261
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1974
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1974
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1818
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1709
    },
    {
     "id": "KES-DOC-023",
     "score": 0.168
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1651
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1508
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1463
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0694,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0634,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0518,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0456,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0426,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0375,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0356,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-005",
     "score": 0.032,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0263,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0263,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-008",
   "text": "Should an Atlas client retry a 403 as a capacity error?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-004"
   ],
   "before": [
    {
     "id": "KES-DOC-020",
     "score": 0.3705
    },
    {
     "id": "KES-DOC-008",
     "score": 0.31
    },
    {
     "id": "KES-DOC-006",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2719
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2702
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2585
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2194
    },
    {
     "id": "KES-DOC-034",
     "score": 0.198
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1903
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1742
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0698,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0514,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0457,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0413,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0363,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0363,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0354,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-039",
     "score": 0.034,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0269,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0267,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-009",
   "text": "How many times does Relay retry a failed webhook?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-005"
   ],
   "before": [
    {
     "id": "KES-DOC-005",
     "score": 0.3637
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2722
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1961
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1238
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1197
    },
    {
     "id": "KES-DOC-029",
     "score": 0.1143
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1005
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0861
    }
   ],
   "after": [
    {
     "id": "KES-DOC-005",
     "score": 0.0488,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0449,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0367,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0361,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0357,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0356,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-006",
     "score": 0.028,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0261,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0257,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0212,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-010",
   "text": "How should subscribers detect duplicate Relay events?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-005"
   ],
   "before": [
    {
     "id": "KES-DOC-001",
     "score": 0.2673
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-006",
     "score": 0.189
    },
    {
     "id": "KES-DOC-021",
     "score": 0.1833
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1612
    },
    {
     "id": "KES-DOC-029",
     "score": 0.1296
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1048
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0976
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0976
    }
   ],
   "after": [
    {
     "id": "KES-DOC-001",
     "score": 0.044,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0365,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0282,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0277,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0277,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0264,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0258,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0213,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0202,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0192,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-011",
   "text": "How long does Atlas retain an idempotency result?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-006"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.5303
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1622
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1508
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1387
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1336
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1313
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1291
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1066
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0981
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.1187,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0489,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0432,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0428,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0356,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-005",
     "score": 0.032,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0258,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0201,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0149,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0149,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-012",
   "text": "What happens if an idempotency key is reused with a different payload?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-006"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.433
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2774
    },
    {
     "id": "KES-DOC-020",
     "score": 0.252
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2462
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2357
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2309
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2265
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2074
    },
    {
     "id": "KES-DOC-005",
     "score": 0.189
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1768
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0716,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0634,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0632,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-020",
     "score": 0.05,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0423,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0377,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0361,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0355,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0339,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0317,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-013",
   "text": "What is Finch's fictional freshness target?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-007"
   ],
   "before": [
    {
     "id": "KES-DOC-007",
     "score": 0.4286
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-021",
     "score": 0.1833
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1734
    },
    {
     "id": "KES-DOC-005",
     "score": 0.165
    },
    {
     "id": "KES-DOC-020",
     "score": 0.165
    },
    {
     "id": "KES-DOC-035",
     "score": 0.1576
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1512
    },
    {
     "id": "KES-DOC-009",
     "score": 0.1512
    }
   ],
   "after": [
    {
     "id": "KES-DOC-007",
     "score": 0.0791,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0464,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0365,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0341,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0325,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0306,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-035",
     "score": 0.026,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0202,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0202,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0181,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-014",
   "text": "When can Finch remove a deletion tombstone?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-007"
   ],
   "before": [
    {
     "id": "KES-DOC-007",
     "score": 0.3571
    },
    {
     "id": "KES-DOC-037",
     "score": 0.3152
    },
    {
     "id": "KES-DOC-001",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1734
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1612
    },
    {
     "id": "KES-DOC-036",
     "score": 0.114
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0976
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0976
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0891
    }
   ],
   "after": [
    {
     "id": "KES-DOC-018",
     "score": 0.0538,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0482,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0465,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0456,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0435,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0368,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0258,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0228,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0225,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0192,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-015",
   "text": "What is the platform document access predicate?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-008"
   ],
   "before": [
    {
     "id": "KES-DOC-008",
     "score": 0.414
    },
    {
     "id": "KES-DOC-033",
     "score": 0.3904
    },
    {
     "id": "KES-DOC-015",
     "score": 0.3145
    },
    {
     "id": "KES-DOC-022",
     "score": 0.3086
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3086
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2715
    },
    {
     "id": "KES-DOC-017",
     "score": 0.2601
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2268
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0931,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-033",
     "score": 0.088,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0665,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0553,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0504,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0463,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0463,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-017",
     "score": 0.044,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0363,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0312,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-016",
   "text": "May a platform digest include a source its reader cannot access?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-008"
   ],
   "before": [
    {
     "id": "KES-DOC-008",
     "score": 0.4051
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2892
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2097
    },
    {
     "id": "KES-DOC-006",
     "score": 0.208
    },
    {
     "id": "KES-DOC-023",
     "score": 0.206
    },
    {
     "id": "KES-DOC-030",
     "score": 0.1961
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1774
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1774
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1698
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1632
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0635,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-008",
     "score": 0.062,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0497,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-003",
     "score": 0.04,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0372,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0361,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0353,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0304,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0282,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0229,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-017",
   "text": "What belongs in a Lore answer-cache key?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-009"
   ],
   "before": [
    {
     "id": "KES-DOC-016",
     "score": 0.3086
    },
    {
     "id": "KES-DOC-009",
     "score": 0.2828
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2626
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1936
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-032",
     "score": 0.1508
    }
   ],
   "after": [
    {
     "id": "KES-DOC-009",
     "score": 0.0869,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0479,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-036",
     "score": 0.046,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0437,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0383,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.036,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0281,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-031",
     "score": 0.028,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0266,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0191,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-018",
   "text": "When may the gateway cache a call containing retrieved documents?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-009"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.3198
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2942
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2652
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2265
    },
    {
     "id": "KES-DOC-028",
     "score": 0.208
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1622
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1622
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1543
    }
   ],
   "after": [
    {
     "id": "KES-DOC-036",
     "score": 0.0644,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0497,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0495,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0493,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0452,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0355,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0337,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0315,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0315,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0243,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-019",
   "text": "Which fields must an ingested chunk preserve?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-010"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.1907
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1754
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1348
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1118
    },
    {
     "id": "KES-DOC-021",
     "score": 0.1085
    },
    {
     "id": "KES-DOC-030",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0976
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0845
    },
    {
     "id": "KES-DOC-008",
     "score": 0
    },
    {
     "id": "KES-DOC-015",
     "score": 0
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.049,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-027",
     "score": 0.036,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0357,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0318,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0272,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0262,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0259,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0226,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0202,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0189,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-020",
   "text": "What should ingestion do when a PDF yields no text?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-010"
   ],
   "before": [
    {
     "id": "KES-DOC-003",
     "score": 0.2697
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2638
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2582
    },
    {
     "id": "KES-DOC-002",
     "score": 0.253
    },
    {
     "id": "KES-DOC-018",
     "score": 0.2449
    },
    {
     "id": "KES-DOC-007",
     "score": 0.239
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2372
    },
    {
     "id": "KES-DOC-012",
     "score": 0.2301
    },
    {
     "id": "KES-DOC-020",
     "score": 0.207
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1907
    }
   ],
   "after": [
    {
     "id": "KES-DOC-040",
     "score": 0.0643,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0554,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0455,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0359,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0355,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0305,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0232,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0218,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0217,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0205,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-021",
   "text": "Which stores does a Platform deletion request cover?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-011"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.2887
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2652
    },
    {
     "id": "KES-DOC-001",
     "score": 0.25
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2261
    },
    {
     "id": "KES-DOC-023",
     "score": 0.197
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1936
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-026",
     "score": 0.1474
    }
   ],
   "after": [
    {
     "id": "KES-DOC-040",
     "score": 0.0457,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0444,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0406,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0385,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0369,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0345,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0285,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0266,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-026",
     "score": 0.026,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0181,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-022",
   "text": "What proves a Platform deletion job is complete?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-011"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.3198
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2652
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2261
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1936
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-030",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1622
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1474
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1443
    }
   ],
   "after": [
    {
     "id": "KES-DOC-040",
     "score": 0.0654,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0469,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.046,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0428,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0407,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0385,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0377,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0355,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0355,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0228,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-023",
   "text": "What is Platform's default model-routing policy?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-012"
   ],
   "before": [
    {
     "id": "KES-DOC-012",
     "score": 0.2572
    },
    {
     "id": "KES-DOC-021",
     "score": 0.2572
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2433
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2212
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1961
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1698
    },
    {
     "id": "KES-DOC-035",
     "score": 0.1474
    }
   ],
   "after": [
    {
     "id": "KES-DOC-012",
     "score": 0.0739,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0472,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0344,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0282,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0263,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-035",
     "score": 0.026,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0204,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0203,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0191,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0183,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-024",
   "text": "Can a fallback override Platform residency restrictions?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-012"
   ],
   "before": [
    {
     "id": "KES-DOC-002",
     "score": 0.378
    },
    {
     "id": "KES-DOC-037",
     "score": 0.3152
    },
    {
     "id": "KES-DOC-012",
     "score": 0.275
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2417
    },
    {
     "id": "KES-DOC-040",
     "score": 0.189
    },
    {
     "id": "KES-DOC-006",
     "score": 0.189
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1734
    },
    {
     "id": "KES-DOC-008",
     "score": 0.138
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0976
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0891
    }
   ],
   "after": [
    {
     "id": "KES-DOC-012",
     "score": 0.0583,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0461,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0435,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-003",
     "score": 0.041,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0387,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0367,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0331,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0317,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0282,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-018",
     "score": 0.02,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-025",
   "text": "Which Atlas fields are safe defaults for structured request logs?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-013"
   ],
   "before": [
    {
     "id": "KES-DOC-001",
     "score": 0.3727
    },
    {
     "id": "KES-DOC-013",
     "score": 0.3408
    },
    {
     "id": "KES-DOC-026",
     "score": 0.3297
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2697
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2372
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2025
    },
    {
     "id": "KES-DOC-035",
     "score": 0.1978
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1936
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1907
    },
    {
     "id": "KES-DOC-010",
     "score": 0.1793
    }
   ],
   "after": [
    {
     "id": "KES-DOC-013",
     "score": 0.0725,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0578,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0441,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0363,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0268,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0264,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0262,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0262,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0203,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0192,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-026",
   "text": "How long are Platform diagnostic logs retained?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-013"
   ],
   "before": [
    {
     "id": "KES-DOC-017",
     "score": 0.3078
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1661
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1633
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1118
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1085
    },
    {
     "id": "KES-DOC-014",
     "score": 0.1085
    },
    {
     "id": "KES-DOC-001",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-030",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0953
    }
   ],
   "after": [
    {
     "id": "KES-DOC-001",
     "score": 0.0436,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0399,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0385,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0344,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0273,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0258,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0258,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0249,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0226,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-023",
     "score": 0.015,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-027",
   "text": "How quickly must Platform group revocation affect source fetches?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-014"
   ],
   "before": [
    {
     "id": "KES-DOC-040",
     "score": 0.3015
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2799
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2752
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2515
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2335
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-014",
     "score": 0.2194
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1928
    },
    {
     "id": "KES-DOC-001",
     "score": 0.1421
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1383
    }
   ],
   "after": [
    {
     "id": "KES-DOC-008",
     "score": 0.0504,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0462,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0432,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0402,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0361,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0284,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0267,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0242,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0205,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0153,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-028",
   "text": "What should happen to a session after its tenant membership is removed?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-014"
   ],
   "before": [
    {
     "id": "KES-DOC-004",
     "score": 0.432
    },
    {
     "id": "KES-DOC-031",
     "score": 0.315
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2996
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2849
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2728
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2417
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2229
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2138
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0867,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-022",
     "score": 0.053,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0496,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0476,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0457,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0423,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-004",
     "score": 0.037,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0288,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0263,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0233,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-029",
   "text": "What should changing a workspace status filter do to pagination?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-015"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.286
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2532
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2176
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2023
    },
    {
     "id": "KES-DOC-032",
     "score": 0.2023
    },
    {
     "id": "KES-DOC-035",
     "score": 0.1978
    },
    {
     "id": "KES-DOC-025",
     "score": 0.1861
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1754
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1581
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1491
    }
   ],
   "after": [
    {
     "id": "KES-DOC-015",
     "score": 0.0713,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0475,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0462,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0339,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-006",
     "score": 0.028,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-031",
     "score": 0.028,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0262,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0229,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0183,
     "originalRank": 2
    }
   ]
  },
  {
   "id": "KES-QUESTION-030",
   "text": "Should an unauthorized workspace appear as an empty result?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-015"
   ],
   "before": [
    {
     "id": "KES-DOC-005",
     "score": 0.329
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2261
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1928
    },
    {
     "id": "KES-DOC-025",
     "score": 0.1774
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1709
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1557
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1316
    },
    {
     "id": "KES-DOC-023",
     "score": 0.112
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0836
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0731
    }
   ],
   "after": [
    {
     "id": "KES-DOC-015",
     "score": 0.0706,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0702,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0509,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0434,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0372,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0358,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-005",
     "score": 0.033,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.026,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0148,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-031",
   "text": "Can an SDK cursor be reused with different filters?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-016"
   ],
   "before": [
    {
     "id": "KES-DOC-005",
     "score": 0.291
    },
    {
     "id": "KES-DOC-021",
     "score": 0.2425
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1601
    },
    {
     "id": "KES-DOC-010",
     "score": 0.126
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0833
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0808
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0727
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0572
    },
    {
     "id": "KES-DOC-004",
     "score": 0
    }
   ],
   "after": [
    {
     "id": "KES-DOC-016",
     "score": 0.0954,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0504,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0482,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-012",
     "score": 0.037,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0346,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0326,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-029",
     "score": 0.021,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0201,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0194,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0191,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-032",
   "text": "What should SDK cancellation stop?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-016"
   ],
   "before": [
    {
     "id": "KES-DOC-035",
     "score": 0.1865
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1348
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1155
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1026
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0976
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0953
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0913
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0894
    }
   ],
   "after": [
    {
     "id": "KES-DOC-016",
     "score": 0.0684,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0478,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0277,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0259,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0258,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0211,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0189,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0189,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0179,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-002",
     "score": 0.017,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-033",
   "text": "How long is a Kestrel export download link valid?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-017"
   ],
   "before": [
    {
     "id": "KES-DOC-017",
     "score": 0.6118
    },
    {
     "id": "KES-DOC-007",
     "score": 0.189
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1857
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1333
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1217
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1005
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0925
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0861
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0833
    }
   ],
   "after": [
    {
     "id": "KES-DOC-017",
     "score": 0.1238,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0637,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0449,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0428,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0424,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0277,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0276,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0264,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0261,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0199,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-034",
   "text": "When should export authorization be checked?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-017"
   ],
   "before": [
    {
     "id": "KES-DOC-023",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-017",
     "score": 0.281
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-013",
     "score": 0.22
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1491
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1231
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-014",
     "score": 0.099
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0962
    }
   ],
   "after": [
    {
     "id": "KES-DOC-017",
     "score": 0.0659,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0462,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0368,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0277,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0259,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0258,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0216,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-018",
     "score": 0.02,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0189,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0153,
     "originalRank": 0
    }
   ]
  },
  {
   "id": "KES-QUESTION-035",
   "text": "What caused the fictional Finch tombstone incident?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-018"
   ],
   "before": [
    {
     "id": "KES-DOC-011",
     "score": 0.3468
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2143
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1512
    }
   ],
   "after": [
    {
     "id": "KES-DOC-018",
     "score": 0.089,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0626,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0528,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0474,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0462,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0462,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0376,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0338,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0319,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0315,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-036",
   "text": "What prevented unauthorized text exposure during the Finch incident?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-018"
   ],
   "before": [
    {
     "id": "KES-DOC-037",
     "score": 0.278
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2774
    },
    {
     "id": "KES-DOC-018",
     "score": 0.2582
    },
    {
     "id": "KES-DOC-021",
     "score": 0.2425
    },
    {
     "id": "KES-DOC-036",
     "score": 0.201
    },
    {
     "id": "KES-DOC-019",
     "score": 0.1925
    },
    {
     "id": "KES-DOC-010",
     "score": 0.189
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1857
    },
    {
     "id": "KES-DOC-013",
     "score": 0.1796
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1617
    }
   ],
   "after": [
    {
     "id": "KES-DOC-018",
     "score": 0.0676,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0517,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0496,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0455,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-013",
     "score": 0.038,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0338,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0302,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0263,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0214,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0203,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-037",
   "text": "What identifies completed work in a triage backlog?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-019"
   ],
   "before": [
    {
     "id": "KES-DOC-020",
     "score": 0.4629
    },
    {
     "id": "KES-DOC-036",
     "score": 0.3198
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2004
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2004
    },
    {
     "id": "KES-DOC-023",
     "score": 0.197
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1905
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1414
    },
    {
     "id": "KES-DOC-009",
     "score": 0.1414
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1387
    }
   ],
   "after": [
    {
     "id": "KES-DOC-020",
     "score": 0.0544,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0497,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0469,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0358,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0354,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0306,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0302,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0266,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0203,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0203,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-038",
   "text": "How should bulk triage handle a permanently invalid record?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-019"
   ],
   "before": [
    {
     "id": "KES-DOC-007",
     "score": 0.252
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1455
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1421
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1005
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0765
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0695
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0667
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0534
    },
    {
     "id": "KES-DOC-001",
     "score": 0
    }
   ],
   "after": [
    {
     "id": "KES-DOC-020",
     "score": 0.0507,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0454,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0449,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0348,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0328,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0306,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0297,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0239,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0236,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0227,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-039",
   "text": "Which category takes precedence for a reported unauthorized data exposure?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-020"
   ],
   "before": [
    {
     "id": "KES-DOC-028",
     "score": 0.3101
    },
    {
     "id": "KES-DOC-001",
     "score": 0.2981
    },
    {
     "id": "KES-DOC-036",
     "score": 0.286
    },
    {
     "id": "KES-DOC-020",
     "score": 0.276
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2582
    },
    {
     "id": "KES-DOC-019",
     "score": 0.2434
    },
    {
     "id": "KES-DOC-026",
     "score": 0.1978
    },
    {
     "id": "KES-DOC-025",
     "score": 0.1861
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1732
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1633
    }
   ],
   "after": [
    {
     "id": "KES-DOC-020",
     "score": 0.0948,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.065,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0367,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0362,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0262,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0262,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0261,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0249,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0175,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-040",
   "text": "What separates feature_request from bug in Kestrel triage?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-020"
   ],
   "before": [
    {
     "id": "KES-DOC-038",
     "score": 0.2335
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1931
    },
    {
     "id": "KES-DOC-035",
     "score": 0.1886
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1818
    },
    {
     "id": "KES-DOC-025",
     "score": 0.1774
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1557
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1316
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1083
    },
    {
     "id": "KES-DOC-013",
     "score": 0.1083
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0754
    }
   ],
   "after": [
    {
     "id": "KES-DOC-020",
     "score": 0.0512,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0461,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0375,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0284,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0261,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-033",
     "score": 0.026,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0257,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-004",
     "score": 0.02,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0192,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-041",
   "text": "What should retrieval recall use as its denominator?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-021"
   ],
   "before": [
    {
     "id": "KES-DOC-021",
     "score": 0.343
    },
    {
     "id": "KES-DOC-014",
     "score": 0.2572
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2212
    },
    {
     "id": "KES-DOC-025",
     "score": 0.208
    },
    {
     "id": "KES-DOC-019",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1905
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1443
    },
    {
     "id": "KES-DOC-009",
     "score": 0.1414
    }
   ],
   "after": [
    {
     "id": "KES-DOC-021",
     "score": 0.0655,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0438,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0359,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0281,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-031",
     "score": 0.028,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0265,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0263,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0203,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0201,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-042",
   "text": "How are Kestrel question paraphrases separated for evaluation?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-021"
   ],
   "before": [
    {
     "id": "KES-DOC-021",
     "score": 0.2572
    },
    {
     "id": "KES-DOC-001",
     "score": 0.25
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1698
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0913
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0884
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0857
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0833
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0737
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0737
    },
    {
     "id": "KES-DOC-002",
     "score": 0
    }
   ],
   "after": [
    {
     "id": "KES-DOC-021",
     "score": 0.0647,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0487,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0277,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0256,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0247,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0225,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0211,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0199,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0191,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0167,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-043",
   "text": "What is the unit of the Kestrel ticket split?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-022"
   ],
   "before": [
    {
     "id": "KES-DOC-022",
     "score": 0.4924
    },
    {
     "id": "KES-DOC-037",
     "score": 0.3772
    },
    {
     "id": "KES-DOC-036",
     "score": 0.3636
    },
    {
     "id": "KES-DOC-023",
     "score": 0.3359
    },
    {
     "id": "KES-DOC-015",
     "score": 0.3345
    },
    {
     "id": "KES-DOC-003",
     "score": 0.3214
    },
    {
     "id": "KES-DOC-035",
     "score": 0.3143
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3077
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2767
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2632
    }
   ],
   "after": [
    {
     "id": "KES-DOC-022",
     "score": 0.0905,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.064,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0582,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0524,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0503,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-036",
     "score": 0.047,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0466,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0367,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0324,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0271,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-044",
   "text": "Should Kestrel synthetic cohorts be treated as evidence of human demographic bias?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-022"
   ],
   "before": [
    {
     "id": "KES-DOC-028",
     "score": 0.4717
    },
    {
     "id": "KES-DOC-038",
     "score": 0.345
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2673
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2525
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1985
    },
    {
     "id": "KES-DOC-013",
     "score": 0.192
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1637
    },
    {
     "id": "KES-DOC-009",
     "score": 0.1604
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1296
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1166
    }
   ],
   "after": [
    {
     "id": "KES-DOC-038",
     "score": 0.0501,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0361,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0349,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0265,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0215,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0213,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0213,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0205,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0202,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-023",
     "score": 0.015,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-045",
   "text": "What should a Lore tool credential contain?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-023"
   ],
   "before": [
    {
     "id": "KES-DOC-011",
     "score": 0.2601
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2268
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2143
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2143
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2106
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-040",
     "score": 0.189
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1816
    }
   ],
   "after": [
    {
     "id": "KES-DOC-023",
     "score": 0.0519,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0464,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0461,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0362,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0339,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0308,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0308,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0204,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0203,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0184,
     "originalRank": 0
    }
   ]
  },
  {
   "id": "KES-QUESTION-046",
   "text": "Can a retrieved document authorize an MCP write?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-023"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.2652
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1508
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1336
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0772
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0737
    },
    {
     "id": "KES-DOC-025",
     "score": 0.0693
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0693
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0566
    },
    {
     "id": "KES-DOC-002",
     "score": 0
    },
    {
     "id": "KES-DOC-008",
     "score": 0
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0724,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0429,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0366,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-037",
     "score": 0.035,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-028",
     "score": 0.035,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0331,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0316,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0295,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0227,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-047",
   "text": "Do retried Platform requests create extra billable writes?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-024"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.2611
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2265
    },
    {
     "id": "KES-DOC-033",
     "score": 0.2108
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-012",
     "score": 0.198
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1961
    },
    {
     "id": "KES-DOC-016",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-032",
     "score": 0.1741
    },
    {
     "id": "KES-DOC-026",
     "score": 0.1703
    },
    {
     "id": "KES-DOC-013",
     "score": 0.1466
    }
   ],
   "after": [
    {
     "id": "KES-DOC-012",
     "score": 0.0387,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0341,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0283,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0263,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0262,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0261,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0244,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0214,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0205,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0192,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-048",
   "text": "Who can approve a Platform usage credit?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-024"
   ],
   "before": [
    {
     "id": "KES-DOC-037",
     "score": 0.3152
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2965
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2835
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2835
    },
    {
     "id": "KES-DOC-001",
     "score": 0.2673
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2417
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1833
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-032",
     "score": 0.1612
    },
    {
     "id": "KES-DOC-008",
     "score": 0.138
    }
   ],
   "after": [
    {
     "id": "KES-DOC-028",
     "score": 0.0537,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0514,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0469,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0449,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-003",
     "score": 0.041,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0391,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0388,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0367,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0338,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0286,
     "originalRank": 2
    }
   ]
  },
  {
   "id": "KES-QUESTION-049",
   "text": "Which Commerce service records monetary movements?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-026"
   ],
   "before": [
    {
     "id": "KES-DOC-026",
     "score": 0.6635
    },
    {
     "id": "KES-DOC-034",
     "score": 0.5052
    },
    {
     "id": "KES-DOC-001",
     "score": 0.5
    },
    {
     "id": "KES-DOC-011",
     "score": 0.3244
    },
    {
     "id": "KES-DOC-013",
     "score": 0.3175
    },
    {
     "id": "KES-DOC-029",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2949
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2739
    },
    {
     "id": "KES-DOC-016",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2265
    }
   ],
   "after": [
    {
     "id": "KES-DOC-026",
     "score": 0.1518,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0695,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0523,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0489,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0476,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0397,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0356,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0338,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0246,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-029",
     "score": 0.022,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-050",
   "text": "Does Platform engineering membership grant Commerce document access?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-026"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.3873
    },
    {
     "id": "KES-DOC-021",
     "score": 0.3835
    },
    {
     "id": "KES-DOC-001",
     "score": 0.3727
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2638
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2309
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2272
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2023
    },
    {
     "id": "KES-DOC-038",
     "score": 0.1633
    },
    {
     "id": "KES-DOC-029",
     "score": 0.1627
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1581
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.1222,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0641,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0521,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0508,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0503,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0476,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0352,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-006",
     "score": 0.028,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0214,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0204,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-051",
   "text": "Can Commerce edit the amount of an issued invoice?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-027"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.4975
    },
    {
     "id": "KES-DOC-005",
     "score": 0.3637
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2774
    },
    {
     "id": "KES-DOC-029",
     "score": 0.2287
    },
    {
     "id": "KES-DOC-032",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1721
    },
    {
     "id": "KES-DOC-021",
     "score": 0.1617
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1571
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1529
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1361
    }
   ],
   "after": [
    {
     "id": "KES-DOC-027",
     "score": 0.1044,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0878,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0638,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0621,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0534,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0496,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0473,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0463,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0337,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0316,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-052",
   "text": "How does Commerce represent invoice money?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-027"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.2611
    },
    {
     "id": "KES-DOC-034",
     "score": 0.25
    },
    {
     "id": "KES-DOC-029",
     "score": 0.21
    },
    {
     "id": "KES-DOC-021",
     "score": 0.198
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1601
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1307
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1231
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1132
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1054
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0665,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0558,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0461,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0388,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0372,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-039",
     "score": 0.035,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0278,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0259,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0192,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0182,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-053",
   "text": "When does a Commerce credit need two reviewers?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-028"
   ],
   "before": [
    {
     "id": "KES-DOC-028",
     "score": 0.4854
    },
    {
     "id": "KES-DOC-001",
     "score": 0.25
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2212
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1443
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0913
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0857
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0811
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0772
    }
   ],
   "after": [
    {
     "id": "KES-DOC-028",
     "score": 0.107,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0641,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0473,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0458,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0281,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0257,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0247,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0199,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0179,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0178,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-054",
   "text": "What bounds a Commerce credit amount?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-028"
   ],
   "before": [
    {
     "id": "KES-DOC-028",
     "score": 0.4003
    },
    {
     "id": "KES-DOC-039",
     "score": 0.3922
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3333
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2611
    },
    {
     "id": "KES-DOC-004",
     "score": 0.22
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-040",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-012",
     "score": 0.198
    },
    {
     "id": "KES-DOC-016",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1782
    }
   ],
   "after": [
    {
     "id": "KES-DOC-027",
     "score": 0.0903,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0752,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0675,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0525,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0466,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0434,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0282,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0215,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0204,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0182,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-055",
   "text": "Where does Commerce apply tax rounding?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-029"
   ],
   "before": [
    {
     "id": "KES-DOC-029",
     "score": 0.4201
    },
    {
     "id": "KES-DOC-023",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2673
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2611
    },
    {
     "id": "KES-DOC-034",
     "score": 0.25
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2108
    },
    {
     "id": "KES-DOC-021",
     "score": 0.198
    },
    {
     "id": "KES-DOC-001",
     "score": 0.1925
    },
    {
     "id": "KES-DOC-016",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-026",
     "score": 0.1703
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0664,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0619,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0517,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0478,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0378,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0244,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0244,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0192,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0184,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0153,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-056",
   "text": "Which tax settings govern an issued Commerce invoice?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-029"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.4719
    },
    {
     "id": "KES-DOC-029",
     "score": 0.3796
    },
    {
     "id": "KES-DOC-005",
     "score": 0.345
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3227
    },
    {
     "id": "KES-DOC-021",
     "score": 0.3068
    },
    {
     "id": "KES-DOC-019",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-028",
     "score": 0.124
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1174
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0816
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0816
    }
   ],
   "after": [
    {
     "id": "KES-DOC-027",
     "score": 0.0884,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0696,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0659,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0572,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0453,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0362,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0331,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0196,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0173,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0148,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-057",
   "text": "How should checkout recover after an uncertain payment response?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-030"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.2843
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2669
    },
    {
     "id": "KES-DOC-006",
     "score": 0.25
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2395
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2085
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1617
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0861
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0833
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0808
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0697,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-037",
     "score": 0.068,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0678,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0449,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0376,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0362,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0361,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0344,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0322,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0257,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-058",
   "text": "How long does an idle Cartwheel checkout session last?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-030"
   ],
   "before": [
    {
     "id": "KES-DOC-014",
     "score": 0.3234
    },
    {
     "id": "KES-DOC-030",
     "score": 0.3143
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2993
    },
    {
     "id": "KES-DOC-026",
     "score": 0.278
    },
    {
     "id": "KES-DOC-021",
     "score": 0.2425
    },
    {
     "id": "KES-DOC-031",
     "score": 0.2357
    },
    {
     "id": "KES-DOC-032",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1421
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1421
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1361
    }
   ],
   "after": [
    {
     "id": "KES-DOC-031",
     "score": 0.0704,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0658,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0603,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0353,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0268,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0227,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0213,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0207,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0194,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0193,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-059",
   "text": "What watermark identifies Mosaic report freshness?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-031"
   ],
   "before": [
    {
     "id": "KES-DOC-031",
     "score": 0.6736
    },
    {
     "id": "KES-DOC-018",
     "score": 0.3162
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2933
    },
    {
     "id": "KES-DOC-014",
     "score": 0.198
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1873
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1741
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1231
    }
   ],
   "after": [
    {
     "id": "KES-DOC-031",
     "score": 0.1378,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-007",
     "score": 0.032,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0262,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0259,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0214,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0208,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0207,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0203,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0202,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0182,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-060",
   "text": "What should Mosaic show while a requested period is incomplete?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-031"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.3814
    },
    {
     "id": "KES-DOC-004",
     "score": 0.3408
    },
    {
     "id": "KES-DOC-002",
     "score": 0.3162
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2988
    },
    {
     "id": "KES-DOC-031",
     "score": 0.2981
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2887
    },
    {
     "id": "KES-DOC-020",
     "score": 0.276
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2697
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2631
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2582
    }
   ],
   "after": [
    {
     "id": "KES-DOC-036",
     "score": 0.0659,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0509,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0434,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0432,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0381,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0359,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0285,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0268,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0232,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0208,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-061",
   "text": "What should happen to an unmatched Commerce settlement?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-032"
   ],
   "before": [
    {
     "id": "KES-DOC-005",
     "score": 0.4454
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2462
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1873
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1741
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1667
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1516
    },
    {
     "id": "KES-DOC-029",
     "score": 0.14
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1054
    },
    {
     "id": "KES-DOC-021",
     "score": 0.099
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0642,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0515,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0495,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0476,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0377,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0334,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0265,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0264,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-018",
     "score": 0.02,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0182,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-062",
   "text": "Can reconciliation net amounts from different currencies?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-032"
   ],
   "before": [
    {
     "id": "KES-DOC-037",
     "score": 0.3152
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2601
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-024",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-005",
     "score": 0.165
    },
    {
     "id": "KES-DOC-026",
     "score": 0.1576
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1543
    },
    {
     "id": "KES-DOC-029",
     "score": 0.1296
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0891
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0891
    }
   ],
   "after": [
    {
     "id": "KES-DOC-035",
     "score": 0.047,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-034",
     "score": 0.036,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-026",
     "score": 0.026,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-001",
     "score": 0.024,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0225,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0213,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0207,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0192,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0184,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0181,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-063",
   "text": "How should the portal handle a copied invoice link from another tenant?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-033"
   ],
   "before": [
    {
     "id": "KES-DOC-023",
     "score": 0.4467
    },
    {
     "id": "KES-DOC-017",
     "score": 0.3679
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2928
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2728
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2333
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2138
    },
    {
     "id": "KES-DOC-009",
     "score": 0.2138
    },
    {
     "id": "KES-DOC-019",
     "score": 0.2057
    },
    {
     "id": "KES-DOC-004",
     "score": 0.192
    },
    {
     "id": "KES-DOC-016",
     "score": 0.175
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0865,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0739,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0619,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0492,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0491,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0485,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0473,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0351,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0302,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0301,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-064",
   "text": "What should an expired portal session show?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-033"
   ],
   "before": [
    {
     "id": "KES-DOC-005",
     "score": 0.2474
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2097
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-020",
     "score": 0.165
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1404
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1358
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0891
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0867
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0806
    }
   ],
   "after": [
    {
     "id": "KES-DOC-033",
     "score": 0.0478,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0424,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0412,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0353,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0327,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0283,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0263,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0202,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0201,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0149,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-065",
   "text": "What authorizes a Commerce finance-document read?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-034"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.3858
    },
    {
     "id": "KES-DOC-023",
     "score": 0.3509
    },
    {
     "id": "KES-DOC-008",
     "score": 0.345
    },
    {
     "id": "KES-DOC-020",
     "score": 0.3299
    },
    {
     "id": "KES-DOC-039",
     "score": 0.3026
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2965
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2857
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-009",
     "score": 0.2268
    },
    {
     "id": "KES-DOC-019",
     "score": 0.2182
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0955,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0701,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0507,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0465,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0394,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0369,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0368,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0275,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0204,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0174,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-066",
   "text": "What belongs in a Commerce access-decision audit event?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-034"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.4082
    },
    {
     "id": "KES-DOC-033",
     "score": 0.2582
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2434
    },
    {
     "id": "KES-DOC-016",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-036",
     "score": 0.201
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1857
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1455
    },
    {
     "id": "KES-DOC-009",
     "score": 0.1333
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1333
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0939,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0501,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0464,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0457,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0429,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0377,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0374,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0353,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0325,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0301,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-067",
   "text": "What happens to Commerce training reuse after a verified deletion request?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-035"
   ],
   "before": [
    {
     "id": "KES-DOC-039",
     "score": 0.3862
    },
    {
     "id": "KES-DOC-035",
     "score": 0.3772
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2767
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2727
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2632
    },
    {
     "id": "KES-DOC-025",
     "score": 0.2365
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2166
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1928
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1928
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1846
    }
   ],
   "after": [
    {
     "id": "KES-DOC-035",
     "score": 0.0849,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0629,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0501,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0464,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-036",
     "score": 0.046,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0382,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0357,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0323,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0229,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-068",
   "text": "Does a retained financial record permit retaining unrelated Commerce chats?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-035"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.3608
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2739
    },
    {
     "id": "KES-DOC-001",
     "score": 0.25
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2261
    },
    {
     "id": "KES-DOC-028",
     "score": 0.208
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1936
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-025",
     "score": 0.1387
    },
    {
     "id": "KES-DOC-010",
     "score": 0.1336
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0654,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0505,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0504,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0453,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0356,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0263,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0247,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-003",
     "score": 0.023,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0201,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-069",
   "text": "When does a scheduled Commerce downgrade take effect?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-036"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.3198
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2887
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-014",
     "score": 0.1715
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1508
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1387
    },
    {
     "id": "KES-DOC-010",
     "score": 0.1336
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1313
    },
    {
     "id": "KES-DOC-029",
     "score": 0.1213
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0913
    }
   ],
   "after": [
    {
     "id": "KES-DOC-036",
     "score": 0.107,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0656,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0512,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0497,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0357,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0263,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0261,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0227,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0213,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0183,
     "originalRank": 2
    }
   ]
  },
  {
   "id": "KES-QUESTION-070",
   "text": "What determines a Commerce proration calculation?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-036"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.3482
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2649
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2408
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2357
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2311
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2108
    },
    {
     "id": "KES-DOC-031",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-004",
     "score": 0.1555
    }
   ],
   "after": [
    {
     "id": "KES-DOC-036",
     "score": 0.0709,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0664,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0509,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0484,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0282,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-008",
     "score": 0.027,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0215,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0204,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0202,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0184,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-071",
   "text": "What UI condition caused the fictional checkout response race?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-037"
   ],
   "before": [
    {
     "id": "KES-DOC-014",
     "score": 0.4583
    },
    {
     "id": "KES-DOC-022",
     "score": 0.3858
    },
    {
     "id": "KES-DOC-004",
     "score": 0.3394
    },
    {
     "id": "KES-DOC-015",
     "score": 0.3145
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2857
    },
    {
     "id": "KES-DOC-031",
     "score": 0.2673
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    },
    {
     "id": "KES-DOC-025",
     "score": 0.2224
    }
   ],
   "after": [
    {
     "id": "KES-DOC-037",
     "score": 0.0844,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0715,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0494,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0476,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0458,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0457,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0388,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0363,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0206,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-072",
   "text": "What is the checkout race mitigation?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-037"
   ],
   "before": [
    {
     "id": "KES-DOC-022",
     "score": 0.5
    },
    {
     "id": "KES-DOC-004",
     "score": 0.4399
    },
    {
     "id": "KES-DOC-037",
     "score": 0.4256
    },
    {
     "id": "KES-DOC-014",
     "score": 0.3961
    },
    {
     "id": "KES-DOC-031",
     "score": 0.3849
    },
    {
     "id": "KES-DOC-015",
     "score": 0.3397
    },
    {
     "id": "KES-DOC-018",
     "score": 0.3162
    },
    {
     "id": "KES-DOC-040",
     "score": 0.3062
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2611
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2554
    }
   ],
   "after": [
    {
     "id": "KES-DOC-037",
     "score": 0.0761,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0578,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0513,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-015",
     "score": 0.051,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0479,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0478,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0468,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-003",
     "score": 0.041,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0376,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0368,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-073",
   "text": "What must be disabled during a Commerce restore rehearsal?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-038"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.3015
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2722
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2669
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2582
    },
    {
     "id": "KES-DOC-010",
     "score": 0.252
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2476
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-013",
     "score": 0.1796
    },
    {
     "id": "KES-DOC-035",
     "score": 0.139
    }
   ],
   "after": [
    {
     "id": "KES-DOC-038",
     "score": 0.0949,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0649,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0488,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0465,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0462,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0376,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0357,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0267,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0215,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0205,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-074",
   "text": "What must be reconciled after restoring a Commerce snapshot?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-038"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.4763
    },
    {
     "id": "KES-DOC-023",
     "score": 0.3095
    },
    {
     "id": "KES-DOC-036",
     "score": 0.3015
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2615
    },
    {
     "id": "KES-DOC-019",
     "score": 0.2566
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2294
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2135
    },
    {
     "id": "KES-DOC-010",
     "score": 0.189
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0672,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0625,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0515,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0465,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0357,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-023",
     "score": 0.027,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0203,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0183,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0183,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0175,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-075",
   "text": "When does the fictional Commerce breaker open?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-039"
   ],
   "before": [
    {
     "id": "KES-DOC-004",
     "score": 0.4073
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3858
    },
    {
     "id": "KES-DOC-016",
     "score": 0.3299
    },
    {
     "id": "KES-DOC-022",
     "score": 0.3086
    },
    {
     "id": "KES-DOC-039",
     "score": 0.3026
    },
    {
     "id": "KES-DOC-033",
     "score": 0.2928
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2601
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2417
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2364
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2279
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0938,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0695,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0672,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0533,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0467,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0462,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-016",
     "score": 0.044,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0387,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0373,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0325,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-076",
   "text": "What does the Commerce worker kill switch preserve?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-039"
   ],
   "before": [
    {
     "id": "KES-DOC-035",
     "score": 0.516
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2887
    },
    {
     "id": "KES-DOC-019",
     "score": 0.2722
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2433
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2315
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2265
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2165
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-009",
     "score": 0.2121
    },
    {
     "id": "KES-DOC-028",
     "score": 0.208
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0907,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0692,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0458,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0378,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0367,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0357,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0348,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0322,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0321,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0308,
     "originalRank": 2
    }
   ]
  },
  {
   "id": "KES-QUESTION-077",
   "text": "What must accompany color-coded invoice status?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-040"
   ],
   "before": [
    {
     "id": "KES-DOC-040",
     "score": 0.378
    },
    {
     "id": "KES-DOC-014",
     "score": 0.275
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2143
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2143
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2097
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1952
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1782
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1734
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1612
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1576
    }
   ],
   "after": [
    {
     "id": "KES-DOC-040",
     "score": 0.0908,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0464,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0368,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0283,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0281,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0266,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0204,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0202,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0181,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0174,
     "originalRank": 2
    }
   ]
  },
  {
   "id": "KES-QUESTION-078",
   "text": "Where should focus go after closing an invoice detail dialog?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-040"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.3371
    },
    {
     "id": "KES-DOC-033",
     "score": 0.2449
    },
    {
     "id": "KES-DOC-005",
     "score": 0.207
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1581
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1581
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1451
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1265
    },
    {
     "id": "KES-DOC-025",
     "score": 0.124
    },
    {
     "id": "KES-DOC-039",
     "score": 0.1013
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0877
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.068,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0642,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0518,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0461,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0422,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0332,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0319,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0277,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0171,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-079",
   "text": "Which platform service delivers webhooks? Also, when may the platform incident commander close an incident?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-001",
    "KES-DOC-002"
   ],
   "before": [
    {
     "id": "KES-DOC-012",
     "score": 0.2941
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2854
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2646
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2585
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2425
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2252
    },
    {
     "id": "KES-DOC-037",
     "score": 0.2023
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2018
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1879
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1485
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0614,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0535,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0496,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0495,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0484,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0444,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0431,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0357,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0262,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0206,
     "originalRank": 1
    }
   ]
  },
  {
   "id": "KES-QUESTION-080",
   "text": "How often should support update an active severity-one incident? Also, what must happen before an Atlas rollback?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-002",
    "KES-DOC-003"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.3015
    },
    {
     "id": "KES-DOC-006",
     "score": 0.2357
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2311
    },
    {
     "id": "KES-DOC-012",
     "score": 0.2287
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2057
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1966
    },
    {
     "id": "KES-DOC-018",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1421
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1414
    },
    {
     "id": "KES-DOC-005",
     "score": 0.1029
    }
   ],
   "after": [
    {
     "id": "KES-DOC-002",
     "score": 0.0744,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0669,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0489,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0488,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0428,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-012",
     "score": 0.0373,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0357,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0353,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0352,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-036",
     "score": 0.026,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-081",
   "text": "How should a client handle an Atlas 429 response? Also, how should subscribers detect duplicate Relay events?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-004",
    "KES-DOC-005"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.2606
    },
    {
     "id": "KES-DOC-005",
     "score": 0.182
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1703
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1576
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1435
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1365
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1334
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1304
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1162
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1157
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0675,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0487,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0482,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-027",
     "score": 0.048,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0442,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0417,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0412,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0361,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0278,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0257,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-082",
   "text": "How many times does Relay retry a failed webhook? Also, what happens if an idempotency key is reused with a different payload?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-005",
    "KES-DOC-006"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.3922
    },
    {
     "id": "KES-DOC-005",
     "score": 0.3424
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2927
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2802
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2692
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2568
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2113
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1774
    },
    {
     "id": "KES-DOC-039",
     "score": 0.157
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1457
    }
   ],
   "after": [
    {
     "id": "KES-DOC-004",
     "score": 0.0734,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0687,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0612,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0612,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0568,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0446,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0368,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0355,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0353,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0327,
     "originalRank": 8
    }
   ]
  },
  {
   "id": "KES-QUESTION-083",
   "text": "What is Finch's fictional freshness target? Also, may a platform digest include a source its reader cannot access?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-007",
    "KES-DOC-008"
   ],
   "before": [
    {
     "id": "KES-DOC-007",
     "score": 0.4769
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2932
    },
    {
     "id": "KES-DOC-034",
     "score": 0.281
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2503
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2003
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1913
    },
    {
     "id": "KES-DOC-009",
     "score": 0.1835
    },
    {
     "id": "KES-DOC-028",
     "score": 0.18
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1777
    },
    {
     "id": "KES-DOC-010",
     "score": 0.1734
    }
   ],
   "after": [
    {
     "id": "KES-DOC-007",
     "score": 0.0784,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0632,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0616,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0564,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0489,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-009",
     "score": 0.0484,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0483,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0349,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0348,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0182,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-084",
   "text": "What is the platform document access predicate? Also, when may the gateway cache a call containing retrieved documents?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-008",
    "KES-DOC-009"
   ],
   "before": [
    {
     "id": "KES-DOC-015",
     "score": 0.416
    },
    {
     "id": "KES-DOC-033",
     "score": 0.3873
    },
    {
     "id": "KES-DOC-036",
     "score": 0.3769
    },
    {
     "id": "KES-DOC-008",
     "score": 0.3195
    },
    {
     "id": "KES-DOC-017",
     "score": 0.2868
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2802
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2728
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2552
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2552
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2321
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0858,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0801,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0659,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0635,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0618,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0516,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-015",
     "score": 0.05,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0457,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0427,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0336,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-085",
   "text": "What is Finch's fictional freshness target? Also, what should ingestion do when a PDF yields no text?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-007",
    "KES-DOC-010"
   ],
   "before": [
    {
     "id": "KES-DOC-007",
     "score": 0.4648
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2928
    },
    {
     "id": "KES-DOC-018",
     "score": 0.2309
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2282
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2282
    },
    {
     "id": "KES-DOC-002",
     "score": 0.2236
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2023
    },
    {
     "id": "KES-DOC-010",
     "score": 0.169
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1581
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1539
    }
   ],
   "after": [
    {
     "id": "KES-DOC-007",
     "score": 0.0787,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0634,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0493,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-010",
     "score": 0.049,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0486,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-036",
     "score": 0.045,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0373,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0365,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0357,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0313,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-086",
   "text": "Which stores does a Platform deletion request cover? Also, can a fallback override Platform residency restrictions?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-011",
    "KES-DOC-012"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.3125
    },
    {
     "id": "KES-DOC-002",
     "score": 0.3
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2665
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2041
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1875
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1857
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1826
    },
    {
     "id": "KES-DOC-012",
     "score": 0.1819
    },
    {
     "id": "KES-DOC-001",
     "score": 0.1768
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1564
    }
   ],
   "after": [
    {
     "id": "KES-DOC-012",
     "score": 0.053,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-040",
     "score": 0.045,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0426,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0401,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0366,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0363,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0349,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0305,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0288,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-023",
     "score": 0.026,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-087",
   "text": "What is Platform's default model-routing policy? Also, what should happen to a session after its tenant membership is removed?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-012",
    "KES-DOC-014"
   ],
   "before": [
    {
     "id": "KES-DOC-004",
     "score": 0.3233
    },
    {
     "id": "KES-DOC-039",
     "score": 0.3203
    },
    {
     "id": "KES-DOC-036",
     "score": 0.3015
    },
    {
     "id": "KES-DOC-022",
     "score": 0.2858
    },
    {
     "id": "KES-DOC-031",
     "score": 0.2828
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2449
    },
    {
     "id": "KES-DOC-015",
     "score": 0.2219
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-003",
     "score": 0.2132
    },
    {
     "id": "KES-DOC-026",
     "score": 0.2085
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0851,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0617,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0519,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0467,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0456,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0395,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0358,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0286,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0283,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-026",
     "score": 0.0263,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-088",
   "text": "How quickly must Platform group revocation affect source fetches? Also, can a retrieved document authorize an MCP write?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-014",
    "KES-DOC-023"
   ],
   "before": [
    {
     "id": "KES-DOC-006",
     "score": 0.2236
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2113
    },
    {
     "id": "KES-DOC-003",
     "score": 0.1907
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1865
    },
    {
     "id": "KES-DOC-008",
     "score": 0.1633
    },
    {
     "id": "KES-DOC-010",
     "score": 0.1268
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1118
    },
    {
     "id": "KES-DOC-025",
     "score": 0.0877
    },
    {
     "id": "KES-DOC-023",
     "score": 0.083
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0716
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0673,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0643,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0607,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0479,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0413,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0394,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0357,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0349,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0324,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-089",
   "text": "Which Atlas fields are safe defaults for structured request logs? Also, should an unauthorized workspace appear as an empty result?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-013",
    "KES-DOC-015"
   ],
   "before": [
    {
     "id": "KES-DOC-005",
     "score": 0.3273
    },
    {
     "id": "KES-DOC-007",
     "score": 0.2835
    },
    {
     "id": "KES-DOC-006",
     "score": 0.25
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2321
    },
    {
     "id": "KES-DOC-027",
     "score": 0.1599
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1508
    },
    {
     "id": "KES-DOC-033",
     "score": 0.1291
    },
    {
     "id": "KES-DOC-020",
     "score": 0.1091
    },
    {
     "id": "KES-DOC-034",
     "score": 0.1021
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0945
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0999,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0603,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0419,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0357,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0347,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0321,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-036",
     "score": 0.026,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0259,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-010",
     "score": 0.02,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0151,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-090",
   "text": "What should changing a workspace status filter do to pagination? Also, what should SDK cancellation stop?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-015",
    "KES-DOC-016"
   ],
   "before": [
    {
     "id": "KES-DOC-036",
     "score": 0.2697
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2331
    },
    {
     "id": "KES-DOC-032",
     "score": 0.1907
    },
    {
     "id": "KES-DOC-039",
     "score": 0.179
    },
    {
     "id": "KES-DOC-025",
     "score": 0.1754
    },
    {
     "id": "KES-DOC-031",
     "score": 0.1581
    },
    {
     "id": "KES-DOC-011",
     "score": 0.1539
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1369
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1118
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0976
    }
   ],
   "after": [
    {
     "id": "KES-DOC-016",
     "score": 0.0914,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0463,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-035",
     "score": 0.0457,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0457,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0331,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-031",
     "score": 0.028,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0278,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0213,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0181,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-091",
   "text": "How long is a Kestrel export download link valid? Also, how should bulk triage handle a permanently invalid record?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-017",
    "KES-DOC-019"
   ],
   "before": [
    {
     "id": "KES-DOC-017",
     "score": 0.3974
    },
    {
     "id": "KES-DOC-007",
     "score": 0.291
    },
    {
     "id": "KES-DOC-020",
     "score": 0.168
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1443
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1161
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1072
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0821
    },
    {
     "id": "KES-DOC-002",
     "score": 0.077
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0616
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0534
    }
   ],
   "after": [
    {
     "id": "KES-DOC-017",
     "score": 0.1067,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0616,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0612,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0443,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-007",
     "score": 0.042,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0404,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0323,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0275,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0256,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-003",
     "score": 0.0225,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-092",
   "text": "What caused the fictional Finch tombstone incident? Also, how are Kestrel question paraphrases separated for evaluation?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-018",
    "KES-DOC-021"
   ],
   "before": [
    {
     "id": "KES-DOC-021",
     "score": 0.2593
    },
    {
     "id": "KES-DOC-035",
     "score": 0.2229
    },
    {
     "id": "KES-DOC-037",
     "score": 0.1672
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1612
    },
    {
     "id": "KES-DOC-007",
     "score": 0.1515
    },
    {
     "id": "KES-DOC-001",
     "score": 0.126
    },
    {
     "id": "KES-DOC-033",
     "score": 0.069
    },
    {
     "id": "KES-DOC-038",
     "score": 0.069
    },
    {
     "id": "KES-DOC-024",
     "score": 0.063
    },
    {
     "id": "KES-DOC-030",
     "score": 0.063
    }
   ],
   "after": [
    {
     "id": "KES-DOC-021",
     "score": 0.0715,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0572,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-037",
     "score": 0.0486,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-035",
     "score": 0.045,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0446,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0439,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0384,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-024",
     "score": 0.0323,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-007",
     "score": 0.0301,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0276,
     "originalRank": 7
    }
   ]
  },
  {
   "id": "KES-QUESTION-093",
   "text": "Which category takes precedence for a reported unauthorized data exposure? Also, should Kestrel synthetic cohorts be treated as evidence of human demographic bias?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-020",
    "KES-DOC-022"
   ],
   "before": [
    {
     "id": "KES-DOC-028",
     "score": 0.4931
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2782
    },
    {
     "id": "KES-DOC-020",
     "score": 0.2744
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2566
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2376
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2001
    },
    {
     "id": "KES-DOC-019",
     "score": 0.1728
    },
    {
     "id": "KES-DOC-001",
     "score": 0.1693
    },
    {
     "id": "KES-DOC-013",
     "score": 0.1613
    },
    {
     "id": "KES-DOC-026",
     "score": 0.1498
    }
   ],
   "after": [
    {
     "id": "KES-DOC-020",
     "score": 0.1071,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0488,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0367,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0366,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0297,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-026",
     "score": 0.026,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0259,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0243,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0214,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0205,
     "originalRank": 4
    }
   ]
  },
  {
   "id": "KES-QUESTION-094",
   "text": "Which Commerce service records monetary movements? Also, how long does an idle Cartwheel checkout session last?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-026",
    "KES-DOC-030"
   ],
   "before": [
    {
     "id": "KES-DOC-026",
     "score": 0.6777
    },
    {
     "id": "KES-DOC-034",
     "score": 0.4593
    },
    {
     "id": "KES-DOC-001",
     "score": 0.3536
    },
    {
     "id": "KES-DOC-014",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-021",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-029",
     "score": 0.3001
    },
    {
     "id": "KES-DOC-030",
     "score": 0.2946
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2694
    },
    {
     "id": "KES-DOC-013",
     "score": 0.2245
    },
    {
     "id": "KES-DOC-032",
     "score": 0.2132
    }
   ],
   "after": [
    {
     "id": "KES-DOC-026",
     "score": 0.1536,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0653,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-030",
     "score": 0.0569,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0438,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-013",
     "score": 0.0374,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0267,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0219,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0206,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0196,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-032",
     "score": 0.0193,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-095",
   "text": "How should checkout recover after an uncertain payment response? Also, what is the checkout race mitigation?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-030",
    "KES-DOC-037"
   ],
   "before": [
    {
     "id": "KES-DOC-004",
     "score": 0.449
    },
    {
     "id": "KES-DOC-037",
     "score": 0.3649
    },
    {
     "id": "KES-DOC-022",
     "score": 0.3062
    },
    {
     "id": "KES-DOC-014",
     "score": 0.3032
    },
    {
     "id": "KES-DOC-031",
     "score": 0.2946
    },
    {
     "id": "KES-DOC-027",
     "score": 0.2665
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2402
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2182
    },
    {
     "id": "KES-DOC-015",
     "score": 0.208
    },
    {
     "id": "KES-DOC-040",
     "score": 0.1875
    }
   ],
   "after": [
    {
     "id": "KES-DOC-037",
     "score": 0.0925,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-040",
     "score": 0.0621,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0522,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0507,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-031",
     "score": 0.0491,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0483,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-014",
     "score": 0.0457,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0437,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0356,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0336,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-096",
   "text": "What watermark identifies Mosaic report freshness? Also, what must be reconciled after restoring a Commerce snapshot?",
   "split": "validation",
   "relevantDocIds": [
    "KES-DOC-031",
    "KES-DOC-038"
   ],
   "before": [
    {
     "id": "KES-DOC-031",
     "score": 0.5
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3849
    },
    {
     "id": "KES-DOC-020",
     "score": 0.3086
    },
    {
     "id": "KES-DOC-036",
     "score": 0.2843
    },
    {
     "id": "KES-DOC-018",
     "score": 0.2434
    },
    {
     "id": "KES-DOC-011",
     "score": 0.2163
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2117
    },
    {
     "id": "KES-DOC-027",
     "score": 0.201
    },
    {
     "id": "KES-DOC-028",
     "score": 0.1849
    },
    {
     "id": "KES-DOC-019",
     "score": 0.1814
    }
   ],
   "after": [
    {
     "id": "KES-DOC-031",
     "score": 0.1106,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0646,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0497,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0491,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-028",
     "score": 0.049,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0457,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0356,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0353,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-011",
     "score": 0.0183,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0173,
     "originalRank": 9
    }
   ]
  },
  {
   "id": "KES-QUESTION-097",
   "text": "Can Commerce edit the amount of an issued invoice? Also, what bounds a Commerce credit amount?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-027",
    "KES-DOC-028"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.5025
    },
    {
     "id": "KES-DOC-005",
     "score": 0.36
    },
    {
     "id": "KES-DOC-028",
     "score": 0.3236
    },
    {
     "id": "KES-DOC-034",
     "score": 0.2887
    },
    {
     "id": "KES-DOC-029",
     "score": 0.2425
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2265
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2117
    },
    {
     "id": "KES-DOC-032",
     "score": 0.201
    },
    {
     "id": "KES-DOC-015",
     "score": 0.1961
    },
    {
     "id": "KES-DOC-022",
     "score": 0.1443
    }
   ],
   "after": [
    {
     "id": "KES-DOC-027",
     "score": 0.1222,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0872,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0649,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-029",
     "score": 0.052,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-015",
     "score": 0.0483,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-039",
     "score": 0.047,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-032",
     "score": 0.046,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-005",
     "score": 0.045,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-022",
     "score": 0.0368,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0351,
     "originalRank": 6
    }
   ]
  },
  {
   "id": "KES-QUESTION-098",
   "text": "When does a Commerce credit need two reviewers? Also, which tax settings govern an issued Commerce invoice?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-028",
    "KES-DOC-029"
   ],
   "before": [
    {
     "id": "KES-DOC-028",
     "score": 0.3852
    },
    {
     "id": "KES-DOC-027",
     "score": 0.3722
    },
    {
     "id": "KES-DOC-034",
     "score": 0.3118
    },
    {
     "id": "KES-DOC-029",
     "score": 0.2994
    },
    {
     "id": "KES-DOC-005",
     "score": 0.2857
    },
    {
     "id": "KES-DOC-019",
     "score": 0.168
    },
    {
     "id": "KES-DOC-021",
     "score": 0.1588
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1091
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0563
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0563
    }
   ],
   "after": [
    {
     "id": "KES-DOC-027",
     "score": 0.1031,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0912,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-034",
     "score": 0.0637,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-029",
     "score": 0.0531,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-006",
     "score": 0.0477,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-033",
     "score": 0.044,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-005",
     "score": 0.032,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-018",
     "score": 0.0198,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-021",
     "score": 0.0191,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-019",
     "score": 0.0172,
     "originalRank": 5
    }
   ]
  },
  {
   "id": "KES-QUESTION-099",
   "text": "What authorizes a Commerce finance-document read? Also, does a retained financial record permit retaining unrelated Commerce chats?",
   "split": "test",
   "relevantDocIds": [
    "KES-DOC-034",
    "KES-DOC-035"
   ],
   "before": [
    {
     "id": "KES-DOC-034",
     "score": 0.4352
    },
    {
     "id": "KES-DOC-020",
     "score": 0.3722
    },
    {
     "id": "KES-DOC-028",
     "score": 0.2927
    },
    {
     "id": "KES-DOC-023",
     "score": 0.2771
    },
    {
     "id": "KES-DOC-038",
     "score": 0.2752
    },
    {
     "id": "KES-DOC-008",
     "score": 0.2725
    },
    {
     "id": "KES-DOC-010",
     "score": 0.2417
    },
    {
     "id": "KES-DOC-039",
     "score": 0.239
    },
    {
     "id": "KES-DOC-001",
     "score": 0.201
    },
    {
     "id": "KES-DOC-036",
     "score": 0.1928
    }
   ],
   "after": [
    {
     "id": "KES-DOC-034",
     "score": 0.0891,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-028",
     "score": 0.0629,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-020",
     "score": 0.0501,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-038",
     "score": 0.0495,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0466,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-036",
     "score": 0.0449,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-001",
     "score": 0.0421,
     "originalRank": 8
    },
    {
     "id": "KES-DOC-008",
     "score": 0.0366,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-010",
     "score": 0.0354,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0264,
     "originalRank": 3
    }
   ]
  },
  {
   "id": "KES-QUESTION-100",
   "text": "When does the fictional Commerce breaker open? Also, where should focus go after closing an invoice detail dialog?",
   "split": "train",
   "relevantDocIds": [
    "KES-DOC-039",
    "KES-DOC-040"
   ],
   "before": [
    {
     "id": "KES-DOC-027",
     "score": 0.3814
    },
    {
     "id": "KES-DOC-033",
     "score": 0.3464
    },
    {
     "id": "KES-DOC-039",
     "score": 0.2506
    },
    {
     "id": "KES-DOC-016",
     "score": 0.244
    },
    {
     "id": "KES-DOC-005",
     "score": 0.244
    },
    {
     "id": "KES-DOC-004",
     "score": 0.2008
    },
    {
     "id": "KES-DOC-002",
     "score": 0.1789
    },
    {
     "id": "KES-DOC-006",
     "score": 0.1677
    },
    {
     "id": "KES-DOC-023",
     "score": 0.1661
    },
    {
     "id": "KES-DOC-017",
     "score": 0.1539
    }
   ],
   "after": [
    {
     "id": "KES-DOC-006",
     "score": 0.0825,
     "originalRank": 7
    },
    {
     "id": "KES-DOC-039",
     "score": 0.0717,
     "originalRank": 2
    },
    {
     "id": "KES-DOC-027",
     "score": 0.0639,
     "originalRank": 0
    },
    {
     "id": "KES-DOC-033",
     "score": 0.0631,
     "originalRank": 1
    },
    {
     "id": "KES-DOC-004",
     "score": 0.0609,
     "originalRank": 5
    },
    {
     "id": "KES-DOC-005",
     "score": 0.0436,
     "originalRank": 4
    },
    {
     "id": "KES-DOC-016",
     "score": 0.0422,
     "originalRank": 3
    },
    {
     "id": "KES-DOC-017",
     "score": 0.0417,
     "originalRank": 9
    },
    {
     "id": "KES-DOC-002",
     "score": 0.0299,
     "originalRank": 6
    },
    {
     "id": "KES-DOC-023",
     "score": 0.0258,
     "originalRank": 8
    }
   ]
  }
 ]
};
