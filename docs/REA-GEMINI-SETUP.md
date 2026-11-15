# REA + Gemini/Codex project-scoped integration — 2026-11-15

## What was inspected
No `.gemini/settings.json`, `.codex/config.toml`, `.mcp.json`, or root `GEMINI.md` was found on main at the audit date. Existing owner/agent instructions remain unchanged.

This change adds **one additional MCP server named `rea`** for Gemini CLI and Codex project sessions. It does **not** replace Gemini, CodexPro, MiniMax, existing skills, tests, deployment scripts, or the application stack. REA is a reverse-engineering investigation tool, not a runtime dependency.

## Scope
- Project: **Ozzyl Billing**.
- Pinned npm package: `rea-agents@6.9.0`; launch: `npx -y rea-agents@6.9.0 mcp`.
- Gemini CLI project registration: `.gemini/settings.json`.
- Codex project registration: `.codex/config.toml`.
- No production dependencies, install scripts, database changes, global MCP edits, GitHub Actions, credentials, or deployment.

## Useful investigation
Inspect only licensed/owned POS58/80 print utilities, driver outputs, printer command samples, 38 mm label templates, and Android scanning artifacts. Evaluate QR quiet zones, raster widths, cutter commands and platform differences using fake invoices. Never use customer data, shop credentials, payment evidence or production PostgreSQL.

## Safe activation and acceptance checks
1. Review the committed project config and effective user/system Gemini settings: higher-precedence trust restrictions or existing REA entries may override the project registration. Do not delete or weaken these rules.
2. In a trusted **development** checkout, verify Node.js is supported: 22.x >=22.23.4, 24.x >=24.22.1 or 26.12.1+, and npm is available.
3. After merging this branch into the intended checkout, restart Gemini CLI/Codex and inspect their MCP server lists. Confirm **REA + the existing Gemini/MCP tools** coexist, with no duplicate REA startup. A downloaded package alone does not prove MCP tools are live.
4. Run a **read-only, synthetic/sanitized** target-free REA probe, then task-specific `rea doctor --client gemini_cli --json` and `rea doctor --client codex --json` from the pinned package where applicable. Note: `doctor` may not validate project-only registrations; inspect the agent's live MCP list too.
5. Do not claim native binary deep analysis unless a supported provider (Ghidra, Hopper, IDA or Kuna) is installed and independently checked. REA does not automatically infer or install one.
6. Reject any test requesting unauthorized binaries, live production credentials, patient/customer records, or external network data. Keep investigation inputs in a restricted dev environment. Document actual pass/fail evidence before closing setup.

## Gemini vs REA
- **Gemini CLI**: AI agent/orchestrator, follows project instructions and invokes configured MCP tools.
- **REA**: MCP tool server for bounded app, website, binary or artifact investigation and evidence collection.
- **Existing MCP servers**: independent capabilities; REA is additive, not a migration.
- The GitHub audit cannot verify globally installed Gemini CLI configurations, local Node.js/npm runtime, active REA sessions, or the user machine's MCP precedence. Those remain **NOT VERIFIED** until the workstation checks above.

Official source: https://github.com/morluto/rea and https://github.com/morluto/rea/blob/main/docs/getting-started/installation.md

## Independent finish review (2026-11-15)
- Upstream source checked: REA `rea-agents` package `6.9.0` with `rea` executable and `mcp` subcommand; the pinned launcher matches the maintained REA installation guide.
- Gemini CLI documentation confirms project/user/system `mcpServers` are **merged by server name**, not replaced wholesale. Existing servers with different names remain; a same-name `rea` definition from a higher-precedence configuration can override this entry. Workspace trust and administrator allowlists remain effective.
- Codex documentation confirms project `.codex/config.toml` applies only to trusted repositories.
- The accessible HMS, POS and Scalius development hosts all reported `node v22.23.2` and `npm 10.9.8`; this Node version is **below** REA's `^22.23.4` minimum. None had a working `gemini` executable on PATH (`gemini --version` returned exit 127).
- The linked desktops were offline at review time. Existing global Gemini/Codex configuration, real account policy, and live `tools/list` were **not** observable.
- **Integration state:** project configuration and review document are safe to merge independently of production code; **REA runtime activation remains HOLD** on these hosts until a supported Node is selected and Gemini/Codex MCP sessions have been tested. No default Node upgrade, global config rewrite, app migration, deployment, or analysis-provider installation was performed.
- Once the trusted development environment is available, install/activate with an officially supported Node version, review the existing Gemini user/system settings, restart the CLI and confirm `rea` in the actual MCP tool list with a synthetic read-only probe. Keep patient/customer data and credentials out of investigation inputs.
