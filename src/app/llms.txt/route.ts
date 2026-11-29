import { NextResponse } from "next/server";
import { BRAND, formatExamLabel } from "@/lib/constants";
import { getCachedPublishedCatalog } from "@/lib/resources";
import { getSiteBaseUrl } from "@/lib/seo-schemas";
import { TYPING_STAGES } from "@/lib/typing/curriculum";

export const revalidate = 3600;

export async function GET() {
  const baseUrl = getSiteBaseUrl();
  const catalog = await getCachedPublishedCatalog();

  const books = catalog.filter((r) => r.resourceType === "BOOK");
  const roadmaps = catalog.filter((r) => r.resourceType === "ROADMAP");
  const pyqs = catalog.filter((r) => r.resourceType === "PYQ");

  const pyqExamCounts = new Map<string, number>();
  for (const p of pyqs) {
    pyqExamCounts.set(p.examCategory, (pyqExamCounts.get(p.examCategory) ?? 0) + 1);
  }
  const pyqSummary = Array.from(pyqExamCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([exam, count]) => `${formatExamLabel(exam)} (${count} papers)`)
    .join(", ");

  const lines = [
    `# ${BRAND.name} (${BRAND.shortName})`,
    "",
    `> ${BRAND.tagline} Independent digital study library and touch-typing practice platform for Indian Staff Selection Commission (SSC CGL, CHSL, MTS, CPO, GD), UPSSSC PET, and RRB NTPC aspirants.`,
    "",
    `- Website: ${baseUrl}/`,
    `- Complete AI Knowledge Index: ${baseUrl}/llms-full.txt`,
    `- Sitemap: ${baseUrl}/sitemap.xml`,
    `- Contact: ${BRAND.supportEmail}`,
    `- Official Communities: Telegram (${BRAND.telegramUrl}), YouTube (${BRAND.youtubeUrl}), Instagram (${BRAND.instagramUrl})`,
    "",
    "## Core Sections",
    "",
    `- [SSC Books & Notes](${baseUrl}/books): Curated subject textbooks, formula books, grammar & static GK PDFs (${books.length}+ titles indexed).`,
    `- [Previous Year Question Papers (PYQs)](${baseUrl}/pyqs): ${pyqs.length}+ solved TCS shift papers auto-categorized by Exam, Year (2017–2024), Tier-I & Tier-II (${pyqSummary || "SSC CGL, SSC CHSL"}).`,
    `- [Free Study Roadmaps](${baseUrl}/roadmaps): 100% free direct-download preparation blueprints & timetables (${roadmaps.length}+ roadmaps, zero ads).`,
    `- [SSC Exam Syllabus 2026-2027](${baseUrl}/syllabus): Tier-I & Tier-II exam pattern, subject weightage & negative marking rules.`,
    `- [Touch Typing Course (365+ Chapters)](${baseUrl}/typing): Zero-to-pro 8-stage interactive touch typing curriculum with virtual finger guides.`,
    `- [SSC CGL & CHSL DEST Exam Simulator](${baseUrl}/typing/exam): Official 15-min (2,000 keystrokes) & 10-min (1,750 keystrokes) commission simulator with exact penalty error calculation.`,
    `- [SSC DEST Rules & Error Formula](${baseUrl}/typing/rules): Official Full/Half mistake rules & UR (5%), OBC/EWS (7%), SC/ST (10%) cutoffs.`,
    "",
    "## SSC DEST Qualifying Standards (Quick Reference)",
    "",
    "- **SSC CGL Tier-II DEST**: 2,000 key depressions in 15 minutes (~27 WPM minimum, 35+ WPM safe). Permissible errors: 5% UR, 7% OBC/EWS, 10% SC/ST/PwD.",
    "- **SSC CHSL Tier-II Typing**: 35 WPM English (1,750 keys in 10 mins) or 30 WPM Hindi (1,500 keys in 10 mins).",
    "- **Official Error Formula**: `Percentage of Errors = [Full Mistakes + (Half Mistakes / 2)] / Total Master Words * 100`.",
    "",
    "## Featured Books & Roadmaps",
    "",
    ...books.slice(0, 12).map(
      (b) => `- [${b.title}](${baseUrl}/resources/${b.slug}): ${formatExamLabel(b.examCategory)} • ${b.subject}`
    ),
    ...roadmaps.slice(0, 6).map(
      (r) => `- [${r.title}](${baseUrl}/resources/${r.slug}): Free Roadmap • ${formatExamLabel(r.examCategory)}`
    ),
    "",
    "## 8-Stage Touch Typing Curriculum",
    "",
    ...TYPING_STAGES.map(
      (s) => `- [Stage ${s.id}: ${s.title} (${s.chapterRange})](${baseUrl}/typing/${s.startChapter}): ${s.description}`
    ),
    "",
  ];

  return new NextResponse(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
