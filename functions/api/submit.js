export async function onRequestPost({ request, env }) {
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" }
    });

  const uploadedKeys = [];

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
    const receipts = form.getAll("receipts").filter(
      (item) => item instanceof File && item.size > 0
    );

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
    if (receipts.length === 0) {
      return json({ error: "Upload at least one purchase receipt image." }, 400);
    }

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    const prepared = [];

    for (const receipt of receipts) {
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
        return json({ error: "One uploaded file is not a valid image." }, 400);
      }
      prepared.push({ bytes, type: receipt.type });
    }

    const id = crypto.randomUUID();
    const receiptKeys = [];

    for (let i = 0; i < prepared.length; i++) {
      const key = `receipts/${id}/${i + 1}`;
      await env.RECEIPTS.put(key, prepared[i].bytes, {
        httpMetadata: { contentType: prepared[i].type }
      });
      uploadedKeys.push(key);
      receiptKeys.push(key);
    }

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
      JSON.stringify(receiptKeys)
    ).run();

    return json({
      success: true,
      message: "Your contribution enquiry has been submitted.",
      reference: id,
      receiptCount: receiptKeys.length
    }, 201);
  } catch (error) {
    for (const key of uploadedKeys) {
      await env.RECEIPTS.delete(key).catch(() => {});
    }
    return json({ error: "Submission failed. Please try again." }, 500);
  }
}
