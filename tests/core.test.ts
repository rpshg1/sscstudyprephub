import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  hashPassword,
  verifyPassword,
  signHmacSha256,
  verifyHmacSha256,
} from "../src/lib/crypto";
import { evaluateResourceAccess, unlockResourceForUser, AccessError } from "../src/lib/access";
import { isDemoAdEnabled, verifyServerAdCallbackSignature } from "../src/lib/ads/adapter";
import { verifyRazorpayCheckoutSignature, verifyRazorpayWebhookSignature } from "../src/lib/razorpay";
import { fulfillRazorpayPurchase } from "../src/lib/payments";
import { validatePdfBuffer, resolveSafeStoragePath } from "../src/lib/storage";
import { PUBLIC_RESOURCE_SELECT } from "../src/lib/resources";
import { computeSamplePageLimit, inspectAndCreateSamplePdf, readThumbnailPayload } from "../src/lib/pdf-sample";
import { buildSamplePdfBuffer } from "../src/lib/pdf-generator";
import { parseHintsFromFilename, SeoBookMetadataSchema } from "../src/lib/metadata-enricher";
import { extractDriveFolderId, isRoadmapCandidate, isSyllabusCandidate } from "../src/lib/google-drive";
import {
  extractPaymentFields,
  mergePaymentIntoSeoMetadataJson,
} from "../src/lib/resource-payment";
import { classifyPyqPdf } from "../src/lib/pyq-classifier";
import { scoreResourceMatch, searchSiteQuickMatches } from "../src/lib/site-search";
import {
  generateItemListSchema,
  generateOrganizationSchema,
  generateSpeakableSchema,
  generateWebSiteSchema,
  getSiteBaseUrl,
} from "../src/lib/seo-schemas";

const prisma = new PrismaClient();

test("Password hashing and verification with scrypt", () => {
  const hash = hashPassword("SecureSSC#2026");
  assert.ok(hash.startsWith("scrypt:"));
  assert.equal(verifyPassword("SecureSSC#2026", hash), true);
  assert.equal(verifyPassword("WrongPassword", hash), false);
});

test("HMAC signing rejects tampered data", () => {
  const sig = signHmacSha256("order_123|pay_456", "test_secret_key_12345");
  assert.equal(verifyHmacSha256("order_123|pay_456", sig, "test_secret_key_12345"), true);
  assert.equal(verifyHmacSha256("order_123|pay_999", sig, "test_secret_key_12345"), false);
});

test("DEMO ad adapter is strictly blocked in production", () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevEnable = process.env.ENABLE_DEMO_AD_UNLOCK;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.ENABLE_DEMO_AD_UNLOCK = "true";
    assert.equal(isDemoAdEnabled(), false);

    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    process.env.ENABLE_DEMO_AD_UNLOCK = "true";
    assert.equal(isDemoAdEnabled(), true);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    process.env.ENABLE_DEMO_AD_UNLOCK = prevEnable;
  }
});

test("Server-side rewarded ad callback verifies HMAC and rejects stale timestamps", () => {
  const prevSecret = process.env.AD_PROVIDER_WEBHOOK_SECRET;
  process.env.AD_PROVIDER_WEBHOOK_SECRET = "ad-webhook-secret-xyz";
  try {
    const ts = String(Date.now());
    const sig = signHmacSha256(`sess_abc:ext_1:${ts}`, "ad-webhook-secret-xyz");
    assert.equal(
      verifyServerAdCallbackSignature({
        sessionToken: "sess_abc",
        externalRef: "ext_1",
        timestamp: ts,
        signature: sig,
      }),
      true
    );

    const staleTs = String(Date.now() - 20 * 60 * 1000);
    const staleSig = signHmacSha256(`sess_abc:ext_1:${staleTs}`, "ad-webhook-secret-xyz");
    assert.equal(
      verifyServerAdCallbackSignature({
        sessionToken: "sess_abc",
        externalRef: "ext_1",
        timestamp: staleTs,
        signature: staleSig,
      }),
      false
    );
  } finally {
    process.env.AD_PROVIDER_WEBHOOK_SECRET = prevSecret;
  }
});

