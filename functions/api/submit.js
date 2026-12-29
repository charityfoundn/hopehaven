
export async function onRequestPost({ request, env }) {
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" }
    });

  let receiptKey;

  try {
    if (!env.DB || !env.RECEIPTS) {
      return json({ error: "Storage is not configured." }, 500);
    }

    const form = await request.formData();

    const donorName = String(form.get("donor_name") || "").trim();
    const donorEmail = String(form.get("donor_email") || "").trim();
    const brand = String(form.get("gift_card_brand") || "").trim();
    const currency = String(form.get("currency") || "USD").trim();
    const amount = Number(form.get("amount"));
    const receipt = form.get("receipt");

    if (!donorName || donorName.length > 100) {
      return json({ error: "Enter a valid name." }, 400);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(donorEmail)) {
      return json({ error: "Enter a valid email address." }, 400);
    }

    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      return json({ error: "Invalid contribution amount." }, 400);
    }

    if (!brand || brand.length > 80 || currency !== "USD") {
      return json({ error: "Invalid contribution details." }, 400);
    }

    if (!(receipt instanceof File) || receipt.size === 0 || receipt.size > 5 * 1024 * 1024) {
      return json({ error: "Upload a receipt image up to 5 MB." }, 400);
    }

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(receipt.type)) {
      return json({ error: "Only JPG, PNG and WebP images are accepted." }, 400);
    }

    const bytes = await receipt.arrayBuffer();
    const data = new Uint8Array(bytes);

    const isJpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
    const isPng = data[0] === 0x89 && data[1] === 0x50 &&
      data[2] === 0x4e && data[3] === 0x47;
    const isWebp = data[0] === 0x52 && data[1] === 0x49 &&
      data[2] === 0x46 && data[3] === 0x46 &&
      data[8] === 0x57 && data[9] === 0x45 &&
      data[10] === 0x42 && data[11] === 0x50;

    if (!isJpeg && !isPng && !isWebp) {
      return json({ error: "The uploaded file is not a valid image." }, 400);
    }

    const id = crypto.randomUUID();
    receiptKey = `receipts/${id}`;

    await env.RECEIPTS.put(receiptKey, bytes, {
      httpMetadata: { contentType: receipt.type }
    });

    await env.DB.prepare(`
      INSERT INTO submissions
      (id, donor_name, donor_email, amount, currency,
       gift_card_brand, receipt_key, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `).bind(
      id,
      donorName,
      donorEmail,
      amount,
      currency,
      brand,
      receiptKey
    ).run();

    return json({
      success: true,
      message: "Your contribution enquiry has been submitted.",
      reference: id
    }, 201);

  } catch (error) {
    if (receiptKey && env.RECEIPTS) {
      await env.RECEIPTS.delete(receiptKey).catch(() => {});
    }

    return json({ error: "Submission failed. Please try again." }, 500);
  }
}
