import { google } from "googleapis";
import { createServer } from "node:http";
import { readFile, writeFile, chmod } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

async function authenticate() {
  const credentials = JSON.parse(
    await readFile(path.join(ROOT, "credentials.json"), "utf8"),
  );

  const config = credentials.installed ?? credentials.web;

  if (!config) {
    throw new Error("Invalid Google OAuth credentials");
  }

  const redirectUri = "http://localhost:3000/oauth2callback";

  const oauth2Client = new google.auth.OAuth2(
    config.client_id,
    config.client_secret,
    redirectUri,
  );

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/gmail.compose",
      "https://www.googleapis.com/auth/gmail.modify",
    ],
  });

  console.log("Open this URL in your browser:");
  console.log(authUrl);

  await new Promise<void>((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url!, redirectUri);
        const code = url.searchParams.get("code");

        if (url.pathname !== "/oauth2callback" || !code) {
          res.writeHead(400);
          res.end("Authorization code missing.");
          return;
        }

        const { tokens } = await oauth2Client.getToken(code);

        await writeFile(
          path.join(ROOT, "token.json"),
          JSON.stringify(tokens, null, 2),
          { mode: 0o600 },
        );

        await chmod(path.join(ROOT, "token.json"), 0o600);

        res.end("Gmail authorization successful. You can close this window.");
        server.close();
        resolve();
      } catch (error) {
        res.writeHead(500);
        res.end("Authentication failed.");
        server.close();
        reject(error);
      }
    });

    server.listen(3000, "127.0.0.1");
  });

  console.log("Gmail authorization completed.");
}

authenticate().catch(console.error);
