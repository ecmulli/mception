# mception — Open-Source Data MCP Framework

## Context

We want to extract `livepeer-data-mcp` (~8.4K LoC) into **mception** — a separate open-source repo providing a generic framework for building intelligent data MCP servers with pluggable data sources, metadata providers, and remote MCP proxies. The current repo stays as the Livepeer deployment and eventually migrates to consume mception as a dependency.

**Name:** mception (MCP + inception). npm: `mception`. Repo: personal GitHub account for now.

**Why a fresh repo, not a fork?** Clean git history with no risk of leaking Livepeer credentials, context files, or internal service URLs. The Livepeer repo has hardcoded Daydream URLs, PostHog keys in .env patterns, and Livepeer-specific glossary/routing content that shouldn't be in OSS history.

---

## What We Have (Current Architecture)

### Core strengths (ready to generalize)
- **RemoteMcpProxy** (`src/sources/remote-mcp-proxy.ts`) — already generic, proxies any MCP server with auto-discovery + refresh
- **LearningStore + Distiller** (`src/learning/`) — domain-agnostic feedback loop, JSONL storage, confidence scoring
- **Analytical guardrails** (`src/analysis/warnings.ts`) — statistical warnings (small N, null columns, asymmetric windows)
- **Remote proxy tool registration** (`src/tools/remote-proxy-tools.ts`) — JSON Schema → Zod conversion, dynamic tool wiring
- **Graceful degradation** — all integrations are optional, missing config just disables features

### Livepeer-specific coupling (needs extraction)
- `config.ts` — requires ClickHouse + dbt, has Livepeer-specific defaults (Daydream URL, PostHog MCP URL)
- `server.ts` — hardcodes ClickHouse, PostHog, Daydream initialization order
- `context/loader.ts` — dbt parsing baked into core init, `resolveDbtPath()` + `loadDbtSchemas()`
- `tools/route-question.ts` — `DataSource` is `"clickhouse" | "posthog"`, `inferPosthogTools()` hardcoded, Livepeer-specific clarifying questions
- `tools/submit-feedback.ts` — `DOMAIN_KEYWORDS` array has "scope", "daydream", "studio" etc.
- `context/*.yml` — Livepeer glossary, routing hints, examples

---

## New Repo Strategy

### Step 1: Create Fresh Repo

New repo (name TBD — "mception", "data-mcp", etc.) with:
```
mception/
  src/
    core/           # Framework internals
    plugins/        # Built-in plugin implementations
    cli/            # CLI tooling
    index.ts        # stdio entry
    http.ts         # HTTP entry
  templates/        # Config templates for mception init
  tests/
  package.json
  tsconfig.json
  README.md
```

### Step 2: File-by-File Extraction Map

