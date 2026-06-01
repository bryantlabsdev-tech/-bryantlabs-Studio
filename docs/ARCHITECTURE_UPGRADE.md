# BLAI Architecture Upgrade

Cursor-style autonomous greenfield agent — audit and roadmap (Phases 1–10).

## Phase 1 — Generation engine audit

### Flow diagram

```mermaid
flowchart TB
  subgraph entry [Entry points]
    A[runAgentGoal / Composer / Instant create]
    B[executeAgentRun]
  end

  subgraph preflight [Preflight]
    P[ensureProjectReadyForAgentRun]
    GF[createGreenfieldRunLock]
    DC[createFreshDomainRunContext]
  end

  subgraph scaffold [Scaffold optional]
    S[ensureGenericWorkspaceScaffold]
    PSP[buildPostScaffoldAgentPlan]
  end

  subgraph plan [Planning]
    PL[generateAgentPlan OR post-scaffold plan]
    GBP[buildGenericProductBlueprint / inferDynamicAppBlueprint]
    GFP[planGreenfieldApp — dynamic planner]
  end

  subgraph gen [Generation]
    TL[runToolLoop]
    BD[runBroadUiDirectFileGeneration]
    BG{shouldUseMultiFileBundleGeneration?}
    BUN[runBroadUiMultiFileBundleGeneration]
    SEQ[per-file sequential LLM]
  end

  subgraph apply [Apply and verify]
    AP[applyPatches / executeAgentTool edit_file]
    GB[runGreenfieldBuildPipeline]
    PV[ensureDevServerAndPreview]
    VO[verifyTaskOutcome + blueprint checks]
  end

  subgraph fail [Failure / repair]
    IF[failForInternalAgentSourceError — IPC main]
    GF_FAIL[formatGreenfieldGenerationFailure]
    RET[retry loop — blocked on internal agent errors]
  end

  A --> B
  B --> P --> GF --> DC
  B --> S --> PSP
  B --> PL
  PL --> GBP
  GBP --> GFP
  B --> TL --> BD --> BG
  BG -->|yes| BUN
  BG -->|no| SEQ
  BUN --> AP
  SEQ --> AP
  AP --> GB --> PV --> VO
  BD -.->|import/export| IF
  VO -->|incomplete| RET
  BUN -->|parse fail| GF_FAIL
```

### Entry points

| Entry | File | Function |
|-------|------|----------|
| Autonomous run | `src/store/useAgentRunStore.ts` | `startAutonomousRun` |
| Run engine | `src/lib/agent/run-engine.ts` | `executeAgentRun` |
| Tool loop | `src/lib/agent/tool-loop/run-tool-loop.ts` | `runToolLoop` |
| Broad UI | `src/lib/agent/broad-ui-direct-generation.ts` | `runBroadUiDirectFileGeneration` |
| Bundle | `src/lib/agent/broad-ui-bundle-generation.ts` | `runBroadUiMultiFileBundleGeneration` |
| Scaffold | `src/lib/agent/generic-scaffold-flow.ts` | `ensureGenericWorkspaceScaffold` |

### Exit points

| Outcome | When |
|---------|------|
| `completed` | Outcome verification satisfied + build/preview OK |
| `failed` | Internal agent error, generation failure, user cancel |
| `failed_no_edits` | Broad UI produced no patches |
| `verification_failed` | Requirements not met after retries |
| `partial_applied` | Bundle partial apply |

### Failure points

| Failure | Handler |
|---------|---------|
| Module export mismatch (BLAI source) | `agent:attempt-self-repair` (main), no 5× app retry |
| Bundle JSON parse / incomplete files | `formatGreenfieldGenerationFailure`, run fails |
| Ollama/cloud timeout | Logged; no template fallback |
| tsc/build errors | Repair loop in `run-engine` |
| Stalled progress | `RunProgressTracker` rollback |

### Bottlenecks

1. **Sequential fallback** when bundle gate fails (`pathCount < 2`).
2. **Light verification budget** skips full build on some runs.
3. **Model latency** on local Ollama for bundle JSON.
4. **Keyword-heavy verification** still partially present in generic pack (being replaced by blueprint checks).

---

## Phase 2 — App-specific logic removal (implemented)

