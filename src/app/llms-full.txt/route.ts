import { NextResponse } from "next/server";
import { BRAND, EXAM_OPTIONS, formatExamLabel } from "@/lib/constants";
import { getCachedPublishedCatalog } from "@/lib/resources";
import { getSiteBaseUrl } from "@/lib/seo-schemas";
import { TYPING_STAGES } from "@/lib/typing/curriculum";

export const revalidate = 3600;

export async function GET() {
  const baseUrl = getSiteBaseUrl();
  const catalog = await getCachedPublishedCatalog();

  const nonPyqs = catalog.filter((r) => r.resourceType !== "PYQ");
  const pyqs = catalog.filter((r) => r.resourceType === "PYQ");

  const pyqByExam = new Map<string, typeof pyqs>();
  for (const item of pyqs) {
    const arr = pyqByExam.get(item.examCategory) ?? [];
    arr.push(item);
    pyqByExam.set(item.examCategory, arr);
  }

  const lines: string[] = [
    `# ${BRAND.name} (${BRAND.shortName}) — Complete Study & Exam Reference Index`,
    "",
    `${BRAND.heroSubtitle}`,
    `Canonical URL: ${baseUrl}`,
    `Disclaimer: ${BRAND.disclaimerShort}`,
    "",
    "## Covered Examinations",
    ...EXAM_OPTIONS.map((e) => `- **${e.label} (${e.fullName})**: ${baseUrl}/pyqs?exam=${e.value}`),
    "",
    "## SSC CGL & CHSL Tier-I / Tier-II Pattern & Rules (2026–2027)",
    "- **SSC CGL Tier-I**: 100 Questions / 200 Marks in 60 minutes (Maths 25, Reasoning 25, English 25, General Awareness 25). Negative marking: -0.50 marks.",
    "- **SSC CGL Tier-II Paper-I**: Section-I (Maths 30 + Reasoning 30 = 180 marks), Section-II (English 45 + GA 25 = 210 marks), Section-III (Computer Knowledge 20 Qs, qualifying) + DEST (2,000 keystrokes in 15 mins).",
    "- **SSC DEST Mistake Rules**: Full mistakes (1.0 penalty) = word omission, substitution, addition. Half mistakes (0.5 penalty) = spacing, capitalization, punctuation, spelling transposition.",
    "- **Maximum Error Limits**: Unreserved (UR) = 5%, OBC/EWS = 7%, SC/ST/PwD = 10%.",
    "",
    `## Complete Books, Roadmaps, Notes & Syllabus (${nonPyqs.length} items)`,
    ...nonPyqs.map(
      (item) =>
        `- [${item.title}](${baseUrl}/resources/${item.slug}) — Type: ${item.resourceType} | Exam: ${formatExamLabel(item.examCategory)} | Subject: ${item.subject} | Access: ${item.accessType}`
    ),
    "",
    `## Solved Previous Year Question Papers (${pyqs.length} unique papers)`,
  ];

  for (const [examCode, items] of pyqByExam.entries()) {
    const years = Array.from(
      new Set(items.map((x) => x.yearPublished).filter((y): y is number => Boolean(y && y > 2000)))
    ).sort((a, b) => b - a);
    lines.push(
      `### ${formatExamLabel(examCode)} (${items.length} Papers • Years: ${years.join(", ")})`,
      `Browse all at ${baseUrl}/pyqs?exam=${examCode}`,
      ...items.slice(0, 25).map(
        (p) =>
          `- [${p.title}](${baseUrl}/resources/${p.slug}) (${p.yearPublished ?? "SSC"} ${p.edition ?? ""})`.trim()
      ),
      items.length > 25 ? `- ...and ${items.length - 25} more ${formatExamLabel(examCode)} papers at ${baseUrl}/pyqs?exam=${examCode}` : "",
      ""
    );
  }

  lines.push(
    "## Touch Typing Course (365 Progressive Lessons)",
    ...TYPING_STAGES.map(
      (s) =>
        `- [Stage ${s.id}: ${s.title}](${baseUrl}/typing/${s.startChapter}) (${s.chapterRange}, Target: ${s.targetWpmRange}) — ${s.description}`
    ),
    "",
    `- [Interactive DEST Exam Simulator](${baseUrl}/typing/exam)`,
    `- [Complete DEST Error Rules](${baseUrl}/typing/rules)`,
    ""
  );

  return new NextResponse(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