Every file in the current repo maps to one of: **core** (copy + generalize), **plugin** (copy into plugin dir), or **skip** (Livepeer-specific, don't copy).

#### Goes to Core (generalize)

| Current file | New location | Changes needed |
|---|---|---|
| `src/server.ts` | `src/core/server.ts` | Replace hardcoded init with plugin loader loop |
| `src/config.ts` | `src/core/config.ts` | Rewrite: YAML config + env resolution, no required fields |
| `src/index.ts` | `src/index.ts` | Remove "livepeer" from server name |
| `src/http.ts` | `src/http.ts` | Remove "livepeer" from server name |
| `src/sources/types.ts` | `src/core/types.ts` | Change `DataSource` from union to `string` |
| `src/sources/remote-mcp-proxy.ts` | `src/core/remote-mcp-proxy.ts` | Change client name from "livepeer-data-mcp-*" to "mception-*" |
| `src/tools/remote-proxy-tools.ts` | `src/core/remote-proxy-tools.ts` | No changes needed |
| `src/context/loader.ts` | `src/core/context-loader.ts` | Remove `resolveDbtPath()`, `loadDbtSchemas()`. Add `loadFromProviders()` |
| `src/context/glossary.ts` | `src/core/glossary.ts` | No changes |
| `src/context/examples.ts` | `src/core/examples.ts` | No changes |
| `src/tools/route-question.ts` | `src/core/tools/route-question.ts` | Generalize to N sources, remove `inferPosthogTools()`, remove Livepeer clarifying questions |
| `src/tools/list-datasets.ts` | `src/core/tools/list-datasets.ts` | No changes |
| `src/tools/describe-dataset.ts` | `src/core/tools/describe-dataset.ts` | Minor: remove ClickHouse-specific describe fallback (move to plugin) |
| `src/tools/get-glossary.ts` | `src/core/tools/get-glossary.ts` | No changes |
| `src/tools/submit-feedback.ts` | `src/core/tools/submit-feedback.ts` | Remove hardcoded `DOMAIN_KEYWORDS`, derive from loaded glossary/hints |
| `src/tools/recall-learnings.ts` | `src/core/tools/recall-learnings.ts` | No changes |
| `src/learning/store.ts` | `src/core/learning/store.ts` | No changes |
| `src/learning/distiller.ts` | `src/core/learning/distiller.ts` | No changes |
| `src/learning/types.ts` | `src/core/learning/types.ts` | No changes |
| `src/analysis/warnings.ts` | `src/core/analysis/warnings.ts` | No changes |

#### Goes to Plugins

| Current file | Plugin | New location |
|---|---|---|
| `src/sources/clickhouse.ts` | clickhouse | `src/plugins/clickhouse/source.ts` |
| `src/tools/query.ts` | clickhouse | `src/plugins/clickhouse/tools.ts` |
| `src/context/dbt-parser.ts` | dbt-metadata | `src/plugins/dbt-metadata/parser.ts` |
| dbt git clone logic from `loader.ts` | dbt-metadata | `src/plugins/dbt-metadata/git-loader.ts` |
| `src/sources/posthog.ts` | posthog | `src/plugins/posthog/source.ts` |
| `src/tools/posthog-tools.ts` | posthog | `src/plugins/posthog/tools.ts` |
| `inferPosthogTools()` from route-question.ts | posthog | `src/plugins/posthog/tool-inference.ts` |
| `src/skills/skill-store.ts` | github-tools | `src/plugins/github-tools/skill-store.ts` |
| `src/skills/types.ts` | github-tools | `src/plugins/github-tools/types.ts` |
| `src/tools/skill-tools.ts` | github-tools | `src/plugins/github-tools/skill-tools.ts` |
| `src/tools/report-issue.ts` | github-tools | `src/plugins/github-tools/report-issue.ts` |
| `src/learning/issue-reporter.ts` | github-tools | `src/plugins/github-tools/issue-reporter.ts` |
| `src/learning/proposer.ts` | github-tools | `src/plugins/github-tools/proposer.ts` |

#### Skip (Livepeer-specific)

| File | Reason |
|---|---|
| `context/glossary.yml` | Livepeer domain terms — ship empty template instead |
| `context/routing-hints.yml` | Livepeer routing rules — ship empty template |
| `context/examples.yml` | Livepeer-specific SQL examples — ship empty template |
| `.env.example` | Has Livepeer-specific defaults — generate fresh |

#### Tests

All test files (`*.test.ts`) come along with their corresponding source files but may need fixture updates to remove Livepeer-specific test data.

### Step 3: New Code to Write

| File | Purpose |
|---|---|
| `src/core/plugin-types.ts` | Plugin, DataSourcePlugin, MetadataProviderPlugin, RemoteMcpPlugin, ToolPackPlugin interfaces |
| `src/core/plugin-loader.ts` | Discovers plugins from config, validates, initializes in dependency order |
| `src/core/config.ts` | YAML config parser with `${ENV_VAR}` substitution |
| `src/plugins/*/index.ts` | Plugin entry point for each built-in plugin (implements interface) |
| `src/plugins/yaml-context/index.ts` | Built-in metadata provider that loads glossary.yml, routing-hints.yml, examples.yml |
| `src/cli/index.ts` | CLI entry (init, add, remove, doctor, start, registry) |
| `src/cli/init.ts` | Interactive wizard |
| `src/cli/add.ts` | Plugin installer |
| `src/cli/doctor.ts` | Connection tester |
| `plugins/registry.json` | Approved plugin catalog |
| `templates/` | Config templates, empty context YAML files |

---

## Plugin Interface Design

### Base Plugin
```typescript
interface Plugin {
  manifest: {
    name: string;              // e.g., "@mception/clickhouse"
    version: string;
    description: string;
    types: PluginType[];       // which interfaces it implements
    configSchema: ConfigField[];  // what config it needs
  };
  initialize(ctx: PluginContext): Promise<void>;
  shutdown(): Promise<void>;
}
```

### Data Source Plugin (e.g., ClickHouse)
```typescript
interface DataSourcePlugin extends Plugin {
  sourceId: string;                     // "clickhouse", "postgres", etc.
  testConnection(): Promise<void>;
  executeQuery(sql: string, opts?): Promise<QueryResult>;
  registerTools(server: McpServer, ctx): void;
}
```

### Metadata Provider Plugin (e.g., dbt, yaml-context)
```typescript
interface MetadataProviderPlugin extends Plugin {
  loadMetadata(): Promise<{
    datasets: DatasetDetail[];
    glossary: GlossaryEntry[];
    routingHints: RoutingHint[];
    examples: ExampleQuery[];
  }>;
}
```

### Remote MCP Plugin (zero-code via config, or custom package)
```typescript
// Can be declared purely in YAML config:
// - name: "my-analytics"
//   type: remote-mcp
//   url: https://...
//   toolPrefix: "analytics_"

// Or as a full plugin with custom tool inference:
interface RemoteMcpPlugin extends Plugin {
  url: string;
  toolPrefix: string;
  headers?: Record<string, string>;
  inferTools?(keywords: string[]): string[];  // optional routing help
}
```

### Tool Pack Plugin (e.g., github-tools)
```typescript
interface ToolPackPlugin extends Plugin {
  registerTools(server: McpServer): void;
}
```

---

## Config File Format

```yaml
# mception.config.yml
name: "my-data-agent"
transport: stdio       # or "http"
http:
  port: 3000

learning:
  enabled: true
  storagePath: ./data/learning

plugins:
  # npm packages
  - package: "@mception/clickhouse"
    config:
      url: ${CLICKHOUSE_URL}
      user: ${CLICKHOUSE_USER}
      password: ${CLICKHOUSE_PASSWORD}

  - package: "@mception/dbt-metadata"
    config:
      localPath: ./path/to/dbt
      modelsGlob: "models/**/*.yml"

  # Built-in (no install needed)
  - package: "@mception/yaml-context"
    config:
      contextDir: ./context

  # Inline remote MCP (no npm package)
  - name: "my-analytics-mcp"
    type: remote-mcp
    url: https://analytics-mcp.example.com/mcp
    toolPrefix: "analytics_"
    headers:
      Authorization: "Bearer ${ANALYTICS_API_KEY}"
```

---

## Router Generalization

Current `route-question.ts` is hardcoded to 2 sources. New version:

- `DataSource` type changes from `"clickhouse" | "posthog"` to `string` (plugin's `sourceId`)
- `RouteResult.recommendedPosthogTools` becomes generic `recommendedTools: string[]`
- Each plugin can contribute routing hints at init time
- `inferPosthogTools()` moves to posthog plugin as `inferTools(keywords)`
- Clarifying questions are generated dynamically from plugin metadata, not hardcoded Livepeer text
- Analytical guardrails (causal framing, sample size, etc.) stay in core — they're statistical

---

## Phased Build Order

### Phase 1: Skeleton + Plugin Interfaces
1. Create new repo with package.json, tsconfig.json, README
2. Write plugin interfaces (`src/core/plugin-types.ts`)
3. Write config loader (`src/core/config.ts`) — YAML + env vars
4. Write plugin loader (`src/core/plugin-loader.ts`)
5. Copy + generalize core files (server.ts, context-loader, learning, analysis, remote-mcp-proxy)
6. **Validate:** Server starts with empty config (no plugins, no tools = valid)

### Phase 2: First Plugin — ClickHouse
1. Extract ClickHouse code into `src/plugins/clickhouse/`
2. Implement DataSourcePlugin interface
3. Wire through plugin loader
4. **Validate:** `mception.config.yml` with just ClickHouse → server works, can query

### Phase 3: Metadata Plugins — dbt + yaml-context
1. Extract dbt parser into `src/plugins/dbt-metadata/`
2. Extract YAML context loading into `src/plugins/yaml-context/`
3. Generalize ContextLoader to aggregate from providers
4. **Validate:** Routing, glossary, dataset descriptions all work via plugin loading

### Phase 4: Remote MCP Support
1. Wire inline `remote-mcp` config entries through RemoteMcpProxy
2. Extract PostHog into `src/plugins/posthog/` (thin wrapper)
3. **Validate:** Any remote MCP can be added via config, tools auto-discovered

### Phase 5: Tool Packs + GitHub
1. Extract github-tools plugin (skills, issue reporter, proposer)
2. **Validate:** Optional tools register when plugin is configured

### Phase 6: CLI
1. Build `mception init` — interactive wizard
2. Build `mception add` — plugin installer
3. Build `mception doctor` — connection validator
4. Build `mception start` — server launcher
5. **Validate:** Full init-to-running-server flow works

### Phase 7: Docker + Self-Hosting
1. Dockerfile template
2. `mception docker generate` creates Dockerfile + docker-compose.yml
3. Sidecar MCP support (stretch)

### Phase 8: Livepeer Migration
1. Livepeer repo adds `@mception/core` + plugins as dependencies
2. `mception.config.yml` replaces current `.env`-only config
3. Livepeer-specific context files stay in Livepeer repo
4. Current server.ts replaced by framework bootstrap

---

## Effort Estimate

| Phase | Scope | Rough effort |
|-------|-------|-------------|
| 1 | Skeleton + interfaces | 2-3 days |
| 2 | ClickHouse plugin | 1-2 days |
| 3 | Metadata plugins | 2-3 days |
| 4 | Remote MCP support | 1-2 days |
| 5 | Tool packs | 1 day |
| 6 | CLI | 3-5 days |
| 7 | Docker | 1-2 days |
| 8 | Livepeer migration | 1-2 days |
| **Total** | | **~2-3 weeks** |

Most code is copy + refactor, not greenfield. The heaviest new work is the config system and CLI.

---

## Decisions Made

1. **Name:** mception (MCP + inception)
2. **Repo:** Personal GitHub account for now, move to org later
3. **Package structure:** Single package with plugins in `src/plugins/`, split to monorepo when publishing separately
4. **npm:** `mception` (later `@mception/*` scope for plugins if needed)

## Open Questions

1. **DB breadth at launch?** Ship ClickHouse only, or also build a Postgres plugin to validate the interface?

---

## Verification Plan

After each phase, verify:
- `npm run build` compiles cleanly
- `npm test` passes
- Server starts in stdio and HTTP mode
- Configured plugins initialize and register tools
- End-to-end: route_question → describe_dataset → query works

Final validation:
- Fresh user: `npx mception init` → configure ClickHouse → `mception start` → working MCP server
- Docker: `docker compose up` → server accessible on port 3000
- Remote MCP: add any MCP server URL → tools auto-discovered and available
