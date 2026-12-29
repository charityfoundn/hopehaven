function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

function base64urlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return atob(padded);
}

async function verifyToken(token, secret) {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const encoder = new TextEncoder();

    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const signature = Uint8Array.from(
      base64urlDecode(parts[1]),
      char => char.charCodeAt(0)
    );

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature,
      encoder.encode(parts[0])
    );

    if (!valid) return false;

    const payload = JSON.parse(base64urlDecode(parts[0]));

    return payload.role === "admin" &&
      Number.isInteger(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export async function onRequestGet({ request, env }) {
  if (!env.ADMIN_SESSION_SECRET) {
    return json({ authenticated: false }, 500);
  }

  const cookies = request.headers.get("Cookie") || "";
  const match = cookies.match(/(?:^|;\s*)hh_admin_session=([^;]+)/);

  if (!match) {
    return json({ authenticated: false }, 401);
  }

  const authenticated = await verifyToken(
    match[1],
    env.ADMIN_SESSION_SECRET
  );

  if (!authenticated) {
    return json({ authenticated: false }, 401);
  }

  return json({ authenticated: true });
}
