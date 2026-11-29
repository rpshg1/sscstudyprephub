import type { ExamCategory } from "@prisma/client";

export interface PyqClassification {
  examCategory: ExamCategory;
  examLabel: string;
  year: number | null;
  tier: "Tier 1" | "Tier 2" | null;
  tierRoman: "Tier-I" | "Tier-II" | null;
  shift: string | null;
  paperDate: string | null;
  subject: string;
  title: string;
  shortDescription: string;
  description: string;
  tags: string[];
  pyqMeta: {
    exam: string;
    year: number | null;
    tier: string | null;
    shift: string | null;
    paperDate: string | null;
    folderPath: string;
  };
}

interface ExamRule {
  examCategory: ExamCategory;
  label: string;
  pattern: RegExp;
}

const EXAM_RULES: ExamRule[] = [
  {
    examCategory: "SSC_CGL",
    label: "SSC CGL",
    pattern: /(?:^|[^a-z])(ssc[\s_-]?cgl|cgl|combined[\s_-]+graduate)/i,
  },
  {
    examCategory: "SSC_CHSL",
    label: "SSC CHSL",
    pattern: /(?:^|[^a-z])(ssc[\s_-]?chsl|chsl|combined[\s_-]+higher[\s_-]+secondary)/i,
  },
  {
    examCategory: "SSC_MTS",
    label: "SSC MTS",
    pattern: /(?:^|[^a-z])(ssc[\s_-]?mts|mts|multi[\s_-]+tasking)/i,
  },
  {
    examCategory: "SSC_CPO",
    label: "SSC CPO",
    pattern: /(?:^|[^a-z])(ssc[\s_-]?cpo|cpo|central[\s_-]+police)/i,
  },
  {
    examCategory: "SSC_GD",
    label: "SSC GD",
    pattern: /(?:^|[^a-z])(ssc[\s_-]?gd|gd[\s_-]+constable)/i,
  },
  {
    examCategory: "UPSSSC_PET",
    label: "UPSSSC PET",
    pattern: /(?:^|[^a-z])(upsssc|upsssc[\s_-]?pet)/i,
  },
  {
    examCategory: "RRB_NTPC",
    label: "RRB NTPC",
    pattern: /(?:^|[^a-z])(rrb[\s_-]?ntpc|ntpc|railway)/i,
  },
];

function detectExam(folderPath: string, fileName: string): {
  examCategory: ExamCategory;
  examLabel: string;
} {
  // Check folder path first (more reliable for bundled folders), then filename
  for (const source of [folderPath, fileName]) {
    for (const rule of EXAM_RULES) {
      if (rule.pattern.test(source)) {
        return { examCategory: rule.examCategory, examLabel: rule.label };
      }
    }
  }
  return { examCategory: "ALL_SSC", examLabel: "SSC Exam" };
}

function detectYear(folderPath: string, fileName: string): number | null {
  // Folder year (e.g., "... / 2023 / Tier 2") reflects exact exam cycle even if held next year
  const folderSegments = folderPath.split("/").map((s) => s.trim());
  for (const seg of folderSegments) {
    const exactYear = seg.match(/^(20[1-3]\d)$/);
    if (exactYear) return Number(exactYear[1]);
  }
  const pathMatch = folderPath.match(/\b(20[1-3]\d)\b/);
  if (pathMatch) return Number(pathMatch[1]);

  const fileMatch = fileName.match(/\b(20[1-3]\d)\b/);
  if (fileMatch) return Number(fileMatch[1]);

  return null;
}

function detectTier(
  folderPath: string,
  fileName: string
): { tier: "Tier 1" | "Tier 2" | null; tierRoman: "Tier-I" | "Tier-II" | null } {
  // Folder name ("Tier 1" vs "Tier 2") overrides occasional typos in shift filenames
  const check = (text: string) => {
    if (/tier[\s_-]*(2|ii)\b|mains/i.test(text)) {
      return { tier: "Tier 2" as const, tierRoman: "Tier-II" as const };
    }
    if (/tier[\s_-]*(1|i)\b|prelims/i.test(text)) {
      return { tier: "Tier 1" as const, tierRoman: "Tier-I" as const };
    }
    return null;
  };
  return check(folderPath) ?? check(fileName) ?? { tier: null, tierRoman: null };
}

function detectSubject(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (/stat/i.test(lower)) return "Statistics (Paper-II)";
  if (/paper[\s_-]*(4|iv)\b|finance|aao/i.test(lower)) {
    return "Finance & Economics (Paper-IV)";
  }
  if (/quant|maths?/i.test(lower)) return "Quantitative Aptitude";
  if (/english/i.test(lower) && !/\b-en\.pdf$/i.test(lower)) {
    return "English Comprehension";
  }
  if (/reason/i.test(lower)) return "General Intelligence & Reasoning";
  if (/gk|gs|general[\s_-]?awareness/i.test(lower)) return "General Awareness";
  if (/computer/i.test(lower)) return "Computer Knowledge";
  return "Complete Solved Paper";
}