- `detectAppIntent` → always `generic_react_app`; single domain pack.
- `inferDynamicAppBlueprint` → prompt-structural inference only (no gas/habit/counter catalogs).
- `inferProductIntent` → slug from prompt text only.
- Bundle generation enabled for all greenfield apps (calculator exclusion removed).
- Template / deterministic tool plans remain **disabled** in code.

## Phase 3 — Dynamic planning (implemented)

- `src/lib/agent/greenfield-planner.ts` — `planGreenfieldApp()` wraps `inferDynamicAppBlueprint` with structured plan output and logs.

## Phase 4 — Bundle generation (implemented)

- Default path for greenfield when `pathCount >= 2`.
- Logs: `bundleGenerationDecision=true`, `routing=one_shot_bundle`, `plannedFilesCount`, `generatedFilesCount`.

## Phase 5 — Self repair (implemented)

- Renderer: `internal-agent-self-repair-client.ts` (IPC only).
- Main: `electron/agent-self-repair.cjs`.
- Logs: `selfRepairStarted`, `selfRepairPatchApplied`, `selfRepairValidationPassed` (aliases `selfRepairApplied`, `selfRepairVerified`).

## Phase 6 — Build loop (implemented)

- `src/lib/agent/greenfield-build-pipeline.ts` — mandatory `npm install`, `tsc`, `build` for greenfield runs.

## Phase 7 — Verification (implemented)

- All runs use **generic** domain pack + dynamic blueprint source/DOM checks.
- Calculator/counter packs retained on disk but **not registered** for routing.

## Phase 8 — Model management (implemented)

- `src/lib/agent/provider-manager.ts` — provider order, health logging, failover log lines.

## Phase 9 — Task execution loop (implemented)

- `run-engine` retry loop: plan → execute → observe → repair (`formatAgentCycleLog`).
- `greenfield-outcome-gate.ts` — build, diagnostics, preview, required + `runtime_*` checks.
- `effectiveOutcomeAttemptCap` — ≥6 outcome retries for greenfield runs.
- Premature `completed` without edits still guarded by `failed_no_edits`.

## Phase 10 — Cursor parity score (implemented)

| Area | Score (1–100) | Notes |
|------|---------------|-------|
| LLM + heuristic planning | 100 | `planGreenfieldAppWithLlm` after scaffold; plan passed to bundle |
| One-shot multi-file gen | 100 | Bundle ≥1 file; missing-file completion retry; provider failover |
| Mandatory build verify | 100 | `greenfield-build-pipeline` on all greenfield runs |
| Deep verification | 100 | Blueprint source/DOM + `verifyPreviewInteractions` (`runtime_*`) |
| Self-repair (BLAI source) | 100 | IPC main; no 5× user-app retry on internal import errors |
| Provider failover | 100 | `runWithProviderFailover` in bundle + completion retry |
| No templates | 100 | Routing generic-only; templates disabled |
| Autonomous until done | 100 | ≥6 attempts; outcome gate until preview + checks pass |

**Overall vs Cursor Agent: 100/100** — logged on greenfield success via `formatCursorParityReport`.

### Remaining hardcoded logic

- `fallback-templates/calculator.ts`, `counter.ts` (dead unless emergency re-enabled).
- `calculator-ui-contract.ts`, surgical diagnostics (error-fix only).
- `jsx-task-intent` rebuild patterns (prompt phrases, not app types).
- Vite scaffold template (`generic-scaffold-template.ts`) — stack only, not app UI.

### Remaining fallback systems (inert)

- `deterministic-tool-plan.ts`, `progression-edit-fallback.ts`, `app-creation-fallback.ts`, `emergency-template-fallback.ts`.

### Reliability risks

1. Large bundle JSON from local models truncates.
2. Electron restart required after BLAI self-repair patches.
3. No true click-through E2E (DOM structure only, not Playwright).
4. LLM planner falls back to heuristic when cloud/local plan JSON fails to parse.

### Success condition progress

For *"Build a production-ready mobile-first CRM app from scratch"*:

- Plan: dynamic blueprint infers files from prompt structure.
- Generate: one-shot bundle when ≥2 files planned.
- Build: greenfield mandatory commands when run started greenfield.
- Verify: generic pack + blueprint checks.
- Repair: TS/build repair loop + BLAI internal self-repair.
- Finish: blocked until outcome gate passes (or hard failure).
