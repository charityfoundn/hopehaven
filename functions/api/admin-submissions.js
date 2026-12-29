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
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return atob(padded);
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

export async function onRequestGet({ request, env }) {
  if (!await verifyAdmin(request, env.ADMIN_SESSION_SECRET)) {
    return json({ success: false, message: "Admin login required." }, 401);
  }

  if (!env.DB) {
    return json({ success: false, message: "Database unavailable." }, 500);
  }

  try {
    const result = await env.DB.prepare(`
      SELECT
        id,
        donor_name,
        donor_email,
        amount,
        currency,
        gift_card_brand,
        receipt_key,
        status,
        admin_notes,
        created_at
      FROM submissions
      ORDER BY created_at DESC
    `).all();

    const submissions = (result.results || []).map(row => {
      let receiptCount = 0;

      if (row.receipt_key) {
        try {
          const parsed = JSON.parse(row.receipt_key);
          receiptCount = Array.isArray(parsed) ? parsed.length : 1;
        } catch {
          receiptCount = 1;
        }
      }

      return {
        id: row.id,
        donorName: row.donor_name,
        donorEmail: row.donor_email,
        amount: row.amount,
        currency: row.currency,
        giftCardBrand: row.gift_card_brand,
        receiptCount,
        status: row.status,
        adminNotes: row.admin_notes,
        createdAt: row.created_at
      };
    });

    return json({
      success: true,
      total: submissions.length,
      submissions
    });
  } catch {
    return json({
      success: false,
      message: "Could not retrieve enquiries."
    }, 500);
  }
}