test("Razorpay checkout and webhook signatures verify cleanly", () => {
  const prevSecret = process.env.RAZORPAY_KEY_SECRET;
  const prevWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret_123";
  process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_webhook_secret_456";

  try {
    const checkoutSig = crypto
      .createHmac("sha256", "rzp_test_secret_123")
      .update("order_A|pay_B")
      .digest("hex");
    assert.equal(
      verifyRazorpayCheckoutSignature({
        orderId: "order_A",
        paymentId: "pay_B",
        signature: checkoutSig,
      }),
      true
    );
    assert.equal(
      verifyRazorpayCheckoutSignature({
        orderId: "order_A",
        paymentId: "pay_TAMPERED",
        signature: checkoutSig,
      }),
      false
    );

    const rawBody = JSON.stringify({ event: "payment.captured" });
    const whSig = crypto
      .createHmac("sha256", "rzp_webhook_secret_456")
      .update(rawBody)
      .digest("hex");
    assert.equal(verifyRazorpayWebhookSignature(rawBody, whSig), true);
    assert.equal(verifyRazorpayWebhookSignature(rawBody, "deadbeef"), false);
  } finally {
    process.env.RAZORPAY_KEY_SECRET = prevSecret;
    process.env.RAZORPAY_WEBHOOK_SECRET = prevWebhookSecret;
  }
});

test("PDF upload signature check & path traversal prevention", () => {
  assert.doesNotThrow(() =>
    validatePdfBuffer(Buffer.from("%PDF-1.4\n1 0 obj\n%%EOF"), "notes.pdf")
  );
  assert.throws(
    () => validatePdfBuffer(Buffer.from("MZfake-exe-payload"), "malware.pdf"),
    /not a valid PDF/
  );
  assert.throws(
    () => validatePdfBuffer(Buffer.from("%PDF-1.4"), "script.exe"),
    /Only \.pdf files/
  );
  assert.throws(
    () => resolveSafeStoragePath("../../etc/passwd"),
    /traversal/
  );
});

test("Public resource select never exposes protected file URLs", () => {
  const keys = Object.keys(PUBLIC_RESOURCE_SELECT);
  assert.equal(keys.includes("protectedFileUrl"), false);
  assert.equal(keys.includes("storagePath"), false);
  assert.equal(keys.includes("adShortlinkUrl"), false);
  assert.equal(keys.includes("driveFileId"), false);
  assert.equal(keys.includes("sampleStoragePath"), false);
});

test("10-15 page sample PDF slicer & filename/Drive folder parser", async () => {
  assert.equal(computeSamplePageLimit(16), 15);
  assert.equal(computeSamplePageLimit(240), 15);
  assert.equal(computeSamplePageLimit(14), 10);
  assert.equal(computeSamplePageLimit(8), 8);

  const hints = parseHintsFromFilename(
    "Quantitative_Aptitude_5th_Edition_by_Rakesh_Yadav_2024.pdf"
  );
  assert.equal(hints.title, "Quantitative Aptitude");
  assert.equal(hints.author, "Rakesh Yadav");
  assert.equal(hints.edition, "5th Edition");
  assert.equal(hints.year, 2024);

  assert.equal(
    extractDriveFolderId("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr"),
    "1AbCdEfGhIjKlMnOpQr"
  );
  assert.equal(
    isRoadmapCandidate({ fileName: "SSC_CGL_90Days_Roadmap.pdf" }),
    true
  );
  assert.equal(
    isRoadmapCandidate({ fileName: "CHSL_Plan.pdf", fromRoadmapsFolder: true }),
    true
  );
  assert.equal(
    isRoadmapCandidate({ fileName: "Blackbook_Vocabulary_2026.pdf", title: "Blackbook" }),
    false
  );
  assert.equal(
    isSyllabusCandidate({ fileName: "SSC_CGL_Tier1_Tier2_Syllabus_2026.pdf" }),
    true
  );
  assert.equal(
    isSyllabusCandidate({ fileName: "CGL_Pattern.pdf", fromSyllabusFolder: true }),
    true
  );

  const validMeta = SeoBookMetadataSchema.parse({
    title: "Test Book",
    author: "Author",
    publisher: "",
    yearPublished: 0,
    language: "English",
    edition: "",
    totalPages: 16,
    isbn: "",
    difficulty: "intermediate",
    description: "Long enough description for validation check on book metadata.",
    shortDescription: "Short SEO line",
    genre: ["Competitive Exam Prep"],
    subject: ["Mathematics"],
    examRelevance: ["SSC CGL"],
    tags: ["ssc cgl math pdf"],
  });
  assert.equal(validMeta.isbn, "");

  const fullPdf = await buildSamplePdfBuffer({
    title: "Unit Test 16-Page Book",
    exam: "SSC CGL",
    subject: "Mathematics",
    authorSource: "QA",
    summary: "Sample 16 page test PDF.",
    sections: [{ heading: "Algebra", bullets: ["Rule 1", "Rule 2"] }],
  });
  const sliced = await inspectAndCreateSamplePdf(fullPdf, "unit-test-slice");
  assert.equal(sliced.totalPages, 16);
  assert.equal(sliced.samplePageCount, 15);
  assert.ok(sliced.extractedTextSnippet.includes("SSCSTUDYPREPHUB"));
  assert.equal(sliced.thumbnailUrl, "/api/thumbnails/unit-test-slice");
  const thumbPayload = await readThumbnailPayload("unit-test-slice");
  assert.ok(thumbPayload && thumbPayload.kind === "buffer");
  assert.equal(thumbPayload.contentType, "image/webp");
  assert.equal(thumbPayload.buffer.subarray(0, 4).toString("hex"), "52494646");
});

