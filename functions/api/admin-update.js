function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
}

async function verifyAdmin(request, secret) {
  try {
    const cookies = request.headers.get("Cookie") || "";
    const match = cookies.match(/(?:^|;\s*)hh_admin_session=([^;]+)/);

    if (!match || !secret) return false;

    const parts = match[1].split(".");
    if (parts.length !== 2) return false;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const signature = Uint8Array.from(
      decodeBase64Url(parts[1]),
      char => char.charCodeAt(0)
    );

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature,
      new TextEncoder().encode(parts[0])
    );

    if (!valid) return false;

    const payload = JSON.parse(decodeBase64Url(parts[0]));

    return payload.role === "admin" &&
      Number.isInteger(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export async function onRequestPost({ request, env }) {
  if (!await verifyAdmin(request, env.ADMIN_SESSION_SECRET)) {
    return json({ success: false, message: "Admin login required." }, 401);
  }

  const origin = request.headers.get("Origin");

  if (origin && origin !== new URL(request.url).origin) {
    return json({ success: false, message: "Request not allowed." }, 403);
  }

  if (!env.DB) {
    return json({ success: false, message: "Database unavailable." }, 500);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "Invalid request." }, 400);
  }

  const { id, status, adminNotes } = body;

  if (
    typeof id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(id)
  ) {
    return json({ success: false, message: "Invalid enquiry reference." }, 400);
  }

  if (!["pending", "approved", "rejected"].includes(status)) {
    return json({ success: false, message: "Invalid status." }, 400);
  }

  if (
    typeof adminNotes !== "string" ||
    adminNotes.length > 2000
  ) {
    return json({ success: false, message: "Notes must be 2,000 characters or fewer." }, 400);
  }

  try {
    const result = await env.DB.prepare(`
      UPDATE submissions
      SET status = ?, admin_notes = ?
      WHERE id = ?
    `).bind(status, adminNotes.trim(), id).run();

    if (!result.meta?.changes) {
      return json({ success: false, message: "Enquiry not found." }, 404);
    }

    return json({
      success: true,
      message: "Enquiry updated successfully."
    });
  } catch {
    return json({ success: false, message: "Could not update enquiry." }, 500);
  }
}
