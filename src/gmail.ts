import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OAuth2Client } from "google-auth-library";
import { google } from "googleapis";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const TOKENS_PATH = process.env.GMAIL_TOKENS_PATH ?? join(ROOT, "gmail-tokens.json");

let cachedClient: OAuth2Client | null = null;

async function getAuthClient(): Promise<OAuth2Client> {
  if (cachedClient) return cachedClient;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Gmail: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env");
  }
  const client = new OAuth2Client(clientId, clientSecret);
  if (!existsSync(TOKENS_PATH)) {
    throw new Error(
      "Gmail: run npm run gmail:auth to create gmail-tokens.json"
    );
  }
  const content = await readFile(TOKENS_PATH, "utf8");
  const tokens = JSON.parse(content);
  client.setCredentials(tokens);
  cachedClient = client;
  return client;
}

function base64UrlEncode(str: string): string {
  return Buffer.from(str, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export interface ListMessagesOptions {
  maxResults?: number;
  labelIds?: string[];
  q?: string;
  pageToken?: string;
}

export async function listMessages(options: ListMessagesOptions = {}) {
  const auth = await getAuthClient();
  const gmail = google.gmail({ version: "v1", auth });
  const res = await gmail.users.messages.list({
    userId: "me",
    maxResults: Math.min(options.maxResults ?? 20, 500),
    labelIds: options.labelIds,
    q: options.q,
    pageToken: options.pageToken,
  });
  const messages = res.data.messages ?? [];
  const nextPageToken = res.data.nextPageToken ?? undefined;
  return { messages, nextPageToken };
}

export async function getMessage(id: string) {
  const auth = await getAuthClient();
  const gmail = google.gmail({ version: "v1", auth });
  const res = await gmail.users.messages.get({
    userId: "me",
    id,
    format: "full",
  });
  const msg = res.data;
  const headers = (msg.payload?.headers ?? []) as { name: string; value: string }[];
  const getHeader = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
  const subject = getHeader("Subject");
  const from = getHeader("From");
  const to = getHeader("To");
  const date = getHeader("Date");
  let snippet = msg.snippet ?? "";
  if (msg.payload?.body?.data) {
    snippet = Buffer.from(msg.payload.body.data, "base64url").toString("utf8");
  } else if (msg.payload?.parts?.[0]?.body?.data) {
    snippet = Buffer.from(msg.payload.parts[0].body.data, "base64url").toString("utf8");
  }
  return {
    id: msg.id,
    threadId: msg.threadId,
    labelIds: msg.labelIds,
    subject,
    from,
    to,
    date,
    snippet: snippet.slice(0, 2000),
  };
}

export async function sendMessage(to: string, subject: string, body: string) {
  const auth = await getAuthClient();
  const gmail = google.gmail({ version: "v1", auth });
  const raw = [
    `To: ${to}`,
    `Subject: ${subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    body,
  ].join("\r\n");
  const encoded = base64UrlEncode(raw);
  const res = await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw: encoded },
  });
  return { id: res.data.id, threadId: res.data.threadId };
}
