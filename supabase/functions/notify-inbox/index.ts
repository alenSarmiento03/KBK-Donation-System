Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const webhookSecret = Deno.env.get("KBK_WEBHOOK_SECRET");
  const providedSecret = request.headers.get("x-kbk-webhook-secret");
  if (!webhookSecret || !providedSecret || providedSecret !== webhookSecret) {
    return new Response("Unauthorized", { status: 401 });
  }

  const apiKey = Deno.env.get("RESEND_API_KEY");
  const recipient = Deno.env.get("KBK_NOTIFICATION_EMAIL");
  const sender = Deno.env.get("KBK_NOTIFICATION_FROM");
  const inboxUrl = Deno.env.get("KBK_INBOX_URL") ?? "";
  let validInboxUrl = false;
  try {
    validInboxUrl = new URL(inboxUrl).protocol === "https:";
  } catch {
    // The notification needs a reachable, secure administrator inbox link.
  }
  if (!apiKey || !recipient || !sender || !validInboxUrl) {
    console.error("Inbox notification secrets are not configured.");
    return new Response("Inbox notification service is not configured", { status: 500 });
  }

  let payload: {
    type?: string;
    schema?: string;
    table?: string;
    record?: Record<string, unknown>;
  };
  try {
    payload = await request.json();
  } catch {
    return new Response("Invalid JSON payload", { status: 400 });
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return new Response("Invalid webhook payload", { status: 400 });
  }
  if (
    payload.type !== "INSERT" ||
    payload.schema !== "public" ||
    !["kbk_assistance_requests", "kbk_public_feedback_messages"].includes(payload.table ?? "")
  ) {
    return new Response("Ignored event");
  }

  const record = payload.record;
  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record) ||
    !/^[1-9][0-9]*$/.test(String(record.id ?? ""))
  ) {
    return new Response("Missing saved inbox record", { status: 400 });
  }

  const isAssistance = payload.table === "kbk_assistance_requests";
  const subject = isAssistance ? "New KBK assistance request" : "New KBK contact message";
  const text = [
    subject,
    "",
    "A new submission has been saved to the private KBK inbox.",
    "",
    ...(isAssistance
      ? [
          `LGU / requester: ${String(payload.record?.requester_name ?? "Not provided")}`,
          `Contact: ${String(payload.record?.contact ?? "Not provided")}`,
          `Assistance: ${String(payload.record?.assistance_type ?? "")}`,
          `Quantity: ${String(payload.record?.quantity ?? "Not provided")}`,
          `Description: ${String(payload.record?.description ?? "")}`,
          `Submitted: ${String(payload.record?.submitted_at ?? "")}`,
        ]
      : []),
    "Private notification for authorized administrators. Open the Requests page to review and respond.",
    inboxUrl,
  ]
    .filter(Boolean)
    .join("\n");

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `kbk-inbox-${payload.table}-${record.id}`,
      },
      body: JSON.stringify({ from: sender, to: [recipient], subject, text }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    console.error("Inbox notification provider could not be reached.");
    return new Response("Notification temporarily unavailable", { status: 503 });
  }

  if (!response.ok) {
    console.error(`Resend rejected inbox notification with status ${response.status}.`);
    return new Response("Unable to deliver notification", { status: 502 });
  }
  return new Response("Notification sent");
});
