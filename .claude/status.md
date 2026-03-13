# mception — Current Status

**Last updated:** 2026-03-13
**Current phase:** Phase 1 COMPLETE, ready for Phase 2

## What's Done (Phase 1: Skeleton + Plugin Interfaces)

All core framework files are written, building cleanly, and smoke tested.

### Files created:
- `src/core/plugin-types.ts` — 4 plugin interfaces (DataSource, MetadataProvider, RemoteMcp, ToolPack)
- `src/core/config.ts` — YAML config loader with `${ENV_VAR}` substitution
- `src/core/plugin-loader.ts` — discovers, validates, initializes plugins from config
- `src/core/context-loader.ts` — aggregates metadata from plugins (no built-in dbt/file loading)
- `src/core/server.ts` — plugin-driven server init
- `src/core/types.ts` — generalized types (DataSource = string)
- `src/core/remote-mcp-proxy.ts` — generic remote MCP proxy
- `src/core/remote-proxy-tools.ts` — JSON Schema → Zod, dynamic tool registration
- `src/core/glossary.ts` — YAML glossary loader
- `src/core/examples.ts` — YAML examples loader
- `src/core/learning/{types,store,distiller}.ts` — feedback loop (copied from livepeer-data-mcp)
- `src/core/analysis/warnings.ts` — statistical guardrails (copied)
- `src/core/tools/route-question.ts` — N-source routing (generalized from 2-source)
- `src/core/tools/list-datasets.ts` — list datasets tool
- `src/core/tools/describe-dataset.ts` — describe dataset (tries all data source plugins)
- `src/core/tools/get-glossary.ts` — glossary tool (generic description)
- `src/core/tools/submit-feedback.ts` — feedback tool (derives keywords from context)
- `src/core/tools/recall-learnings.ts` — recall learnings tool
- `src/index.ts` — stdio entry point
- `src/http.ts` — HTTP/Express entry point

### Validation:
- `tsc` builds with 0 errors
- Smoke test passes: server starts with empty config, 0 plugins, 0 datasets

## What's Next (Phase 2: ClickHouse Plugin)

Extract ClickHouse source code into `src/plugins/clickhouse/`:

1. Copy `src/sources/clickhouse.ts` from livepeer-data-mcp → `src/plugins/clickhouse/source.ts`
2. Copy `src/tools/query.ts` → `src/plugins/clickhouse/tools.ts`
3. Create `src/plugins/clickhouse/index.ts` implementing DataSourcePlugin interface
4. Wire through plugin loader
5. Validate: `mception.config.yml` with ClickHouse → server works, can query

### Source files to reference:
- `/Users/evanmullins/Projects/dev/livepeer-data-mcp/src/sources/clickhouse.ts`
- `/Users/evanmullins/Projects/dev/livepeer-data-mcp/src/tools/query.ts`

## Key Design Decisions

- **Fresh repo** (not fork) to avoid leaking Livepeer credentials in git history
- **DataSource = string** (not union type) — plugins declare their own sourceId
- **No hardcoded domain keywords** — derived from loaded glossary/hints at runtime
- **Plugin config resolution**: YAML config → env var override → default → error if required
- **All logging via console.error()** (stdio mode can't use stdout)