test("Access evaluation rules across FREE, AD_SUPPORTED, and PREMIUM", () => {
  assert.equal(
    evaluateResourceAccess({ accessType: "FREE", user: null, alreadyUnlocked: false })
      .canDownloadDirectly,
    true
  );
  assert.equal(
    evaluateResourceAccess({
      accessType: "AD_SUPPORTED",
      user: null,
      alreadyUnlocked: false,
    }).requiresAdUnlock,
    true
  );
  assert.equal(
    evaluateResourceAccess({
      accessType: "PREMIUM",
      user: { id: "u1", membershipTier: "FREE", bookCredits: 0 },
      alreadyUnlocked: false,
    }).requiresPaidMembership,
    true
  );
  assert.equal(
    evaluateResourceAccess({
      accessType: "PREMIUM",
      user: { id: "u1", membershipTier: "LIFETIME", bookCredits: 0 },
      alreadyUnlocked: false,
    }).canDownloadDirectly,
    true
  );
});

test("Transactional 10-Books Pass credit deduction, re-download, concurrency & idempotent Razorpay fulfillment", async () => {
  const testEmail = `qa_${Date.now()}@example.com`;
  const user = await prisma.user.create({
    data: {
      email: testEmail,
      name: "QA Aspirant",
      passwordHash: hashPassword("TestPass123"),
      role: "STUDENT",
      membershipTier: "FREE",
      bookCredits: 0,
    },
  });

  const anyCat = await prisma.category.findFirstOrThrow();
  const premiumResource = await prisma.resource.create({
    data: {
      slug: `qa-premium-${Date.now()}`,
      title: "QA Temporary Premium Resource",
      description: "Temporary resource for transactional credit testing.",
      examCategory: "SSC_CGL",
      resourceType: "BOOK",
      subject: "Mathematics",
      categoryId: anyCat.id,
      storageType: "EXTERNAL_URL",
      protectedFileUrl: "https://example.com/private/qa.pdf",
      accessType: "PREMIUM",
      isPublished: true,
    },
  });

  try {
    // 1. User with 0 credits cannot unlock premium resource
    await assert.rejects(
      () =>
        unlockResourceForUser({
          userId: user.id,
          resourceId: premiumResource.id,
          useCredit: true,
        }),
      (err: unknown) => err instanceof AccessError && err.code === "INSUFFICIENT_CREDITS"
    );

    // 2. Simulate verified ₹59 10-Books Pass order + idempotent webhook/callback
    const orderId = `order_qa_${Date.now()}`;
    await prisma.purchase.create({
      data: {
        userId: user.id,
        planType: "TEN_BOOKS",
        amountPaise: 5900,
        currency: "INR",
        status: "CREATED",
        razorpayOrderId: orderId,
        creditsGranted: 10,
      },
    });

    const firstFulfill = await fulfillRazorpayPurchase({
      razorpayOrderId: orderId,
      razorpayPaymentId: `pay_qa_${Date.now()}`,
      webhookEventId: `evt_${Date.now()}`,
    });
    assert.equal(firstFulfill.fulfilled, true);

    // Duplicate webhook / verify call must be idempotent and NOT add another 10 credits!
    const dupFulfill = await fulfillRazorpayPurchase({
      razorpayOrderId: orderId,
      razorpayPaymentId: `pay_qa_dup_${Date.now()}`,
    });
    assert.equal(dupFulfill.alreadyProcessed, true);

    const afterPurchase = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    assert.equal(afterPurchase.bookCredits, 10);
    assert.equal(afterPurchase.membershipTier, "TEN_BOOKS");

    // 3. Concurrent unlock requests for same resource must only deduct 1 credit total
    const results = await Promise.allSettled([
      unlockResourceForUser({
        userId: user.id,
        resourceId: premiumResource.id,
        useCredit: true,
      }),
      unlockResourceForUser({
        userId: user.id,
        resourceId: premiumResource.id,
        useCredit: true,
      }),
    ]);

    const afterConcurrent = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    assert.equal(afterConcurrent.bookCredits, 9);
    assert.ok(results.some((r) => r.status === "fulfilled"));

    // 4. Subsequent re-download of already unlocked resource deducts 0 credits
    const redownload = await unlockResourceForUser({
      userId: user.id,
      resourceId: premiumResource.id,
      useCredit: true,
    });
    assert.equal(redownload.creditDeducted, false);
    assert.equal(redownload.remainingCredits, 9);
    assert.ok(redownload.downloadUrl.startsWith("/api/download/"));
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.resource.delete({ where: { id: premiumResource.id } }).catch(() => {});
    await prisma.$disconnect();
  }
});

