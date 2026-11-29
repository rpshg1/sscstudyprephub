import {
  EXAM_OPTIONS,
  formatExamLabel,
  formatResourceTypeLabel,
} from "@/lib/constants";
import { TYPING_STAGES } from "@/lib/typing/curriculum";

export interface SearchableResourceInput {
  id?: string;
  slug: string;
  title: string;
  shortDescription?: string | null;
  description: string;
  subject: string;
  examCategory: string;
  resourceType: string;
  accessType: string;
  author?: string | null;
  authorSource?: string | null;
  publisher?: string | null;
  edition?: string | null;
  yearPublished?: number | null;
  tagsJson?: string | null;
  subjectsJson?: string | null;
  examRelevanceJson?: string | null;
  genreJson?: string | null;
  seoMetadataJson?: string | null;
  downloadCount?: number;
  category?: {
    id?: string;
    name: string;
    slug: string;
  } | null;
}

export interface QuickSearchMatch {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  kind: "SECTION" | "TYPING" | "EXAM";
  badge: string;
}

const TOKEN_SYNONYMS: Record<string, string[]> = {
  math: ["maths", "mathematics", "quantitative aptitude", "quantitative", "arithmetic"],
  maths: ["math", "mathematics", "quantitative aptitude", "quantitative", "arithmetic"],
  quant: ["quantitative aptitude", "quantitative", "maths", "math", "mathematics"],
  gk: ["general awareness", "static gk", "current affairs", "gs"],
  gs: ["general studies", "general science", "general awareness", "gk"],
  ga: ["general awareness", "gk", "static gk"],
  eng: ["english", "comprehension", "grammar", "vocabulary"],
  vocab: ["vocabulary", "synonyms", "antonyms", "idioms", "blackbook"],
  reas: ["reasoning", "general intelligence", "logic"],
  reasoning: ["reasoning", "general intelligence", "reas", "logic"],
  pyq: ["pyq", "pyqs", "previous year", "question paper", "solved paper"],
  pyqs: ["pyq", "pyqs", "previous year", "question paper", "solved paper"],
  book: ["book", "books", "textbook", "compendium"],
  books: ["book", "books", "textbook", "compendium"],
  roadmap: ["roadmap", "roadmaps", "blueprint", "playbook", "strategy", "study plan", "timetable", "schedule"],
  roadmaps: ["roadmap", "roadmaps", "blueprint", "playbook", "strategy", "study plan", "timetable"],
  plan: ["study plan", "roadmap", "blueprint", "playbook", "timetable", "schedule"],
  strategy: ["strategy", "roadmap", "blueprint", "playbook", "study plan"],
  note: ["note", "notes", "class notes", "revision notes", "formula sheet"],
  notes: ["note", "notes", "class notes", "revision notes", "formula sheet"],
  syllabus: ["syllabus", "exam pattern", "marking scheme", "curriculum"],
  typing: ["typing", "touch typing", "dest", "keyboard", "wpm", "keystrokes"],
  dest: ["dest", "typing", "keystrokes", "simulator", "wpm"],
  pre: ["tier-i", "tier 1", "prelims"],
  prelims: ["tier-i", "tier 1"],
  mains: ["tier-ii", "tier 2"],
  cgl: ["ssc_cgl", "ssc cgl", "cgl"],
  chsl: ["ssc_chsl", "ssc chsl", "chsl"],
  mts: ["ssc_mts", "ssc mts", "mts"],
  cpo: ["ssc_cpo", "ssc cpo", "cpo"],
  gd: ["ssc_gd", "ssc gd", "gd"],
  pet: ["upsssc_pet", "upsssc pet", "pet"],
  ntpc: ["rrb_ntpc", "rrb ntpc", "ntpc"],
};

const STOP_WORDS = new Set(["the", "for", "and", "of", "in", "to", "with", "by", "from", "pdf", "pdfs", "ssc"]);

