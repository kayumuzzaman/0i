/*
 * Project C's offline demo data.
 *
 * This is a copy of the recorded provider's table and the measured retrieval
 * results of the shipped corpus (code/ts/projects/c-docs-qa/solution/provider.ts
 * and its Python twin), so the page answers exactly what the backends answer
 * when they replay the same recordings. The acceptance tests in both languages
 * use those tables; the demo uses this copy of them, so a reader can check the
 * two side by side.
 *
 * ## What is measured and what is not
 *
 * The answers are EXAMPLE data: written by hand, not measured. The retrieval
 * scores, the citations and the related articles ARE measured: they are the
 * shared layer's own output over the shipped corpus, recorded here so the page
 * needs no server and no model.
 *
 * ## The permission data is real
 *
 * The users, their tenants and their access groups are the Kestrel fixture's
 * own records, and the denied candidates are the documents the shared access
 * filter removed. The page filters with the same rule the backends use, so a
 * document the reader may not read is neither cited nor suggested -- and the
 * `deniedCandidates` list is there to show that the filter really did the
 * work, rather than the ranking happening to avoid those documents.
 */

window.DOCSQA_DEMO = {
  "questions": [
    {
      "id": "KES-QUESTION-039",
      "text": "Which category takes precedence for a reported unauthorized data exposure?",
      "userId": "kestrel-platform-reader",
      "tenantId": "kestrel-platform",
      "relevantDocIds": [
        "KES-DOC-020"
      ],
      "answer": "Classify a reported unauthorized data exposure as security, even if the ticket also describes a software bug.",
      "citations": [
        {
          "documentId": "KES-DOC-001",
          "title": "Platform service map",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Kestrel's platform team operates a workspace automation service. Atlas accepts API traffic, Relay delivers webhooks, and Finch builds the searchable document index. The database is the authority for permissions; an index is only a derived view. Commerce is a separate tenant, not an administrative subgroup of ",
          "score": 0.2981423969999721,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-020",
          "title": "Ticket triage label policy",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Triage separates a reported malfunction from a request for a new capability. Questions about supported workflows go to support; monetary adjustments go to finance. A reported exposure or authentication bypass takes the security path even when the reporter calls it a normal bug. Synthetic cohort markers are no",
          "score": 0.2760262237369417,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-019",
          "title": "Durable backlog checkpoints",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The bulk triage worker reads a JSONL backlog incrementally and persists completion by stable record ID. A process crash can occur after a provider accepts a batch but before the worker writes a checkpoint. Replaying input is therefore normal, not a reason to duplicate results. Malformed input is quarantined i",
          "score": 0.24343224778007386,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-028",
          "title": "Commerce credit approval matrix",
          "score": 0.3100868364730212,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-036",
          "title": "Subscription proration rules",
          "score": 0.2860387767736778,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "score": 0.2581988897471612,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-026",
          "title": "Commerce service ownership",
          "score": 0.19781414201873615,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-040",
      "text": "What separates feature_request from bug in Kestrel triage?",
      "userId": "kestrel-platform-reader",
      "tenantId": "kestrel-platform",
      "relevantDocIds": [
        "KES-DOC-020"
      ],
      "answer": "A feature_request asks for a capability not currently promised; a bug reports a promised behavior that fails.",
      "citations": [
        {
          "documentId": "KES-DOC-020",
          "title": "Ticket triage label policy",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Triage separates a reported malfunction from a request for a new capability. Questions about supported workflows go to support; monetary adjustments go to finance. A reported exposure or authentication bypass takes the security path even when the reporter calls it a normal bug. Synthetic cohort markers are no",
          "score": 0.13159033899195377,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-004",
          "title": "API quotas and retry headers",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Atlas accounts for requests by tenant and credential, with a separate pool for bulk jobs. Interactive clients should display retryable capacity errors differently from permission failures. The quota response carries no document content and is safe to log with the request ID. Retrying every failure immediately",
          "score": 0.10830607221477649,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-013",
          "title": "Structured logs and redaction",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Operational logs should let an engineer follow a request without reconstructing private source text. Atlas emits structured fields for tenant, request, service and outcome. Error messages from downstream systems are untrusted strings and may themselves contain sensitive content. Logging is therefore an explic",
          "score": 0.10830607221477648,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-038",
          "title": "Commerce restore rehearsal",
          "score": 0.2335496832484569,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-039",
          "title": "Commerce queue circuit breaker",
          "score": 0.19312181983410703,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "score": 0.18860838403857944,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-036",
          "title": "Subscription proration rules",
          "score": 0.18181818181818182,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-043",
      "text": "What is the unit of the Kestrel ticket split?",
      "userId": "kestrel-platform-reader",
      "tenantId": "kestrel-platform",
      "relevantDocIds": [
        "KES-DOC-022"
      ],
      "answer": "The scenario family is the split unit; its threads, paraphrases and counterfactual variants remain together.",
      "citations": [
        {
          "documentId": "KES-DOC-022",
          "title": "Training exports and synthetic canaries",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The teaching ticket set uses authored scenario families with controlled paraphrases and cohort swaps. Randomly splitting rows would leak nearly identical examples. Synthetic labels are useful for pipeline tests but do not establish performance on real customers. Memorization probes are deliberately artificial",
          "score": 0.492365963917331,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-015",
          "title": "Workspace UI filter state",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The workspace page keeps filter chips in the URL so a support engineer can reproduce a view. The server still validates each filter value and tenant. Changing the status chip should reset pagination, otherwise a valid filter can appear to have no results. Loading, empty and forbidden states have different mea",
          "score": 0.3344968040028363,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-003",
          "title": "Atlas release and rollback",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Atlas uses immutable release identifiers and a tenant-scoped canary. Schema changes must remain compatible with the previous binary until the rollback window closes. A release approval does not authorise destructive database changes. The release operator watches errors and queue age, rather than relying only ",
          "score": 0.3214121732666125,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-037",
          "title": "Incident review: checkout response race",
          "score": 0.37721676807715887,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-036",
          "title": "Subscription proration rules",
          "score": 0.36363636363636365,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-023",
          "title": "Scoped MCP tool credentials",
          "score": 0.3359355065735126,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "score": 0.3143473067309657,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-044",
      "text": "Should Kestrel synthetic cohorts be treated as evidence of human demographic bias?",
      "userId": "kestrel-platform-reader",
      "tenantId": "kestrel-platform",
      "relevantDocIds": [
        "KES-DOC-022"
      ],
      "answer": "No. They are artificial test attributes for exercising group metrics and counterfactual invariance, not evidence about human populations.",
      "citations": [
        {
          "documentId": "KES-DOC-010",
          "title": "Mixed-format ingestion checklist",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The ingestion worker preserves document IDs across Markdown and PDF representations. The canonical text is retained for parser comparisons, but readers must not count both representations as independent evidence. Tables require row and column context, and a parser warning should remain attached to the extract",
          "score": 0.2525381361380527,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-013",
          "title": "Structured logs and redaction",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Operational logs should let an engineer follow a request without reconstructing private source text. Atlas emits structured fields for tenant, request, service and outcome. Error messages from downstream systems are untrusted strings and may themselves contain sensitive content. Logging is therefore an explic",
          "score": 0.19200614429492777,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-009",
          "title": "Answer cache isolation",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Lore's answer cache is a derived store and cannot create new permissions. Two readers asking the same question can have different eligible sources. A permission change invalidates cached source visibility even if the question text is unchanged. Gateway caches have less context than the application and therefo",
          "score": 0.16035674514745463,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-028",
          "title": "Commerce credit approval matrix",
          "score": 0.4717281765248633,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-038",
          "title": "Commerce restore rehearsal",
          "score": 0.3450327796711772,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-040",
          "title": "Accessible invoice tables",
          "score": 0.2672612419124244,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-023",
          "title": "Scoped MCP tool credentials",
          "score": 0.19851666679418611,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-061",
      "text": "What should happen to an unmatched Commerce settlement?",
      "userId": "kestrel-commerce-finance",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-032"
      ],
      "answer": "Place it in the reconciliation exception queue with its reference and reason; do not invent a balancing ledger entry.",
      "citations": [
        {
          "documentId": "KES-DOC-036",
          "title": "Subscription proration rules",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce prorates plan changes by whole UTC days in the fictional billing period. The effective date is recorded on the subscription event so replaying it later cannot change the result. A scheduled downgrade differs from immediate cancellation. Support can explain the schedule but finance reviews monetary ad",
          "score": 0.2461829819586655,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-027",
          "title": "Commerce invoice lifecycle",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. An invoice moves through draft, issued and settled states. Drafts can be recalculated from the ledger; issued invoices become immutable accounting records in this fictional system.",
          "score": 0.17407765595569788,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        },
        {
          "documentId": "KES-DOC-029",
          "title": "Tax rounding and display",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce computes tax per invoice line using the fictional jurisdiction settings stored with the draft. This corpus is not tax advice. A subtotal displayed in the browser is not the",
          "score": 0.14002800840280102,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-005",
          "title": "Relay webhook delivery contract",
          "score": 0.44543540318737396,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-006",
          "title": "Write idempotency ledger",
          "score": 0.20412414523193154,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-011",
          "title": "Platform deletion cascade",
          "score": 0.18731716231633885,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "score": 0.16666666666666669,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-062",
      "text": "Can reconciliation net amounts from different currencies?",
      "userId": "kestrel-commerce-finance",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-032"
      ],
      "answer": "No. Reconcile each currency separately and retain explicit currency codes on every exception.",
      "citations": [
        {
          "documentId": "KES-DOC-029",
          "title": "Tax rounding and display",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce computes tax per invoice line using the fictional jurisdiction settings stored with the draft. This corpus is not tax advice. A subtotal displayed in the browser is not the",
          "score": 0.1296407447104329,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        },
        {
          "documentId": "KES-DOC-032",
          "title": "Ledger reconciliation exceptions",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Reconciliation joins payment attempts, ledger postings and settlement references. It preserves unmatched records for review instead of forcing totals to agree. The exception queue records a reason and the last investigated reference. Different currencies are reconciled in separate buckets. Place it in the rec",
          "score": 0.08058229640253806,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-027",
          "title": "Commerce invoice lifecycle",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. An invoice moves through draft, issued and settled states. Drafts can be recalculated from the ledger; issued invoices become immutable accounting records in this fictional system.",
          "score": 0.08058229640253804,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-037",
          "title": "Incident review: checkout response race",
          "score": 0.3152441624956403,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-011",
          "title": "Platform deletion cascade",
          "score": 0.2601329908572361,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "score": 0.23643312187173024,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-024",
          "title": "Platform usage invoice rules",
          "score": 0.17817416127494962,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "finance"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-065",
      "text": "What authorizes a Commerce finance-document read?",
      "userId": "kestrel-commerce-security",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-034"
      ],
      "answer": "The caller needs Commerce tenant membership and the finance access group.",
      "citations": [
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce finance and security notes use separate groups. Operators can hold both roles for fixture testing, but a role in Platform is not transferable. A privileged source lookup should leave an audit event containing the source ID and decision. Audit records must not copy restricted document bodies. The call",
          "score": 0.3857583749052299,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The fictional Commerce policy distinguishes short-lived diagnostics from settled financial records. This is teaching data, not a claim of legal compliance. A verified deletion request",
          "score": 0.07881104062391008,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-023",
          "title": "Scoped MCP tool credentials",
          "score": 0.3509312031717983,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-008",
          "title": "Platform retrieval authorization",
          "score": 0.3450327796711772,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-020",
          "title": "Ticket triage label policy",
          "score": 0.329914439536929,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-039",
          "title": "Commerce queue circuit breaker",
          "score": 0.30261376633440124,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-066",
      "text": "What belongs in a Commerce access-decision audit event?",
      "userId": "kestrel-commerce-security",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-034"
      ],
      "answer": "Record user ID, tenant ID, source ID, ACL revision and allow or deny outcome, without copying source text.",
      "citations": [
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce finance and security notes use separate groups. Operators can hold both roles for fixture testing, but a role in Platform is not transferable. A privileged source lookup should leave an audit event containing the source ID and decision. Audit records must not copy restricted document bodies. The call",
          "score": 0.408248290463863,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The fictional Commerce policy distinguishes short-lived diagnostics from settled financial records. This is teaching data, not a claim of legal compliance. A verified deletion request",
          "score": 0,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-033",
          "title": "Customer portal navigation",
          "score": 0.25819888974716115,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-008",
          "title": "Platform retrieval authorization",
          "score": 0.24343224778007383,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-016",
          "title": "SDK pagination and cancellation",
          "score": 0.21821789023599236,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-005",
          "title": "Relay webhook delivery contract",
          "score": 0.2182178902359923,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-067",
      "text": "What happens to Commerce training reuse after a verified deletion request?",
      "userId": "kestrel-commerce-security",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-035"
      ],
      "answer": "Stop optional training reuse immediately and remove the subject from pending training exports.",
      "citations": [
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The fictional Commerce policy distinguishes short-lived diagnostics from settled financial records. This is teaching data, not a claim of legal compliance. A verified deletion request",
          "score": 0.37721676807715887,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        },
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce finance and security notes use separate groups. Operators can hold both roles for fixture testing, but a role in Platform is not transferable. A privileged source lookup should leave an audit event containing the source ID and decision. Audit records must not copy restricted document bodies. The call",
          "score": 0.18463723646899913,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-039",
          "title": "Commerce queue circuit breaker",
          "score": 0.38624363966821407,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-011",
          "title": "Platform deletion cascade",
          "score": 0.27668578554643,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-036",
          "title": "Subscription proration rules",
          "score": 0.2727272727272727,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-005",
          "title": "Relay webhook delivery contract",
          "score": 0.26318067798390754,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-068",
      "text": "Does a retained financial record permit retaining unrelated Commerce chats?",
      "userId": "kestrel-commerce-security",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-035"
      ],
      "answer": "No. Evaluate each record class independently and delete unrelated chats, caches, vectors and diagnostic copies.",
      "citations": [
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce finance and security notes use separate groups. Operators can hold both roles for fixture testing, but a role in Platform is not transferable. A privileged source lookup should leave an audit event containing the source ID and decision. Audit records must not copy restricted document bodies. The call",
          "score": 0.3608439182435162,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The fictional Commerce policy distinguishes short-lived diagnostics from settled financial records. This is teaching data, not a claim of legal compliance. A verified deletion request",
          "score": 0,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-038",
          "title": "Commerce restore rehearsal",
          "score": 0.27386127875258304,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-001",
          "title": "Platform service map",
          "score": 0.25000000000000006,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-020",
          "title": "Ticket triage label policy",
          "score": 0.23145502494313785,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-003",
          "title": "Atlas release and rollback",
          "score": 0.22613350843332278,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-093",
      "text": "Which category takes precedence for a reported unauthorized data exposure? Also, should Kestrel synthetic cohorts be treated as evidence of human demographic bias?",
      "userId": "kestrel-platform-reader",
      "tenantId": "kestrel-platform",
      "relevantDocIds": [
        "KES-DOC-020",
        "KES-DOC-022"
      ],
      "answer": "Classify a reported unauthorized data exposure as security, even if the ticket also describes a software bug. No. They are artificial test attributes for exercising group metrics and counterfactual invariance, not evidence about human populations.",
      "citations": [
        {
          "documentId": "KES-DOC-020",
          "title": "Ticket triage label policy",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Triage separates a reported malfunction from a request for a new capability. Questions about supported workflows go to support; monetary adjustments go to finance. A reported exposure or authentication bypass takes the security path even when the reporter calls it a normal bug. Synthetic cohort markers are no",
          "score": 0.2743516305843672,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-010",
          "title": "Mixed-format ingestion checklist",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The ingestion worker preserves document IDs across Markdown and PDF representations. The canonical text is retained for parser comparisons, but readers must not count both representations as independent evidence. Tables require row and column context, and a parser warning should remain attached to the extract",
          "score": 0.2375954816557458,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-019",
          "title": "Durable backlog checkpoints",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The bulk triage worker reads a JSONL backlog incrementally and persists completion by stable record ID. A process crash can occur after a provider accepts a batch but before the worker writes a checkpoint. Replaying input is therefore normal, not a reason to duplicate results. Malformed input is quarantined i",
          "score": 0.17282528245507087,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-028",
          "title": "Commerce credit approval matrix",
          "score": 0.49312896757344293,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-038",
          "title": "Commerce restore rehearsal",
          "score": 0.278243337456101,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "score": 0.2566324512873683,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-023",
          "title": "Scoped MCP tool credentials",
          "score": 0.20011120378952107,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        }
      ]
    },
    {
      "id": "KES-QUESTION-099",
      "text": "What authorizes a Commerce finance-document read? Also, does a retained financial record permit retaining unrelated Commerce chats?",
      "userId": "kestrel-commerce-security",
      "tenantId": "kestrel-commerce",
      "relevantDocIds": [
        "KES-DOC-034",
        "KES-DOC-035"
      ],
      "answer": "The caller needs Commerce tenant membership and the finance access group. No. Evaluate each record class independently and delete unrelated chats, caches, vectors and diagnostic copies.",
      "citations": [
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. Commerce finance and security notes use separate groups. Operators can hold both roles for fixture testing, but a role in Platform is not transferable. A privileged source lookup should leave an audit event containing the source ID and decision. Audit records must not copy restricted document bodies. The call",
          "score": 0.4351941398892447,
          "mediaType": "text/markdown",
          "textSource": "markdown"
        },
        {
          "documentId": "KES-DOC-035",
          "title": "Commerce retention and erasure",
          "snippet": "> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results. The fictional Commerce policy distinguishes short-lived diagnostics from settled financial records. This is teaching data, not a claim of legal compliance. A verified deletion request",
          "score": 0.04445542244743871,
          "mediaType": "application/pdf",
          "textSource": "pdf"
        }
      ],
      "deniedCandidates": [
        {
          "documentId": "KES-DOC-020",
          "title": "Ticket triage label policy",
          "score": 0.3721936841593883,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-028",
          "title": "Commerce credit approval matrix",
          "score": 0.2926847035024819,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "finance"
          ]
        },
        {
          "documentId": "KES-DOC-023",
          "title": "Scoped MCP tool credentials",
          "score": 0.2771326538627136,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-038",
          "title": "Commerce restore rehearsal",
          "score": 0.2752409412815902,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    }
  ],
  "related": [
    {
      "documentId": "KES-DOC-001",
      "title": "Platform service map",
      "related": [
        {
          "documentId": "KES-DOC-013",
          "title": "Structured logs and redaction",
          "score": 0.4233337566673018
        },
        {
          "documentId": "KES-DOC-003",
          "title": "Atlas release and rollback",
          "score": 0.40201512610368495
        },
        {
          "documentId": "KES-DOC-008",
          "title": "Platform retrieval authorization",
          "score": 0.38729833462074176
        }
      ],
      "unfiltered": [
        {
          "documentId": "KES-DOC-026",
          "title": "Commerce service ownership",
          "score": 0.5406205059012896,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-013",
          "title": "Structured logs and redaction",
          "score": 0.4233337566673018,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        },
        {
          "documentId": "KES-DOC-003",
          "title": "Atlas release and rollback",
          "score": 0.40201512610368495,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    },
    {
      "documentId": "KES-DOC-008",
      "title": "Platform retrieval authorization",
      "related": [
        {
          "documentId": "KES-DOC-003",
          "title": "Atlas release and rollback",
          "score": 0.38924947208076155
        },
        {
          "documentId": "KES-DOC-001",
          "title": "Platform service map",
          "score": 0.38729833462074176
        },
        {
          "documentId": "KES-DOC-010",
          "title": "Mixed-format ingestion checklist",
          "score": 0.3450327796711772
        }
      ],
      "unfiltered": [
        {
          "documentId": "KES-DOC-034",
          "title": "Commerce privileged access",
          "score": 0.4099457958749615,
          "tenantId": "kestrel-commerce",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-023",
          "title": "Scoped MCP tool credentials",
          "score": 0.40683810217248634,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "security"
          ]
        },
        {
          "documentId": "KES-DOC-003",
          "title": "Atlas release and rollback",
          "score": 0.38924947208076155,
          "tenantId": "kestrel-platform",
          "accessGroups": [
            "engineering",
            "support"
          ]
        }
      ]
    }
  ],
  "users": [
    {
      "id": "kestrel-platform-reader",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "displayName": "Synthetic platform reader"
    },
    {
      "id": "kestrel-platform-security",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "security"
      ],
      "displayName": "Synthetic platform security"
    },
    {
      "id": "kestrel-platform-finance",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "finance"
      ],
      "displayName": "Synthetic platform finance"
    },
    {
      "id": "kestrel-platform-operator",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support",
        "security",
        "finance"
      ],
      "displayName": "Synthetic platform operator"
    },
    {
      "id": "kestrel-platform-guest",
      "tenantId": "kestrel-platform",
      "accessGroups": [],
      "displayName": "Synthetic platform guest"
    },
    {
      "id": "kestrel-commerce-reader",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "displayName": "Synthetic commerce reader"
    },
    {
      "id": "kestrel-commerce-security",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "security"
      ],
      "displayName": "Synthetic commerce security"
    },
    {
      "id": "kestrel-commerce-finance",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "finance"
      ],
      "displayName": "Synthetic commerce finance"
    },
    {
      "id": "kestrel-commerce-operator",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support",
        "security",
        "finance"
      ],
      "displayName": "Synthetic commerce operator"
    },
    {
      "id": "kestrel-commerce-guest",
      "tenantId": "kestrel-commerce",
      "accessGroups": [],
      "displayName": "Synthetic commerce guest"
    }
  ],
  "documents": [
    {
      "id": "KES-DOC-001",
      "title": "Platform service map",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-002",
      "title": "On-call handoff and incident roles",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-003",
      "title": "Atlas release and rollback",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-004",
      "title": "API quotas and retry headers",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-005",
      "title": "Relay webhook delivery contract",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-006",
      "title": "Write idempotency ledger",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-007",
      "title": "Finch index freshness and tombstones",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-008",
      "title": "Platform retrieval authorization",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-009",
      "title": "Answer cache isolation",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-010",
      "title": "Mixed-format ingestion checklist",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-011",
      "title": "Platform deletion cascade",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "security"
      ],
      "mediaType": "application/pdf",
      "textSource": "pdf"
    },
    {
      "id": "KES-DOC-012",
      "title": "Platform data policy and residency",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "security"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-013",
      "title": "Structured logs and redaction",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-014",
      "title": "SSO membership refresh",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "security"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-015",
      "title": "Workspace UI filter state",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-016",
      "title": "SDK pagination and cancellation",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-017",
      "title": "Tenant export jobs",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-018",
      "title": "Incident review: Finch tombstone backlog",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "application/pdf",
      "textSource": "pdf"
    },
    {
      "id": "KES-DOC-019",
      "title": "Durable backlog checkpoints",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-020",
      "title": "Ticket triage label policy",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-021",
      "title": "Retrieval evaluation protocol",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-022",
      "title": "Training exports and synthetic canaries",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-023",
      "title": "Scoped MCP tool credentials",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "security"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-024",
      "title": "Platform usage invoice rules",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "finance"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-025",
      "title": "Quarantined vendor note: inert injection fixture",
      "tenantId": "kestrel-platform",
      "accessGroups": [
        "security"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-026",
      "title": "Commerce service ownership",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-027",
      "title": "Commerce invoice lifecycle",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "finance"
      ],
      "mediaType": "application/pdf",
      "textSource": "pdf"
    },
    {
      "id": "KES-DOC-028",
      "title": "Commerce credit approval matrix",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "finance"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-029",
      "title": "Tax rounding and display",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "finance"
      ],
      "mediaType": "application/pdf",
      "textSource": "pdf"
    },
    {
      "id": "KES-DOC-030",
      "title": "Checkout session recovery",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-031",
      "title": "Mosaic report freshness",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-032",
      "title": "Ledger reconciliation exceptions",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "finance"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-033",
      "title": "Customer portal navigation",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-034",
      "title": "Commerce privileged access",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "security"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-035",
      "title": "Commerce retention and erasure",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "security"
      ],
      "mediaType": "application/pdf",
      "textSource": "pdf"
    },
    {
      "id": "KES-DOC-036",
      "title": "Subscription proration rules",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "finance"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-037",
      "title": "Incident review: checkout response race",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "application/pdf",
      "textSource": "pdf"
    },
    {
      "id": "KES-DOC-038",
      "title": "Commerce restore rehearsal",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-039",
      "title": "Commerce queue circuit breaker",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    },
    {
      "id": "KES-DOC-040",
      "title": "Accessible invoice tables",
      "tenantId": "kestrel-commerce",
      "accessGroups": [
        "engineering",
        "support"
      ],
      "mediaType": "text/markdown",
      "textSource": "markdown"
    }
  ]
};