test("Payment link metadata extracts and merges cleanly into seoMetadataJson", () => {
  assert.deepEqual(extractPaymentFields(null), { paymentUrl: null, priceInr: null });

  const initialSeo = JSON.stringify({ title: "120 Rules", tags: ["grammar"] });
  const merged = mergePaymentIntoSeoMetadataJson(initialSeo, {
    paymentUrl: " https://rzp.io/l/120rules ",
    priceInr: 49,
  });
  assert.ok(merged);
  assert.deepEqual(extractPaymentFields(merged), {
    paymentUrl: "https://rzp.io/l/120rules",
    priceInr: 49,
  });
  const parsed = JSON.parse(merged);
  assert.equal(parsed.title, "120 Rules");
  assert.deepEqual(parsed.tags, ["grammar"]);

  const cleared = mergePaymentIntoSeoMetadataJson(merged, {
    paymentUrl: null,
    priceInr: null,
  });
  assert.deepEqual(extractPaymentFields(cleared), { paymentUrl: null, priceInr: null });
  assert.equal(JSON.parse(cleared!).title, "120 Rules");
});

test("PYQ Drive classifier categorizes exam, year, tier, shift, and subject accurately", () => {
  const cglT1 = classifyPyqPdf({
    fileName: "SSC_CGL_2024_Tier1_9th_Sept_2024_Shift_3.pdf",
    folderPath: "PYQS / SSC_CGL_Previou_10_Years_Papers_Bundle / 2024 / Tier 1",
  });
  assert.equal(cglT1.examCategory, "SSC_CGL");
  assert.equal(cglT1.year, 2024);
  assert.equal(cglT1.tierRoman, "Tier-I");
  assert.equal(cglT1.shift, "Shift 3");
  assert.ok(cglT1.title.includes("SSC CGL 2024 Tier-I"));

  const cglT2Override = classifyPyqPdf({
    fileName: "SSC_CGL_2023_Tier1_7_March_2023_Paper1.pdf",
    folderPath: "PYQS / SSC_CGL_Previou_10_Years_Papers_Bundle / 2023 / Tier 2",
  });
  assert.equal(cglT2Override.examCategory, "SSC_CGL");
  assert.equal(cglT2Override.year, 2023);
  assert.equal(cglT2Override.tierRoman, "Tier-II");

  const chslStats = classifyPyqPdf({
    fileName: "SSC_CHSL_2024_Tier1_11-July-2024_Shift---4.pdf",
    folderPath: "PYQS / SSC_CHSL_Previous_10_Year_Papers_Bundle / 2024 / Tier 1",
  });
  assert.equal(chslStats.examCategory, "SSC_CHSL");
  assert.equal(chslStats.year, 2024);
  assert.equal(chslStats.tierRoman, "Tier-I");
  assert.equal(chslStats.shift, "Shift 4");

  const statsPaper = classifyPyqPdf({
    fileName: "SSC_CGL_2024_Tier2_19-Jan-Paper-II-Statistics-EN.pdf",
    folderPath: "PYQS / SSC_CGL_Previou_10_Years_Papers_Bundle / 2024 / Tier 2",
  });
  assert.equal(statsPaper.subject, "Statistics (Paper-II)");
  assert.equal(statsPaper.tierRoman, "Tier-II");

  const mtsPaper = classifyPyqPdf({
    fileName: "SSC_MTS_2023_Shift2_14_Sept.pdf",
    folderPath: "PYQS / SSC MTS / 2023",
  });
  assert.equal(mtsPaper.examCategory, "SSC_MTS");
  assert.equal(mtsPaper.shift, "Shift 2");
});