/** Normalizes text for flexible case-insensitive token and tier/exam matching. */
export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\btier[\s_-]*(ii|2)\b/g, "tier-ii tier 2 tier2")
    .replace(/\btier[\s_-]*(i|1)\b/g, "tier-i tier 1 tier1")
    .replace(/[_/|,;:()[\]{}"']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits a user search string into normalized non-empty tokens while preserving short key acronyms. */
export function tokenizeSearchQuery(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/\btier[\s_-]*(ii|2)\b/g, "tier-ii")
    .replace(/\btier[\s_-]*(i|1)\b/g, "tier-i")
    .replace(/[_/|,;:()[\]{}"']+/g, " ")
    .trim();

  if (!cleaned) return [];
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);

  // If the entire query consists only of stopwords (e.g. "ssc" or "pdf"), keep them
  const meaningful = rawTokens.filter((t) => !STOP_WORDS.has(t));
  return meaningful.length > 0 ? meaningful : rawTokens;
}

function tokenMatchesHaystack(token: string, normalizedHaystack: string): boolean {
  if (normalizedHaystack.includes(token)) {
    return true;
  }
  const alts = TOKEN_SYNONYMS[token];
  if (alts) {
    for (const alt of alts) {
      if (normalizedHaystack.includes(alt)) {
        return true;
      }
    }
  }
  return false;
}

function safeParseJsonStrings(jsonStr: string | null | undefined): string {
  if (!jsonStr) return "";
  try {
    const parsed: unknown = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return parsed.filter((v) => typeof v === "string").join(" ");
    }
    return "";
  } catch {
    return "";
  }
}

function extractSeoSearchText(seoMetadataJson: string | null | undefined): string {
  if (!seoMetadataJson) return "";
  try {
    const parsed = JSON.parse(seoMetadataJson) as Record<string, unknown>;
    const parts: string[] = [];

    if (Array.isArray(parsed.keywords)) {
      parts.push(...parsed.keywords.filter((v): v is string => typeof v === "string"));
    }
    if (Array.isArray(parsed.seoKeywords)) {
      parts.push(...parsed.seoKeywords.filter((v): v is string => typeof v === "string"));
    }
    if (parsed.pyqMeta && typeof parsed.pyqMeta === "object") {
      const pm = parsed.pyqMeta as Record<string, unknown>;
      for (const k of ["examLabel", "year", "tier", "date", "shift", "subject", "folderPath"]) {
        const v = pm[k];
        if (typeof v === "string" || typeof v === "number") {
          parts.push(String(v));
        }
      }
    }
    return parts.join(" ");
  } catch {
    return "";
  }
}

function buildResourceSearchFields(resource: SearchableResourceInput) {
  const titleNorm = normalizeSearchText(resource.title);
  const subjectNorm = normalizeSearchText(
    [
      resource.subject,
      resource.category?.name ?? "",
      resource.category?.slug ?? "",
      safeParseJsonStrings(resource.subjectsJson),
    ].join(" ")
  );
  const examAndTypeNorm = normalizeSearchText(
    [
      resource.examCategory,
      formatExamLabel(resource.examCategory),
      resource.resourceType,
      formatResourceTypeLabel(resource.resourceType),
      resource.edition ?? "",
      resource.yearPublished ? String(resource.yearPublished) : "",
    ].join(" ")
  );
  const metaNorm = normalizeSearchText(
    [
      resource.shortDescription ?? "",
      resource.description,
      resource.author ?? "",
      resource.authorSource ?? "",
      resource.publisher ?? "",
      resource.slug.replace(/-/g, " "),
      safeParseJsonStrings(resource.tagsJson),
      safeParseJsonStrings(resource.examRelevanceJson),
      safeParseJsonStrings(resource.genreJson),
      extractSeoSearchText(resource.seoMetadataJson),
    ].join(" ")
  );

  const combined = `${titleNorm} ${subjectNorm} ${examAndTypeNorm} ${metaNorm}`;
  return { titleNorm, subjectNorm, examAndTypeNorm, metaNorm, combined };
}

/**
 * Computes a positive relevance score if every meaningful token (or synonym) matches
 * across any of a resource's metadata fields; returns 0 if it does not match.
 */
export function scoreResourceMatch(
  resource: SearchableResourceInput,
  query: string
): number {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) return 1;

  const tokens = tokenizeSearchQuery(query);
  if (tokens.length === 0) return 1;

  const fields = buildResourceSearchFields(resource);

  for (const token of tokens) {
    if (!tokenMatchesHaystack(token, fields.combined)) {
      return 0;
    }
  }

  let score = 10;
  if (fields.titleNorm.includes(qNorm)) {
    score += 120;
  } else if (tokens.every((t) => tokenMatchesHaystack(t, fields.titleNorm))) {
    score += 75;
  }

  for (const token of tokens) {
    if (tokenMatchesHaystack(token, fields.titleNorm)) score += 25;
    if (tokenMatchesHaystack(token, fields.subjectNorm)) score += 16;
    if (tokenMatchesHaystack(token, fields.examAndTypeNorm)) score += 12;
  }

  // Prefer books, roadmaps, notes, and syllabus slightly over individual shift papers on broad queries
  if (resource.resourceType !== "PYQ") {
    score += 8;
  }

  return score;
}

