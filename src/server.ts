import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { google } from "googleapis";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

async function createGmailClient() {
  const credentials = JSON.parse(
    await readFile(path.join(ROOT, "token.json"), "utf8"),
  );

  const oauthCredentials = JSON.parse(
    await readFile(path.join(ROOT, "credentials.json"), "utf8"),
  );

  const config = oauthCredentials.installed ?? oauthCredentials.web;

  const auth = new google.auth.OAuth2(
    config.client_id,
    config.client_secret,
    "http://localhost:3000/oauth2callback",
  );

  auth.setCredentials(credentials);

  return google.gmail({
    version: "v1",
    auth,
  });
}

function createRawEmail(to: string, subject: string, body: string) {
  const message = [
    `To: ${to}`,
    `Subject: ${subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "MIME-Version: 1.0",
    "",
    body,
  ].join("\r\n");

  return Buffer.from(message).toString("base64url");
}

const server = new McpServer({
  name: "gmail-mcp",
  version: "1.0.0",
});

// Send email
server.tool(
  "send_email",
  "Send an email using the connected Gmail account. Only send after the user explicitly confirms the recipient, subject and message.",
  {
    to: z.string().email(),
    subject: z.string().min(1),
    body: z.string().min(1),
  },
  async ({ to, subject, body }) => {
    try {
      const gmail = await createGmailClient();

      const raw = createRawEmail(to, subject, body);

      const response = await gmail.users.messages.send({
        userId: "me",
        requestBody: { raw },
      });

      return {
        content: [
          {
            type: "text",
            text: `Email sent successfully. Message ID: ${response.data.id}`,
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Failed to send email: ${
              error instanceof Error ? error.message : "Unknown error"
            }`,
          },
        ],
      };
    }
  },
);

// Create draft
server.tool(
  "create_draft",
  "Create an email draft in Gmail without sending it.",
  {
    to: z.string().email(),
    subject: z.string().min(1),
    body: z.string().min(1),
  },
  async ({ to, subject, body }) => {
    try {
      const gmail = await createGmailClient();

      const raw = createRawEmail(to, subject, body);

      const response = await gmail.users.drafts.create({
        userId: "me",
        requestBody: {
          message: { raw },
        },
      });

      return {
        content: [
          {
            type: "text",
            text: `Draft created successfully. Draft ID: ${response.data.id}`,
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Failed to create draft: ${
              error instanceof Error ? error.message : "Unknown error"
            }`,
          },
        ],
      };
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();

  await server.connect(transport);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
