import type { MetadataRoute } from "next";
import { getSiteBaseUrl } from "@/lib/seo-schemas";

const PUBLIC_ALLOW = [
  "/",
  "/books",
  "/pyqs",
  "/roadmaps",
  "/syllabus",
  "/typing",
  "/library",
  "/llms.txt",
  "/llms-full.txt",
  "/favicon.ico",
  "/icon-*.png",
  "/logo.png",
  "/apple-touch-icon.png",
  "/og-image.png",
  "/manifest.webmanifest",
  "/api/thumbnails/",
  "/api/resources/*/sample",
];

const PRIVATE_DISALLOW = [
  "/admin",
  "/dashboard",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/api/admin/",
  "/api/auth/",
  "/api/download/",
  "/api/payments/",
  "/api/ads/",
  "/api/user/",
  "/api/cron/",
];

const AI_SEARCH_BOTS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "GPTBot",
  "PerplexityBot",
  "Google-Extended",
  "ClaudeBot",
  "Anthropic-AI",
  "Bingbot",
  "Applebot",
  "Applebot-Extended",
];

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getSiteBaseUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      },
      {
        userAgent: "Googlebot",
        allow: ["/", "/llms.txt", "/api/thumbnails/", "/api/resources/*/sample"],
        disallow: PRIVATE_DISALLOW,
      },
      {
        userAgent: "Googlebot-Image",
        allow: [
          "/",
          "/favicon.ico",
          "/icon-*.png",
          "/logo.png",
          "/og-image.png",
          "/api/thumbnails/",
        ],
      },
      {
        userAgent: "Googlebot-Favicon",
        allow: ["/", "/favicon.ico", "/icon-*.png", "/logo.png"],
      },
      ...AI_SEARCH_BOTS.map((bot) => ({
        userAgent: bot,
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      })),
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
