function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function signToken(payload, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const data = base64url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(data)
  );

  return data + "." + base64url(new Uint8Array(signature));
}

function safeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);

  let difference = x.length ^ y.length;
  const length = Math.max(x.length, y.length);

  for (let i = 0; i < length; i++) {
    difference |= (x[i] || 0) ^ (y[i] || 0);
  }

  return difference === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) {
    return json({ success: false, message: "Admin security is not configured." }, 500);
  }

  const origin = request.headers.get("Origin");

  if (origin && origin !== new URL(request.url).origin) {
    return json({ success: false, message: "Request not allowed." }, 403);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "Invalid request." }, 400);
  }

  if (
    typeof body.password !== "string" ||
    body.password.length > 256 ||
    !safeEqual(body.password, env.ADMIN_PASSWORD)
  ) {
    return json({ success: false, message: "Incorrect admin password." }, 401);
  }

  const expiresAt = Math.floor(Date.now() / 1000) + 8 * 60 * 60;

  const token = await signToken(
    { role: "admin", exp: expiresAt },
    env.ADMIN_SESSION_SECRET
  );

  return json(
    { success: true, message: "Admin login successful." },
    200,
    {
      "Set-Cookie":
        `hh_admin_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=28800`
    }
  );
}
