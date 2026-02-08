import type { IncomingMessage } from "node:http";
import type { Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export type AuthChecker = (req: IncomingMessage) => boolean | Promise<boolean>;

/**
 * Create Express app that handles MCP Streamable HTTP with optional API key auth.
 * Each request gets a new stateless transport (stateless mode).
 */
export function createMcpHttpApp(
  getServer: () => McpServer,
  options?: { requireApiKey?: boolean; apiKey?: string }
) {
  const app = createMcpExpressApp({ host: "0.0.0.0" });

  const checkAuth: AuthChecker =
    options?.requireApiKey && options?.apiKey
      ? (req) => {
          const auth = req.headers.authorization;
          if (!auth || !auth.startsWith("Bearer ")) return false;
          const token = auth.slice(7);
          return token === options.apiKey;
        }
      : () => true;

  app.post("/mcp", async (req: Request, res: Response) => {
    if (!(await checkAuth(req as IncomingMessage))) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized" },
        id: null,
      });
      return;
    }
    const server = getServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("MCP request error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    } finally {
      res.on("close", () => {
        transport.close();
        server.close();
      });
    }
  });

  app.get("/mcp", (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed" },
      id: null,
    });
  });

  return app;
}
