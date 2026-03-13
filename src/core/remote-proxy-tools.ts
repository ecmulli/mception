import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z, type ZodTypeAny } from "zod";
import type { RemoteMcpProxy, CachedTool } from "./remote-mcp-proxy.js";

/**
 * Convert a single JSON Schema property definition to a Zod type.
 * Handles the common types that MCP tool schemas use.
 */
export function jsonSchemaPropertyToZod(
  prop: Record<string, unknown>,
  isRequired: boolean
): ZodTypeAny {
  let schema: ZodTypeAny;

  const type = prop.type as string | undefined;
  const enumValues = prop.enum as string[] | undefined;

  if (enumValues && enumValues.length > 0) {
    schema = z.enum(enumValues as [string, ...string[]]);
  } else if (type === "string") {
    schema = z.string();
  } else if (type === "number" || type === "integer") {
    schema = z.number();
  } else if (type === "boolean") {
    schema = z.boolean();
  } else if (type === "array") {
    schema = z.array(z.unknown());
  } else if (type === "object") {
    schema = z.record(z.unknown());
  } else {
    schema = z.unknown();
  }

  if (typeof prop.description === "string") {
    schema = schema.describe(prop.description);
  }

  if (!isRequired) {
    schema = schema.optional();
  }

  return schema;
}

/**
 * Convert a full JSON Schema inputSchema to a Record<string, ZodTypeAny>
 * suitable for McpServer.registerTool().
 */
export function jsonSchemaToZodShape(inputSchema: {
  type: "object";
  properties?: Record<string, object>;
  required?: string[];
}): Record<string, ZodTypeAny> {
  const shape: Record<string, ZodTypeAny> = {};
  const properties = inputSchema.properties ?? {};
  const required = new Set(inputSchema.required ?? []);

  for (const [name, prop] of Object.entries(properties)) {
    shape[name] = jsonSchemaPropertyToZod(
      prop as Record<string, unknown>,
      required.has(name)
    );
  }

  return shape;
}

/** Tracks a registered proxy tool on a specific McpServer instance. */
export interface ToolRegistration {
  prefixedName: string;
  registeredTool: RegisteredTool;
}

/**
 * Register all cached tools from a RemoteMcpProxy onto an McpServer.
 * Returns ToolRegistration[] (needed for stdio refresh tracking).
 */
export function registerRemoteProxyTools(
  server: McpServer,
  proxy: RemoteMcpProxy
): ToolRegistration[] {
  const tools = proxy.getTools();
  const registrations: ToolRegistration[] = [];

  for (const cachedTool of tools) {
    const reg = registerSingleProxyTool(server, proxy, cachedTool);
    registrations.push(reg);
  }

  console.error(
    `${proxy.name} proxy tools registered: ${registrations.map((r) => r.prefixedName).join(", ") || "(none)"}`
  );

  return registrations;
}

function registerSingleProxyTool(
  server: McpServer,
  proxy: RemoteMcpProxy,
  cachedTool: CachedTool
): ToolRegistration {
  const { original, prefixedName } = cachedTool;

  const inputSchema = jsonSchemaToZodShape(original.inputSchema);

  const registeredTool = server.registerTool(
    prefixedName,
    {
      title: original.title ?? original.name,
      description:
        original.description ??
        `Proxied from ${proxy.name}: ${original.name}`,
      inputSchema,
    },
    async (args: Record<string, unknown>) => {
      try {
        return await proxy.callTool(original.name, args);
      } catch (err) {
        return {
          content: [
            {
              type: "text" as const,
              text: `${proxy.name} tool ${original.name} failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  return { prefixedName, registeredTool };
}

/**
 * Handle a tool refresh for stdio mode.
 * Removes deleted tools, registers new ones, and notifies clients.
 * Returns the updated registrations array.
 */
export function handleToolRefresh(
  server: McpServer,
  proxy: RemoteMcpProxy,
  currentRegistrations: ToolRegistration[],
  added: string[],
  removed: string[]
): ToolRegistration[] {
  let changed = false;

  // Remove tools that no longer exist on the remote server
  if (removed.length > 0) {
    const removedSet = new Set(removed);
    for (const reg of currentRegistrations) {
      if (removedSet.has(reg.prefixedName)) {
        reg.registeredTool.remove();
        changed = true;
      }
    }
    currentRegistrations = currentRegistrations.filter(
      (r) => !removedSet.has(r.prefixedName)
    );
  }

  // Register new tools that were added on the remote server
  if (added.length > 0) {
    const addedSet = new Set(added);
    const newCachedTools = proxy
      .getTools()
      .filter((t) => addedSet.has(t.prefixedName));
    for (const cachedTool of newCachedTools) {
      const reg = registerSingleProxyTool(server, proxy, cachedTool);
      currentRegistrations.push(reg);
      changed = true;
    }
  }

  if (changed) {
    server.sendToolListChanged();
    console.error(
      `${proxy.name} tools refreshed: +${added.length} added, -${removed.length} removed`
    );
  }

  return currentRegistrations;
}
