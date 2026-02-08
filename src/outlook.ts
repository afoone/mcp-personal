import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PublicClientApplication,
  type ICachePlugin,
  type TokenCacheContext,
} from "@azure/msal-node";
import { Client } from "@microsoft/microsoft-graph-client";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const TOKENS_PATH =
  process.env.OUTLOOK_TOKENS_PATH ?? join(ROOT, "outlook-tokens.json");

const SCOPES = ["Mail.Read", "Mail.Send", "User.Read", "offline_access"];

function createFileCachePlugin(filePath: string): ICachePlugin {
  return {
    async beforeCacheAccess(cacheContext: TokenCacheContext): Promise<void> {
      if (!existsSync(filePath)) return;
      try {
        const data = await readFile(filePath, "utf8");
        if (data) cacheContext.tokenCache.deserialize(data);
      } catch {
        // ignore
      }
    },
    async afterCacheAccess(cacheContext: TokenCacheContext): Promise<void> {
      if (cacheContext.cacheHasChanged) {
        const data = cacheContext.tokenCache.serialize();
        await writeFile(filePath, data, "utf8");
      }
    },
  };
}

let cachedClient: Client | null = null;

async function getGraphClient(): Promise<Client> {
  if (cachedClient) return cachedClient;
  const clientId = process.env.AZURE_CLIENT_ID;
  const tenantId = process.env.AZURE_TENANT_ID ?? "common";
  if (!clientId) {
    throw new Error("Outlook: set AZURE_CLIENT_ID in .env");
  }
  if (!existsSync(TOKENS_PATH)) {
    throw new Error(
      "Outlook: run npm run outlook:auth to create outlook-tokens.json"
    );
  }
  const authority = `https://login.microsoftonline.com/${tenantId}`;
  const pca = new PublicClientApplication({
    auth: { clientId, authority },
    cache: { cachePlugin: createFileCachePlugin(TOKENS_PATH) },
  });
  const accounts = await pca.getAllAccounts();
  if (!accounts.length) {
    throw new Error(
      "Outlook: no account in cache; run npm run outlook:auth"
    );
  }
  const account = accounts[0];

  const authProvider = (done: (err: unknown, token: string | null) => void) => {
    pca
      .acquireTokenSilent({ account, scopes: SCOPES })
      .then((result) => done(null, result?.accessToken ?? null))
      .catch((err) => done(err, null));
  };

  cachedClient = Client.init({ authProvider });
  return cachedClient;
}

export interface ListMessagesOptions {
  maxResults?: number;
  folder?: string;
}

export async function listMessages(options: ListMessagesOptions = {}) {
  const client = await getGraphClient();
  const top = Math.min(options.maxResults ?? 20, 1000);
  const folder = options.folder ?? "inbox";
  const path =
    folder === "inbox"
      ? "/me/mailFolders/inbox/messages"
      : `/me/mailFolders/${folder}/messages`;
  const res = await client
    .api(path)
    .top(top)
    .select("id,subject,from,receivedDateTime,isRead")
    .get();
  const messages = (res.value ?? []) as Array<{
    id: string;
    subject?: string;
    from?: { emailAddress?: { address?: string } };
    receivedDateTime?: string;
    isRead?: boolean;
  }>;
  return {
    messages: messages.map((m) => ({
      id: m.id,
      subject: m.subject,
      from: m.from?.emailAddress?.address,
      receivedDateTime: m.receivedDateTime,
      isRead: m.isRead,
    })),
    nextLink: (res as { "@odata.nextLink"?: string })["@odata.nextLink"],
  };
}

export async function getMessage(id: string) {
  const client = await getGraphClient();
  const msg = (await client
    .api(`/me/messages/${id}`)
    .select("id,subject,from,toRecipients,receivedDateTime,body")
    .get()) as {
    id: string;
    subject?: string;
    from?: { emailAddress?: { address?: string; name?: string } };
    toRecipients?: Array<{ emailAddress?: { address?: string } }>;
    receivedDateTime?: string;
    body?: { content?: string; contentType?: string };
  };
  const body = msg.body?.content ?? "";
  return {
    id: msg.id,
    subject: msg.subject,
    from: msg.from?.emailAddress?.address,
    to: msg.toRecipients?.map((r) => r.emailAddress?.address).filter(Boolean),
    receivedDateTime: msg.receivedDateTime,
    bodyPreview: body.slice(0, 2000),
  };
}

export async function sendMessage(to: string, subject: string, body: string) {
  const client = await getGraphClient();
  await client.api("/me/sendMail").post({
    message: {
      subject,
      body: { contentType: "Text", content: body },
      toRecipients: [{ emailAddress: { address: to } }],
    },
  });
  return { sent: true };
}
