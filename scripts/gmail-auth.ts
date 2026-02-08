import "dotenv/config";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { parse as parseUrl, fileURLToPath } from "node:url";
import { OAuth2Client } from "google-auth-library";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const TOKENS_PATH = process.env.GMAIL_TOKENS_PATH ?? join(ROOT, "gmail-tokens.json");
const REDIRECT_PORT = Number(process.env.GOOGLE_REDIRECT_PORT) || 3333;
const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.modify",
];

async function main() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ?? `http://localhost:${REDIRECT_PORT}/oauth2callback`;

  if (!clientId || !clientSecret) {
    console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env");
    process.exit(1);
  }

  const oauth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);

  // If we have existing tokens, try to refresh
  if (existsSync(TOKENS_PATH)) {
    try {
      const content = await new Promise<string>((res, rej) => {
        const chunks: Buffer[] = [];
        createReadStream(TOKENS_PATH)
          .on("data", (chunk) => chunks.push(chunk))
          .on("end", () => res(Buffer.concat(chunks).toString("utf8")))
          .on("error", rej);
      });
      const tokens = JSON.parse(content);
      oauth2Client.setCredentials(tokens);
      await oauth2Client.getAccessToken();
      console.log("Existing tokens are still valid. No need to re-auth.");
      return;
    } catch {
      // Fall through to new auth
    }
  }

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const { pathname, query } = parseUrl(req.url ?? "", true);
      if (pathname !== "/oauth2callback") {
        res.writeHead(404).end();
        return;
      }
      const code = query.code as string;
      if (!code) {
        res.writeHead(400).end("Missing code in callback");
        reject(new Error("Missing code"));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        "<html><body><p>Authorization successful. You can close this tab and return to the terminal.</p></body></html>"
      );
      resolve(code);
      server.close();
    });
    server.listen(REDIRECT_PORT, "127.0.0.1", () => {
      console.log("\n1. Open this URL in your browser:\n");
      console.log(authUrl);
      console.log("\n2. After authorizing, you will be redirected to localhost.");
      console.log("3. The script will save tokens to", TOKENS_PATH, "\n");
    });
    server.on("error", reject);
  });

  const { tokens } = await oauth2Client.getToken(code);
  await new Promise<void>((res, rej) => {
    const out = createWriteStream(TOKENS_PATH);
    out.write(JSON.stringify(tokens, null, 2));
    out.end();
    out.on("finish", res);
    out.on("error", rej);
  });
  console.log("Tokens saved to", TOKENS_PATH);
}

try {
  await main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
