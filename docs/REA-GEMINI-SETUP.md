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

## Verified compatible Node launcher (2026-11-15; supersedes the earlier runtime-Node HOLD)
- Both client configs now use `npx --yes --package=node@22.23.4 --package=rea-agents@6.9.0 -- rea mcp` instead of directly invoking REA under the host's default Node. The system default Node is **unchanged** at `v22.23.2`; this launcher puts the pinned `22.23.4` executable on REA's PATH without affecting application services.
- Direct verification on three authorized development hosts: the selected Node reported `v22.23.4` on each, and the bundled `rea --version` reported `6.9.0` on each. `rea doctor --client gemini_cli --json` confirmed the actual REA process runtime as Node `22.23.4` on all three.
- An independent JSON-RPC stdio smoke test sent MCP `initialize` and `tools/list` to **the exact command above**. HMS: **255 tools**, Ozzyl Billing: **255 tools**, Scalius: **255 tools**, all process exit 0 and valid JSON responses. This proves REA MCP server startup and tool enumeration, not native binary providers or the client's UI registration.
- First use can populate npm cache and may emit a **nonfatal EBADENGINE warning from the host npm process** when its default Node is `22.23.2`; REA itself runs under the selected `22.23.4`. Future launches may require npm registry access if the cache is not present.
- `gemini --version` returned 127 (not installed/on PATH) on all three hosts; global/user Gemini configuration and live Gemini/Codex sessions remain **NOT VERIFIED**. `rea doctor --client gemini_cli` reports user-level registration `config_drift` because a project-only config does not install global registration. Do not misreport this as a failing MCP server: the direct server handshake passed.
- Ghidra/Hopper/IDA/JADX/Kuna providers were not configured on the tested hosts; deep native analysis remains an independent HOLD. The linked desktop clients were offline. Do not claim user workstation installation, provider readiness or a live Gemini UI tool call until separately demonstrated.
- No global Node update, production changes, database operations, other MCP server edits, secrets, or deployment. This safe project-only runtime correction is deploy-independent.
