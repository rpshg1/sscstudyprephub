import { revalidatePath, revalidateTag } from "next/cache";

/**
 * Revalidates public catalog Data Cache tags, homepage, sitemap, AI search endpoints,
 * and admin paths after mutations to books, payment links, or Google Drive sync runs.
 */
export function revalidateCatalogPaths(resourceSlug?: string) {
  try {
    revalidateTag("catalog", { expire: 0 });
  } catch {
    // Safe no-op when invoked outside Next.js server request context (e.g. CLI scripts)
  }

  const paths = [
    "/",
    "/books",
    "/pyqs",
    "/roadmaps",
    "/syllabus",
    "/library",
    "/sitemap.xml",
    "/llms.txt",
    "/llms-full.txt",
    "/admin",
  ];
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Safe no-op outside Next runtime
    }
  }
  if (resourceSlug) {
    try {
      revalidatePath(`/resources/${resourceSlug}`);
    } catch {
      // Safe no-op outside Next runtime
    }
  }
}
