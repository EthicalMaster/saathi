# Agent Profiles

Saathi has **one shared runtime** (`src/main/runtime/agentRuntime.ts`). Agents are JSON config files in `config/agents/*.json`:

| Profile | Role | Preferred Tier | Default Budgets | Perception Levels |
| --- | --- | --- | --- | --- |
| `operator` | Desktop, windows, browser basics, system controls, sandboxed files, utilities | `planner` | 25 steps / 120s / 100k tokens | 0, 1, 2, 3 |
| `navigator` | Multilingual & Indian government portals, domain trust check, form preview, strict safety | `planner` | 20 steps / 180s / 120k tokens | 0, 2, 3 |
| `researcher` | Multi-tab DOM research, licensed image gathering, cited notes & real `.pptx` deck output | `planner` | 30 steps / 300s / 150k tokens | 0, 2 |
| `coder` | Approved workspace folders, git checkpoints, allowlisted command runner, patch loop (≤8 iters) | `planner` | 24 steps / 300s / 180k tokens | 0, 2, 3 |

Services (`PerceptionService`, `QuotaScheduler`, `TaskJournalStore`, `executor`, `memory`, `routines`) are **not** agents — they are shared infrastructure invoked by `AgentRuntime`.
