# mception — Development Guide

## What is this?

mception (MCP + inception) is a pluggable framework for building intelligent data MCP servers. It provides:

- **Plugin architecture** with 4 plugin types: data-source, metadata-provider, remote-mcp, tool-pack
- **N-source routing** — route questions to any number of data sources dynamically
- **Self-learning** — JSONL feedback loop with distillation and confidence scoring
- **Analytical guardrails** — automatic warnings for small samples, null columns, asymmetric comparisons
- **Remote MCP proxying** — dynamically discover and proxy tools from any remote MCP server
- **Dual transport** — stdio (Claude Desktop) and HTTP (Docker/K8s)

## Architecture

```
src/
  core/               # Framework internals (never Livepeer-specific)
    config.ts          # YAML config loader with ${ENV_VAR} substitution
    plugin-types.ts    # Plugin interfaces
    plugin-loader.ts   # Discovers, validates, initializes plugins
    context-loader.ts  # Aggregates metadata from plugins
    server.ts          # Plugin-driven server init
    types.ts           # Core types (DataSource = string, not union)
    remote-mcp-proxy.ts
    remote-proxy-tools.ts
    glossary.ts
    examples.ts
    tools/             # Framework-level MCP tools
    learning/          # Feedback + distillation
    analysis/          # Statistical guardrails
  plugins/             # Built-in plugin implementations
    clickhouse/        # Phase 2
    dbt-metadata/      # Phase 3
    yaml-context/      # Phase 3
    posthog/           # Phase 4
    github-tools/      # Phase 5
  cli/                 # CLI tooling (Phase 6)
  index.ts             # stdio entry point
  http.ts              # HTTP entry point
```

## Build & Run

```bash
npm install
npm run build        # tsc
npm run dev          # tsc --watch

# Stdio mode (for Claude Desktop)
npm run start:stdio

# HTTP mode (for Docker/K8s)
npm run start:http
```

## Config

Config lives in `mception.config.yml` (or `.yaml`). Supports `${ENV_VAR}` substitution.

```yaml
name: "my-data-agent"
transport: stdio
plugins:
  - package: "@mception/clickhouse"
    config:
      url: ${CLICKHOUSE_URL}
  - name: "my-analytics"
    type: remote-mcp
    url: https://analytics.example.com/mcp
    toolPrefix: "analytics_"
```

## Development Phase

Currently at **Phase 1 complete** — core skeleton with plugin interfaces, generalized routing, learning system, and dual transport. See `.claude/plan.md` for the full 8-phase roadmap.

### Phase Status
- [x] Phase 1: Skeleton + Plugin Interfaces
- [ ] Phase 2: ClickHouse Plugin
- [ ] Phase 3: Metadata Plugins (dbt + yaml-context)
- [ ] Phase 4: Remote MCP Support
- [ ] Phase 5: Tool Packs (github-tools)
- [ ] Phase 6: CLI
- [ ] Phase 7: Docker + Self-Hosting
- [ ] Phase 8: Livepeer Migration

## Code Conventions

- TypeScript strict mode, ES2022 target, NodeNext modules
- `console.error()` for all logging (stdio mode corrupts stdout)
- Plugin interfaces in `src/core/plugin-types.ts` — all plugins must implement these
- DataSource is `string`, not a union type — plugins declare their own sourceId
- All MCP tools registered via `server.registerTool()` with Zod schemas
- JSONL append-only storage for learning system