interface QuickSearchEntry extends QuickSearchMatch {
  keywordsNorm: string;
  titleNorm: string;
}

const STATIC_QUICK_ENTRIES: QuickSearchEntry[] = (() => {
  const entries: Array<QuickSearchMatch & { keywords: string }> = [
    {
      id: "sec-typing",
      title: "Touch Typing Course (365+ Free Chapters)",
      subtitle: "Learn home row, top/bottom rows & reach 45+ WPM with finger guides",
      href: "/typing",
      kind: "TYPING",
      badge: "Typing Course",
      keywords:
        "typing touch typing keyboard course 365 chapters learn typing home row speed test wpm dest free",
    },
    {
      id: "sec-typing-exam",
      title: "SSC CGL & CHSL DEST Typing Exam Simulator",
      subtitle: "Official 10 & 15-minute 2000-keystroke commission typing test simulator",
      href: "/typing/exam",
      kind: "TYPING",
      badge: "DEST Simulator",
      keywords:
        "dest typing test exam simulator ssc cgl chsl 2000 keystrokes 1750 35 wpm 27 wpm gross net wpm",
    },
    {
      id: "sec-typing-rules",
      title: "SSC Typing Rules & Error Percentage Formula",
      subtitle: "Full mistakes, half mistakes & UR/OBC/SC/ST permissible error limits",
      href: "/typing/rules",
      kind: "TYPING",
      badge: "Typing Rules",
      keywords:
        "typing rules error percentage mistake formula half mistake full mistake ssc dest ur obc sc st",
    },
    {
      id: "sec-pyqs",
      title: "Previous Year Question Papers (PYQ Archive)",
      subtitle: "Browse solved shift papers filtered by Exam, Year (2017–2024) & Tier",
      href: "/pyqs",
      kind: "SECTION",
      badge: "PYQ Archive",
      keywords:
        "pyq pyqs previous year question papers archive shift tier 1 tier 2 solved ssc cgl chsl mts cpo",
    },
    {
      id: "sec-books",
      title: "SSC Preparation Books & Study Notes",
      subtitle: "Standard Maths, English, Reasoning, Vocabulary & Static GK PDFs",
      href: "/books",
      kind: "SECTION",
      badge: "Books Section",
      keywords:
        "books preparation textbooks notes maths quantitative aptitude english grammar vocabulary reasoning gk blackbook pinnacle",
    },
    {
      id: "sec-roadmaps",
      title: "SSC Study Roadmaps & Strategy Plans",
      subtitle: "Free direct-download 90-day & 6-month timetables (No Ads)",
      href: "/roadmaps",
      kind: "SECTION",
      badge: "Roadmaps",
      keywords:
        "roadmap roadmaps strategy plan timetable blueprint schedule 90 days 6 months beginner working aspirant free",
    },
    {
      id: "sec-syllabus",
      title: "SSC Exam Syllabus & Tier-I / Tier-II Pattern",
      subtitle: "Topic-wise weights, negative marking rules & syllabus PDFs",
      href: "/syllabus",
      kind: "SECTION",
      badge: "Syllabus",
      keywords:
        "syllabus pattern exam scheme tier 1 tier 2 negative marking weightage topic wise ssc cgl chsl mts cpo gd",
    },
    {
      id: "sec-pricing",
      title: "10-Books Pass (₹59) & Lifetime Access (₹300)",
      subtitle: "Download eligible PDFs directly without waiting for individual ad unlocks",
      href: "/pricing",
      kind: "SECTION",
      badge: "Membership Pass",
      keywords:
        "pricing pass 10 books 59 lifetime 300 credits premium ad free membership payment",
    },
    ...EXAM_OPTIONS.filter((e) => e.value !== "ALL_SSC").map((exam) => ({
      id: `exam-${exam.value}`,
      title: `${exam.label} PYQs, Books & Notes`,
      subtitle: `${exam.fullName} — Filter all papers, books & notes`,
      href: `/pyqs?exam=${exam.value}`,
      kind: "EXAM" as const,
      badge: exam.label,
      keywords: `${exam.label} ${exam.fullName} ${exam.value} pyq books notes preparation exam`,
    })),
    ...TYPING_STAGES.map((stage) => ({
      id: `typing-stage-${stage.id}`,
      title: `Typing Stage ${stage.id}: ${stage.title}`,
      subtitle: `${stage.chapterRange} • ${stage.targetWpmRange} — ${stage.subtitle}`,
      href: `/typing/${stage.startChapter}`,
      kind: "TYPING" as const,
      badge: `Typing ${stage.chapterRange}`,
      keywords: `typing touch typing stage ${stage.id} ${stage.title} ${stage.subtitle} ${stage.description} ${stage.badge} ${stage.targetWpmRange}`,
    })),
  ];

  return entries.map((entry) => ({
    id: entry.id,
    title: entry.title,
    subtitle: entry.subtitle,
    href: entry.href,
    kind: entry.kind,
    badge: entry.badge,
    titleNorm: normalizeSearchText(entry.title),
    keywordsNorm: normalizeSearchText(
      `${entry.title} ${entry.subtitle} ${entry.badge} ${entry.keywords}`
    ),
  }));
})();

/**
 * Finds matching site sections, exam shortcuts, and interactive Typing modules/stages
 * for any keyword query.
 */
export function searchSiteQuickMatches(
  query: string,
  limit = 6
): QuickSearchMatch[] {
  const qNorm = normalizeSearchText(query);
  const tokens = tokenizeSearchQuery(query);
  if (!qNorm || tokens.length === 0) return [];

  const scored: Array<{ item: QuickSearchMatch; score: number }> = [];

  for (const entry of STATIC_QUICK_ENTRIES) {
    if (!tokens.every((t) => tokenMatchesHaystack(t, entry.keywordsNorm))) {
      continue;
    }

    let score = 10;
    if (entry.titleNorm.includes(qNorm)) score += 90;
    if (tokens.every((t) => tokenMatchesHaystack(t, entry.titleNorm))) score += 45;
    if (entry.id.startsWith("sec-")) score += 65;
    if (entry.kind === "EXAM") score += 20;

    scored.push({
      item: {
        id: entry.id,
        title: entry.title,
        subtitle: entry.subtitle,
        href: entry.href,
        kind: entry.kind,
        badge: entry.badge,
      },
      score,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}
