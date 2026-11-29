import { revalidatePath } from "next/cache";

/**
 * Revalidates public catalog, homepage, sitemap, and admin paths after
 * mutations to books, payment links, or Google Drive sync runs.
 */
export function revalidateCatalogPaths(resourceSlug?: string) {
  const paths = [
    "/",
    "/books",
    "/pyqs",
    "/roadmaps",
    "/syllabus",
    "/library",
    "/sitemap.xml",
    "/admin",
  ];
  for (const p of paths) {
    revalidatePath(p);
  }
  if (resourceSlug) {
    revalidatePath(`/resources/${resourceSlug}`);
  }
}
