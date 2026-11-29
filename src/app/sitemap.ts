import type { MetadataRoute } from "next";
import { getCachedPublishedCatalog } from "@/lib/resources";
import { SUBSCRIPTIONS_ENABLED } from "@/lib/constants";
import { getSiteBaseUrl } from "@/lib/seo-schemas";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getSiteBaseUrl();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/books`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${baseUrl}/pyqs`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${baseUrl}/roadmaps`, lastModified: now, changeFrequency: "weekly", priority: 0.95 },
    { url: `${baseUrl}/syllabus`, lastModified: now, changeFrequency: "weekly", priority: 0.95 },
    { url: `${baseUrl}/typing`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${baseUrl}/typing/exam`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/typing/rules`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/library`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${baseUrl}/llms.txt`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    { url: `${baseUrl}/pyqs?exam=SSC_CGL`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/pyqs?exam=SSC_CHSL`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/pyqs?exam=SSC_MTS`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/pyqs?exam=SSC_CPO`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/books?exam=SSC_CGL`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/books?exam=SSC_CHSL`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    ...(SUBSCRIPTIONS_ENABLED
      ? [
          {
            url: `${baseUrl}/pricing`,
            lastModified: now,
            changeFrequency: "monthly" as const,
            priority: 0.7,
          },
          {
            url: `${baseUrl}/refund-policy`,
            lastModified: now,
            changeFrequency: "yearly" as const,
            priority: 0.5,
          },
        ]
      : []),
    { url: `${baseUrl}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/privacy-policy`, lastModified: now, changeFrequency: "yearly", priority: 0.5 },
    { url: `${baseUrl}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.5 },
    { url: `${baseUrl}/copyright-dmca`, lastModified: now, changeFrequency: "yearly", priority: 0.6 },
    { url: `${baseUrl}/disclaimer`, lastModified: now, changeFrequency: "yearly", priority: 0.5 },
  ];

  // 365+ Progressive Touch Typing Lessons
  const typingLessonRoutes: MetadataRoute.Sitemap = Array.from(
    { length: 365 },
    (_, i) => ({
      url: `${baseUrl}/typing/${i + 1}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: i < 50 ? 0.85 : 0.8,
    })
  );

  // Dynamic Resource Book, Roadmap, Syllabus & PYQ Pages from cached catalog
  const catalog = await getCachedPublishedCatalog();
  const resourceRoutes: MetadataRoute.Sitemap = catalog.map((r) => ({
    url: `${baseUrl}/resources/${r.slug}`,
    lastModified: new Date(r.updatedAt),
    changeFrequency: "weekly" as const,
    priority: r.resourceType === "PYQ" ? 0.8 : 0.9,
  }));

  return [...staticRoutes, ...typingLessonRoutes, ...resourceRoutes];
}
