# Saathi Wiring Matrix (Phase 3 Stage 1.1)

Initial audit before Stage 1 wiring, updated as each row is wired and tested.

| Feature | Main Service / Module | IPC Channel(s) | Preload Method(s) | UI Entry Point | Voice / Typed Entry | Test | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Capabilities | `src/main/tools/registry.ts` | `capabilities:list`, `capabilities:toggle` | `listCapabilities`, `toggleCapability` | Dashboard → **Capabilities** | "what can you do?" | `test/unit/stage1Wiring.test.ts` | WIRED (Stage 1) |
| Quota | `src/main/services/quotaScheduler.ts` | `quota:get` | `getQuotaSnapshot` | Dashboard → **Quota** | Auto-enforced on calls | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseA.test.ts` | WIRED (Stage 1) |
| Routines | `src/main/services/utilities.ts` | `routines:list`, `routines:save`, `routines:delete`, `routines:run` | `listRoutines`, `saveRoutine`, `deleteRoutine`, `runRoutine` | Dashboard → **Routines** | Trigger phrase match | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseB.test.ts` | WIRED (Stage 1) |
| Workspaces | `src/main/services/fileSandbox.ts` | `workspaces:get`, `workspaces:set` | `getWorkspaces`, `setWorkspaces` | Dashboard → **Workspaces** | Approved folder check | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseB.test.ts` | WIRED (Stage 1) |
| Memory | `src/main/services/memory.ts` | `memory:state`, `memory:setEnabled`, `memory:search`, `memory:deleteAll` | `getMemoryState`, `setMemoryEnabled`, `searchMemory`, `deleteAllMemory` | Dashboard → **Memory** (off by default) | Memory query phrases | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseF.test.ts` | WIRED (Stage 1) |
| Sikhao | `src/main/services/sikhao.ts` | `sikhao:status`, `sikhao:start`, `sikhao:stop` | `getSikhaoStatus`, `startSikhao`, `stopSikhao` | Dashboard → **Routines** | "Saathi, seekho" / "ho gaya" | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseE.test.ts` | WIRED (Stage 1) |
| Dictation | `src/main/voice/dictation.ts` | `voice:dictate`, `voice:stop` | `runDictation`, `stopVoice` | Dashboard → **Voice** + Widget | Dictation hotkey / mode | `test/unit/phaseE.test.ts`, Stage 4 tests | WIRED (Stage 1) |
| Researcher | `src/main/researcher/deckBuilder.ts` | `research:run` | `runResearch` | Dashboard → **Research** | "research ... ppt/slides" | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseC.test.ts` | WIRED (Stage 1) |
| Navigator | `src/main/navigator/safety.ts` | `navigator:analyze` | `analyzeGovPage` | Dashboard → **Navigator** | `.gov.in` / form queries | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseC.test.ts` | WIRED (Stage 1) |
| Coder | `src/main/coder/coderService.ts` | `coder:run`, `coder:revert` | `runCoderTask`, `revertCoderCheckpoint` | Dashboard → **Coder** | Code write/fix/run phrases | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseD.test.ts` | WIRED (Stage 1) |
| Browser Layer | `src/main/browser/playwrightLayer.ts` | `browser:status` | `getBrowserStatus` | Dashboard → **Navigator** / **Research** | Web/DOM commands | `test/unit/stage1Wiring.test.ts`, Stage 6.1 | WIRED (Stage 1) |
| Executor / Journal | `src/main/services/executor.ts`, `taskJournal.ts` | `tasks:journals`, `tasks:resume` | `getTaskJournals`, `resumeTaskJournal` | Dashboard → **Tasks** | Auto-recorded per task | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseA.test.ts` | WIRED (Stage 1) |
| Agents (Profiles) | `config/agents/*.json`, `src/main/runtime/agentRuntime.ts` | `agents:list` | `listAgents` | Dashboard → **Agents** | Orchestrator selects profile | `test/unit/stage1Wiring.test.ts`, `test/unit/phaseA.test.ts` | WIRED (Stage 1) |
| Intent Router | `src/main/agent/intentRouter.ts` | `agent:run` | `runCommand` | Home / Floating Widget | All typed & spoken commands | `test/unit/intentRouter.test.ts` | WIRED |
| Voice Modes | `src/main/voice/*` | `voice:status`, `voice:transcribe`, `voice:stop` | `getVoiceStatus`, `transcribeAudio`, `stopVoice` | Dashboard → **Voice** + Widget | PTT / Wake / Auto (Stage 4) | `test/unit/voice.test.ts`, Stage 4 tests | WIRED (expanded Stage 4) |
| Widget Positioning | `src/main/index.ts` | `widget:moveBy`, `widget:snap`, `widget:setExpanded` | `moveWidgetBy`, `snapWidget`, `setWidgetExpanded` | Floating Orb Widget | Drag / Ctrl+Space | `test/ui/stage5Ui.test.tsx` | WIRED |