function extractShiftAndDate(fileName: string): {
  shift: string | null;
  paperDate: string | null;
  paperNumber: string | null;
} {
  const clean = fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/-{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Match shift like "Shift 3", "Shift III", "Shift 1 2 3"
  let shift: string | null = null;
  const shiftRangeMatch = clean.match(
    /\bShift\s*([1-4](?:\s+[1-4])+)\b(?![\s-]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))/i
  );
  if (shiftRangeMatch) {
    shift = `Shifts ${shiftRangeMatch[1].trim().replace(/\s+/g, ", ")}`;
  } else {
    const shiftMatch = clean.match(/\bShift\s*[-:]?\s*(\d+|IV|III|II|I)\b/i);
    if (shiftMatch) {
      const romanMap: Record<string, string> = { I: "1", II: "2", III: "3", IV: "4" };
      const val = romanMap[shiftMatch[1].toUpperCase()] || shiftMatch[1];
      shift = `Shift ${val}`;
    }
  }

  let paperNumber: string | null = null;
  const paperMatch = clean.match(/\bPaper\s*[-:]?\s*(IV|III|II|I|1|2|3|4)\b/i);
  if (paperMatch) {
    const numMap: Record<string, string> = { "1": "I", "2": "II", "3": "III", "4": "IV" };
    const norm = numMap[paperMatch[1]] || paperMatch[1].toUpperCase();
    paperNumber = `Paper-${norm}`;
  }

  // Match date e.g. "9th Sept 2024", "11-July-2024", "20-Jan", "8-august-2017", "7 March 2023"
  const monthPat =
    "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const dateRegex = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+(${monthPat})(?:[\\s,-]+(20[1-3]\\d))?\\b`,
    "i"
  );
  const dateMatch = clean.match(dateRegex);
  let paperDate: string | null = null;
  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const monthRaw = dateMatch[2];
    const monthCap = monthRaw.charAt(0).toUpperCase() + monthRaw.slice(1).toLowerCase();
    const yr = dateMatch[3] ? ` ${dateMatch[3]}` : "";
    paperDate = `${day} ${monthCap}${yr}`;
  }

  return { shift, paperDate, paperNumber };
}

/**
 * Classifies any PYQ PDF from Google Drive using its folder hierarchy path
 * and filename, extracting Exam, Year, Tier, Shift, Date, Subject, and SEO metadata.
 */
export function classifyPyqPdf(input: {
  fileName: string;
  folderPath?: string;
}): PyqClassification {
  const folderPath = (input.folderPath || "").trim();
  const { examCategory, examLabel } = detectExam(folderPath, input.fileName);
  const year = detectYear(folderPath, input.fileName);
  const { tier, tierRoman } = detectTier(folderPath, input.fileName);
  const subject = detectSubject(input.fileName);
  const { shift, paperDate, paperNumber } = extractShiftAndDate(input.fileName);

  const mainParts = [examLabel];
  if (year) mainParts.push(String(year));
  if (tierRoman) mainParts.push(tierRoman);
  if (subject !== "Complete Solved Paper") {
    mainParts.push(subject.replace(/\s*\(Paper-[IV]+\)/i, ""));
  } else {
    mainParts.push("Solved Paper");
  }

  const detailParts: string[] = [];
  if (paperDate) detailParts.push(paperDate);
  if (shift) detailParts.push(shift);
  else if (paperNumber && subject === "Complete Solved Paper") {
    detailParts.push(paperNumber);
  }

  const baseCleanName = input.fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/-{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const title =
    detailParts.length > 0
      ? `${mainParts.join(" ")} (${detailParts.join(" • ")})`
      : year || tierRoman
        ? `${mainParts.join(" ")} — ${baseCleanName.slice(0, 60)}`
        : baseCleanName;

  const yearPart = year ? ` ${year}` : "";
  const tierPart = tierRoman ? ` ${tierRoman}` : "";
  const detailText =
    detailParts.length > 0 ? ` held on ${detailParts.join(", ")}` : "";

  const shortDescription =
    `Free ${examLabel}${yearPart}${tierPart} Previous Year Question Paper PDF${
      detailParts.length > 0 ? ` (${detailParts.join(" • ")})` : ""
    }. Official TCS-pattern shift paper on SSPH.`.slice(0, 155);

  const description = [
    `Download the official ${examLabel}${yearPart}${tierPart} Previous Year Question Paper (PYQ) PDF${detailText}.`,
    `Subject Focus: ${subject}.`,
    `Practicing authentic TCS-conducted ${examLabel} papers improves speed, accuracy, and familiarity with the latest Staff Selection Commission question pattern.`,
    `Categorized under ${examLabel}${year ? ` (${year})` : ""}${tierRoman ? ` • ${tierRoman}` : ""} on SSCSTUDYPREPHUB (SSPH).`,
  ].join(" ");

  const tags = Array.from(
    new Set(
      [
        `${examLabel.toLowerCase()} pyq pdf`,
        `${examLabel.toLowerCase()}${yearPart.toLowerCase()} question paper`,
        tierRoman ? `${examLabel.toLowerCase()} ${tierRoman.toLowerCase()} paper` : "",
        `ssc previous year paper free download`,
      ].filter(Boolean)
    )
  );

  return {
    examCategory,
    examLabel,
    year,
    tier,
    tierRoman,
    shift,
    paperDate,
    subject,
    title: title.slice(0, 155),
    shortDescription,
    description,
    tags,
    pyqMeta: {
      exam: examLabel,
      year,
      tier,
      shift,
      paperDate,
      folderPath,
    },
  };
}
