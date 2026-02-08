import "dotenv/config";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createMcpHttpApp } from "./transport.js";
import * as gmail from "./gmail.js";
import * as outlook from "./outlook.js";
import * as mercadona from "./mercadona.js";

function createServer(): McpServer {
  const server = new McpServer(
    {
      name: "mcp-personal",
      version: "1.0.0",
    },
    { capabilities: { logging: {} } }
  );

  server.registerTool(
    "echo",
    {
      description: "Echo back the input message (test tool)",
      inputSchema: {
        message: z.string().describe("Message to echo back"),
      },
    },
    async ({ message }) => {
      return {
        content: [{ type: "text", text: `Echo: ${message}` }],
      };
    }
  );

  server.registerTool(
    "gmail_list",
    {
      description: "List Gmail messages in the user's mailbox",
      inputSchema: {
        maxResults: z.number().optional().describe("Max messages to return (default 20, max 500)"),
        labelIds: z.array(z.string()).optional().describe("Filter by label IDs (e.g. INBOX, UNREAD)"),
        q: z.string().optional().describe("Gmail search query (e.g. is:unread from:user@example.com)"),
      },
    },
    async (args) => {
      try {
        const { messages, nextPageToken } = await gmail.listMessages({
          maxResults: args.maxResults,
          labelIds: args.labelIds,
          q: args.q,
        });
        const summary = messages.map((m) => ({ id: m.id, threadId: m.threadId }));
        const text = JSON.stringify({ messages: summary, nextPageToken }, null, 2);
        return { content: [{ type: "text", text }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "gmail_get",
    {
      description: "Get a single Gmail message by ID",
      inputSchema: {
        id: z.string().describe("Gmail message ID"),
      },
    },
    async ({ id }) => {
      try {
        const msg = await gmail.getMessage(id);
        return { content: [{ type: "text", text: JSON.stringify(msg, null, 2) }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

    server.registerTool(
    "gmail_send",
    {
      description: "Send an email via Gmail",
      inputSchema: {
        to: z.string().describe("Recipient email address"),
        subject: z.string().describe("Email subject"),
        body: z.string().describe("Email body (plain text)"),
      },
    },
    async ({ to, subject, body }) => {
      try {
        const result = await gmail.sendMessage(to, subject, body);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "outlook_list",
    {
      description: "List Outlook messages in the user's mailbox",
      inputSchema: {
        maxResults: z.number().optional().describe("Max messages to return (default 20, max 1000)"),
        folder: z.string().optional().describe("Folder id or 'inbox' (default)"),
      },
    },
    async (args) => {
      try {
        const result = await outlook.listMessages({
          maxResults: args.maxResults,
          folder: args.folder,
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "outlook_get",
    {
      description: "Get a single Outlook message by ID",
      inputSchema: {
        id: z.string().describe("Outlook message ID"),
      },
    },
    async ({ id }) => {
      try {
        const msg = await outlook.getMessage(id);
        return { content: [{ type: "text", text: JSON.stringify(msg, null, 2) }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

    server.registerTool(
    "outlook_send",
    {
      description: "Send an email via Outlook",
      inputSchema: {
        to: z.string().describe("Recipient email address"),
        subject: z.string().describe("Email subject"),
        body: z.string().describe("Email body (plain text)"),
      },
    },
    async ({ to, subject, body }) => {
      try {
        const result = await outlook.sendMessage(to, subject, body);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "mercadona_search",
    {
      description:
        "Search Mercadona products by query. Returns product name, price (if available), and link. Experimental; site structure may change.",
      inputSchema: {
        query: z.string().describe("Search term (e.g. product name)"),
      },
    },
    async ({ query }) => {
      try {
        const products = await mercadona.searchProducts(query);
        return {
          content: [{ type: "text", text: JSON.stringify(products, null, 2) }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
      }
    }
  );

  return server;
}

const app = createMcpHttpApp(createServer, {
  requireApiKey: Boolean(process.env.MCP_API_KEY),
  apiKey: process.env.MCP_API_KEY,
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  console.log(`MCP server listening on http://0.0.0.0:${PORT}`);
  if (process.env.MCP_API_KEY) {
    console.log("API key authentication is enabled.");
  }
});
