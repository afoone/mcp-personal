import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PublicClientApplication,
  type ICachePlugin,
  type TokenCacheContext,
} from "@azure/msal-node";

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

async function main() {
  const clientId = process.env.AZURE_CLIENT_ID;
  const tenantId = process.env.AZURE_TENANT_ID ?? "common";

  if (!clientId) {
    console.error("Set AZURE_CLIENT_ID in .env");
    process.exit(1);
  }

  const authority = `https://login.microsoftonline.com/${tenantId}`;
  const pca = new PublicClientApplication({
    auth: { clientId, authority },
    cache: { cachePlugin: createFileCachePlugin(TOKENS_PATH) },
  });

  console.log("Initiating device code flow. Follow the steps below.\n");

  const result = await pca.acquireTokenByDeviceCode({
    scopes: SCOPES,
    deviceCodeCallback: (response) => {
      console.log(response.message);
    },
  });

  if (!result) {
    console.error("Failed to acquire token.");
    process.exit(1);
  }

  console.log("\nTokens saved to", TOKENS_PATH);
}

try {
  await main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