test("Unified site-wide search matches case-insensitively across resources, multi-word keywords, and quick tools", () => {
  const sampleRoadmap = {
    slug: "ssc-cgl-preparation-blueprint",
    title: "SSC CGL Preparation Blueprint",
    shortDescription: "90-day self-study planner for beginners",
    description: "Complete daily timetable and strategy guide.",
    subject: "General Strategy",
    examCategory: "SSC_CGL",
    resourceType: "ROADMAP",
    accessType: "FREE",
    edition: null,
    yearPublished: null,
    category: { name: "Study Roadmaps", slug: "study-roadmaps" },
    tagsJson: JSON.stringify(["cgl", "tier 1", "tier 2", "study plan"]),
  };

  const samplePyq = {
    slug: "ssc-cgl-2024-tier-2-18-jan-quant",
    title: "SSC CGL 2024 Tier-II (18 Jan) Maths Solved Paper",
    shortDescription: "Quantitative Aptitude PYQ shift paper",
    description: "Actual TCS shift paper with detailed solutions.",
    subject: "Quantitative Aptitude",
    examCategory: "SSC_CGL",
    resourceType: "PYQ",
    accessType: "AD_SUPPORTED",
    edition: "Tier-II",
    yearPublished: 2024,
    category: { name: "Previous Year Questions", slug: "previous-year-questions" },
    seoMetadataJson: JSON.stringify({
      keywords: ["cgl", "2024", "tier 2", "maths", "quantitative aptitude"],
      pyqMeta: { tier: "Tier-II", year: 2024, shift: "Shift 1" },
    }),
  };

  // Case-insensitive & synonym matching
  assert.ok(scoreResourceMatch(sampleRoadmap, "roadmap") > 0);
  assert.ok(scoreResourceMatch(sampleRoadmap, "ROADMAP") > 0);
  assert.ok(scoreResourceMatch(sampleRoadmap, "cgl") > 0);
  assert.ok(scoreResourceMatch(sampleRoadmap, "tier 2 cgl") > 0);

  // Multi-word + synonym + Tier normalization matching
  assert.ok(scoreResourceMatch(samplePyq, "cgl 2024") > 0);
  assert.ok(scoreResourceMatch(samplePyq, "cgl tier 2 maths") > 0);
  assert.ok(scoreResourceMatch(samplePyq, "pyq 2024") > 0);
  assert.equal(scoreResourceMatch(samplePyq, "chsl 2019"), 0);
  assert.equal(scoreResourceMatch(samplePyq, "syllabus"), 0);
  assert.equal(scoreResourceMatch(samplePyq, "gk"), 0);

  // Quick tools & Typing curriculum matching
  const typingMatches = searchSiteQuickMatches("typing");
  assert.ok(typingMatches.some((m) => m.href === "/typing"));
  assert.ok(typingMatches.some((m) => m.href === "/typing/exam"));

  const destMatches = searchSiteQuickMatches("dest 2000");
  assert.ok(destMatches.some((m) => m.href === "/typing/exam"));

  const cglQuick = searchSiteQuickMatches("cgl");
  assert.ok(cglQuick.some((m) => m.href === "/pyqs?exam=SSC_CGL"));
});

test("SEO & AI Search schemas generate canonical production URLs and valid JSON-LD", () => {
  const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const prevVercelUrl = process.env.VERCEL_URL;
  const prevProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  try {
    process.env.NEXT_PUBLIC_SITE_URL = "";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "";
    process.env.VERCEL_URL = "ephemeral-preview-abc.vercel.app";

    const baseUrl = getSiteBaseUrl();
    assert.equal(baseUrl, "https://sscstudyprephub-rpqv.vercel.app");

    const org = generateOrganizationSchema();
    assert.equal(org["@type"], "EducationalOrganization");
    assert.ok(org.knowsAbout.length >= 5);

    const webSite = generateWebSiteSchema();
    assert.equal(webSite["@type"], "WebSite");
    assert.ok(webSite.potentialAction.target.urlTemplate.includes("/library?q="));

    const speakable = generateSpeakableSchema("/books", "SSC Books", "Free SSC books.");
    assert.equal(speakable["@type"], "WebPage");
    assert.equal(speakable.speakable["@type"], "SpeakableSpecification");

    const list = generateItemListSchema("Top Books", [
      { name: "Book 1", url: "/resources/book-1" },
    ]);
    assert.equal(list["@type"], "ItemList");
    assert.equal(list.numberOfItems, 1);
  } finally {
    process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl;
    process.env.VERCEL_URL = prevVercelUrl;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = prevProdUrl;
  }
});
