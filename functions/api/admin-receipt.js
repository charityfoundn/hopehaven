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

    if (!await crypto.subtle.verify(
      "HMAC",
      key,
      signature,
      new TextEncoder().encode(parts[0])
    )) return false;

    const payload = JSON.parse(decodeBase64Url(parts[0]));

    return payload.role === "admin" &&
      Number.isInteger(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export async function onRequestGet({ request, env }) {
  if (!await verifyAdmin(request, env.ADMIN_SESSION_SECRET)) {
    return json({ success: false, message: "Admin login required." }, 401);
  }

  if (!env.DB || !env.RECEIPTS) {
    return json({ success: false, message: "Storage unavailable." }, 500);
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const index = Number(url.searchParams.get("index"));

  if (
    !id ||
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !Number.isSafeInteger(index) ||
    index < 0
  ) {
    return json({ success: false, message: "Invalid receipt request." }, 400);
  }

  try {
    const submission = await env.DB.prepare(
      "SELECT receipt_key FROM submissions WHERE id = ?"
    ).bind(id).first();

    if (!submission || !submission.receipt_key) {
      return json({ success: false, message: "Receipt not found." }, 404);
    }

    let keys;

    try {
      const parsed = JSON.parse(submission.receipt_key);
      keys = Array.isArray(parsed) ? parsed : [submission.receipt_key];
    } catch {
      keys = [submission.receipt_key];
    }

    if (index >= keys.length) {
      return json({ success: false, message: "Receipt not found." }, 404);
    }

    const key = keys[index];

    if (
      typeof key !== "string" ||
      !key.startsWith(`receipts/${id}/`)
    ) {
      return json({ success: false, message: "Invalid receipt reference." }, 400);
    }

    const object = await env.RECEIPTS.get(key);

    if (!object) {
      return json({ success: false, message: "Receipt file not found." }, 404);
    }

    const contentType = object.httpMetadata?.contentType || "application/octet-stream";

    if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
      return json({ success: false, message: "Unsupported receipt format." }, 415);
    }

    return new Response(object.body, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline"
      }
    });
  } catch {
    return json({ success: false, message: "Could not open receipt." }, 500);
  }
}
