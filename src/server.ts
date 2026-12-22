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

const attachmentSchema = z.array(z.object({
  path: z.string().min(1).describe("Absolute or repository-relative path to the file to attach"),
  filename: z.string().min(1).optional().describe("Name shown to the recipient; defaults to the file's name"),
  contentType: z.string().min(1).optional().describe("MIME type; inferred from the filename when omitted"),
})).optional();

function encodeHeader(value: string) {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function safeHeader(value: string) {
  if (/[\r\n]/.test(value)) throw new Error("Email headers cannot contain newlines");
  return value;
}

function decodeBase64Url(value: string): string {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function extractMessageBody(payload: any): string {
  if (payload?.body?.data && (!payload.mimeType || payload.mimeType === "text/plain")) {
    return decodeBase64Url(payload.body.data);
  }
  const parts = payload?.parts ?? [];
  for (const part of parts) {
    const body = extractMessageBody(part);
    if (body) return body;
  }
  return "";
}

function headerValue(headers: any[] | undefined, name: string): string {
  return headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
}

function messageSummary(message: any) {
  const headers = message.payload?.headers;
  return {
    id: message.id,
    threadId: message.threadId,
    from: headerValue(headers, "From"),
    to: headerValue(headers, "To"),
    subject: headerValue(headers, "Subject"),
    date: headerValue(headers, "Date"),
    snippet: message.snippet ?? "",
  };
}

async function listMessages(query: string | undefined, maxResults: number) {
  const gmail = await createGmailClient();
  const listed = await gmail.users.messages.list({ userId: "me", q: query, maxResults });
  const messages = await Promise.all((listed.data.messages ?? []).map(async ({ id }) => {
    if (!id) return null;
    const result = await gmail.users.messages.get({ userId: "me", id, format: "full" });
    return messageSummary(result.data);
  }));
  return messages.filter(Boolean);
}

const listInput = {
  maxResults: z.number().int().min(1).max(100).default(20).describe("Maximum number of messages to return (1–100)"),
};

const server = new McpServer({
  name: "gmail-mcp",
  version: "1.0.0",
});

server.tool(
  "list_emails",
  "List recent Gmail messages, with sender, subject, date, snippet, and message ID.",
  listInput,
  async ({ maxResults }) => {
    try {
      const messages = await listMessages(undefined, maxResults);
      return { content: [{ type: "text", text: JSON.stringify(messages, null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: `Failed to list emails: ${error instanceof Error ? error.message : "Unknown error"}` }] };
    }
  },
);

server.tool(
  "search_emails",
  "Search Gmail using Gmail search syntax (for example from:alice@example.com, subject:invoice, or newer_than:7d).",
  { query: z.string().min(1), ...listInput },
  async ({ query, maxResults }) => {
    try {
      const messages = await listMessages(query, maxResults);
      return { content: [{ type: "text", text: JSON.stringify(messages, null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: `Failed to search emails: ${error instanceof Error ? error.message : "Unknown error"}` }] };
    }
  },
);

server.tool(
  "read_email",
  "Read a Gmail message by its message ID, including headers and plain-text body.",
  { messageId: z.string().min(1) },
  async ({ messageId }) => {
    try {
      const gmail = await createGmailClient();
      const result = await gmail.users.messages.get({ userId: "me", id: messageId, format: "full" });
      const message = result.data;
      const headers = message.payload?.headers;
      const output = {
        id: message.id,
        threadId: message.threadId,
        from: headerValue(headers, "From"),
        to: headerValue(headers, "To"),
        cc: headerValue(headers, "Cc"),
        subject: headerValue(headers, "Subject"),
        date: headerValue(headers, "Date"),
        snippet: message.snippet ?? "",
        body: extractMessageBody(message.payload),
      };
      return { content: [{ type: "text", text: JSON.stringify(output, null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: `Failed to read email: ${error instanceof Error ? error.message : "Unknown error"}` }] };
    }
  },
);

server.tool(
  "delete_email",
  "Move a Gmail message to Trash. Use only after the user explicitly confirms which message to delete; this action is reversible from Gmail Trash until it is permanently deleted there.",
  { messageId: z.string().min(1) },
  async ({ messageId }) => {
    try {
      const gmail = await createGmailClient();
      await gmail.users.messages.trash({ userId: "me", id: messageId });
      return { content: [{ type: "text", text: `Email moved to Trash. Message ID: ${messageId}` }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: `Failed to delete email: ${error instanceof Error ? error.message : "Unknown error"}` }] };
    }
  },
);

async function createRawEmail(
  to: string,
  subject: string,
  body: string,
  attachments: { path: string; filename?: string; contentType?: string }[] = [],
) {
  const headers = [
    `To: ${safeHeader(to)}`,
    `Subject: ${encodeHeader(safeHeader(subject))}`,
    "MIME-Version: 1.0",
  ];
  let message: string;

  if (attachments.length === 0) {
    message = [...headers, "Content-Type: text/plain; charset=utf-8", "", body].join("\r\n");
  } else {
    const boundary = `gmail-mcp-${crypto.randomUUID()}`;
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    const parts = [
      `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(body, "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n").trimEnd()}`,
    ];
    for (const attachment of attachments) {
      const filename = safeHeader(attachment.filename ?? path.basename(attachment.path));
      const data = await readFile(path.isAbsolute(attachment.path) ? attachment.path : path.resolve(attachment.path));
      const contentType = safeHeader(attachment.contentType ?? "application/octet-stream");
      const encoded = data.toString("base64").replace(/.{1,76}/g, "$&\r\n").trimEnd();
      parts.push(`--${boundary}\r\nContent-Type: ${contentType}; name="${filename.replace(/["\\]/g, "\\$&")}"\r\nContent-Disposition: attachment; filename="${filename.replace(/["\\]/g, "\\$&")}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${encoded}`);
    }
    parts.push(`--${boundary}--`);
    message = `${headers.join("\r\n")}\r\n\r\n${parts.join("\r\n")}`;
  }

  return Buffer.from(message).toString("base64url");
}

// Send email
server.tool(
  "send_email",
  "Send an email using the connected Gmail account. Only send after the user explicitly confirms the recipient, subject and message.",
  {
    to: z.string().email(),
    subject: z.string().min(1),
    body: z.string().min(1),
    attachments: attachmentSchema,
  },
  async ({ to, subject, body, attachments }) => {
    try {
      const gmail = await createGmailClient();

      const raw = await createRawEmail(to, subject, body, attachments);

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
    attachments: attachmentSchema,
  },
  async ({ to, subject, body, attachments }) => {
    try {
      const gmail = await createGmailClient();

      const raw = await createRawEmail(to, subject, body, attachments);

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
