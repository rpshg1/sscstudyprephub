import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { syncGoogleDriveFolder } from "../src/lib/google-drive";
import { extractPaymentFields } from "../src/lib/resource-payment";

async function main() {
  console.log("[SSPH] Starting book cleanup and Drive resync...");

  // 1. Remove all old books from database
  const countBefore = await prisma.resource.count({ where: { resourceType: "BOOK" } });
  console.log(`[SSPH] Found ${countBefore} existing books to remove.`);

  const deleteResult = await prisma.resource.deleteMany({
    where: { resourceType: "BOOK" },
  });
  console.log(`[SSPH] Deleted ${deleteResult.count} old books from database.`);

  // 2. Resync Drive to fetch new books
  console.log("[SSPH] Resyncing Google Drive folder...");
  const summary = await syncGoogleDriveFolder("manual_reset_resync", {
    autoPublish: true,
    maxImportCount: 10,
  });

  console.log("[SSPH] Drive Sync Summary:", JSON.stringify(summary, null, 2));

  // 3. Query all resources in database now
  const remaining = await prisma.resource.findMany({
    select: {
      id: true,
      title: true,
      slug: true,
      resourceType: true,
      fileSizeLabel: true,
      adShortlinkUrl: true,
      seoMetadataJson: true,
      isPublished: true,
    },
  });

  console.log(`[SSPH] Total resources in database now: ${remaining.length}`);
  for (const r of remaining) {
    const payment = extractPaymentFields(r.seoMetadataJson);
    console.log(
      `- [${r.resourceType}] "${r.title}" (slug: ${r.slug}, size: ${r.fileSizeLabel}, published: ${r.isPublished}, shrinkme: ${r.adShortlinkUrl || "none"}, paymentUrl: ${payment.paymentUrl || "none"})`
    );
  }
}

main()
  .catch((err) => {
    console.error("[SSPH] Error during books cleanup & resync:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
