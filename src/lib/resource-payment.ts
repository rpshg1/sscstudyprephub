export interface ResourcePaymentFields {
  paymentUrl: string | null;
  priceInr: number | null;
}

/**
 * Extracts public direct-purchase fields stored inside `seoMetadataJson`
 * so `paymentUrl` and `priceInr` work identically across SQLite and live
 * PostgreSQL databases without requiring separate schema column migrations.
 */
export function extractPaymentFields(
  seoMetadataJson: string | null | undefined
): ResourcePaymentFields {
  if (!seoMetadataJson) {
    return { paymentUrl: null, priceInr: null };
  }
  try {
    const parsed = JSON.parse(seoMetadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { paymentUrl: null, priceInr: null };
    }
    const record = parsed as Record<string, unknown>;
    const rawUrl = record.paymentUrl;
    const paymentUrl =
      typeof rawUrl === "string" && rawUrl.trim().length > 0
        ? rawUrl.trim()
        : null;

    const rawPrice = record.priceInr;
    const priceNum =
      typeof rawPrice === "number"
        ? rawPrice
        : typeof rawPrice === "string" && rawPrice.trim() !== ""
          ? Number(rawPrice)
          : NaN;
    const priceInr =
      Number.isFinite(priceNum) && priceNum >= 0 ? Math.round(priceNum) : null;

    return { paymentUrl, priceInr };
  } catch {
    return { paymentUrl: null, priceInr: null };
  }
}

/**
 * Merges `paymentUrl` and `priceInr` updates into an existing `seoMetadataJson`
 * string while preserving existing SEO metadata properties.
 */
export function mergePaymentIntoSeoMetadataJson(
  existingSeoJson: string | null | undefined,
  updates: {
    paymentUrl?: string | null;
    priceInr?: number | null;
  }
): string | null {
  let base: Record<string, unknown> = {};
  if (existingSeoJson) {
    try {
      const parsed = JSON.parse(existingSeoJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      base = {};
    }
  }

  if (updates.paymentUrl !== undefined) {
    if (updates.paymentUrl && updates.paymentUrl.trim()) {
      base.paymentUrl = updates.paymentUrl.trim();
    } else {
      delete base.paymentUrl;
    }
  }

  if (updates.priceInr !== undefined) {
    if (
      updates.priceInr !== null &&
      Number.isFinite(updates.priceInr) &&
      updates.priceInr >= 0
    ) {
      base.priceInr = Math.round(updates.priceInr);
    } else {
      delete base.priceInr;
    }
  }

  return Object.keys(base).length > 0 ? JSON.stringify(base) : null;
}
