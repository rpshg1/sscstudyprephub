import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  scoreResourceMatch,
  searchSiteQuickMatches,
  type QuickSearchMatch,
} from "@/lib/site-search";
import type { Prisma } from "@prisma/client";

const SUGGESTION_RESOURCE_SELECT = {
  slug: true,
  title: true,
  shortDescription: true,
  description: true,
  subject: true,
  examCategory: true,
  resourceType: true,
  accessType: true,
  author: true,
  authorSource: true,
  publisher: true,
  edition: true,
  yearPublished: true,
  tagsJson: true,
  subjectsJson: true,
  examRelevanceJson: true,
  genreJson: true,
  seoMetadataJson: true,
  downloadCount: true,
  createdAt: true,
  category: {
    select: {
      name: true,
      slug: true,
    },
  },
} satisfies Prisma.ResourceSelect;

export interface ResourceSuggestionPayload {
  slug: string;
  title: string;
  subject: string;
  examCategory: string;
  resourceType: string;
  accessType: string;
  edition: string | null;
  yearPublished: number | null;
  categoryName: string | null;
}

function toSuggestionPayload(
  row: Prisma.ResourceGetPayload<{ select: typeof SUGGESTION_RESOURCE_SELECT }>
): ResourceSuggestionPayload {
  return {
    slug: row.slug,
    title: row.title,
    subject: row.subject,
    examCategory: row.examCategory,
    resourceType: row.resourceType,
    accessType: row.accessType,
    edition: row.edition,
    yearPublished: row.yearPublished,
    categoryName: row.category?.name ?? null,
  };
}

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const limit = checkRateLimit(`suggest:${ip}`, 90, 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        suggestions: [],
        quickMatches: [],
        resourceGroups: { booksAndNotes: [], roadmapsAndSyllabus: [], pyqs: [] },
        totalMatchedResources: 0,
        totalMatchedPyqs: 0,
      },
      { status: 429 }
    );
  }

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim();
  const scope = (searchParams.get("scope") ?? "ALL").toUpperCase();

  if (q.length < 2) {
    return NextResponse.json({
      suggestions: [],
      quickMatches: [],
      resourceGroups: { booksAndNotes: [], roadmapsAndSyllabus: [], pyqs: [] },
      totalMatchedResources: 0,
      totalMatchedPyqs: 0,
    });
  }

  const where: Prisma.ResourceWhereInput = { isPublished: true };
  if (scope === "PYQ") where.resourceType = "PYQ";
  else if (scope === "BOOK") where.resourceType = "BOOK";
  else if (scope === "ROADMAP") where.resourceType = "ROADMAP";

  const rows = await prisma.resource.findMany({
    where,
    select: SUGGESTION_RESOURCE_SELECT,
    orderBy: [{ downloadCount: "desc" }, { yearPublished: "desc" }, { createdAt: "desc" }],
  });

  const scored = rows
    .map((row) => ({
      row,
      score: scoreResourceMatch(row, q),
    }))
    .filter((entry) => entry.score > 0);

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (
      b.row.downloadCount - a.row.downloadCount ||
      (b.row.yearPublished ?? 0) - (a.row.yearPublished ?? 0) ||
      b.row.createdAt.getTime() - a.row.createdAt.getTime()
    );
  });

  const roadmapsAndSyllabus: ResourceSuggestionPayload[] = [];
  const booksAndNotes: ResourceSuggestionPayload[] = [];
  const pyqs: ResourceSuggestionPayload[] = [];
  let totalMatchedPyqs = 0;

  for (const { row } of scored) {
    const payload = toSuggestionPayload(row);
    if (row.resourceType === "PYQ") {
      totalMatchedPyqs += 1;
      if (pyqs.length < (scope === "PYQ" ? 10 : 5)) {
        pyqs.push(payload);
      }
      continue;
    }

    const isRoadmapOrSyllabus =
      row.resourceType === "ROADMAP" || row.category?.slug === "syllabus";
    if (isRoadmapOrSyllabus) {
      if (roadmapsAndSyllabus.length < 5) {
        roadmapsAndSyllabus.push(payload);
      }
    } else if (booksAndNotes.length < 6) {
      booksAndNotes.push(payload);
    }
  }

  const quickMatches: QuickSearchMatch[] =
    scope === "ALL" ? searchSiteQuickMatches(q, 5) : [];

  const suggestions = [...booksAndNotes, ...roadmapsAndSyllabus, ...pyqs].slice(0, 12);

  return NextResponse.json({
    query: q,
    totalMatchedResources: scored.length,
    totalMatchedPyqs,
    quickMatches,
    resourceGroups: {
      booksAndNotes,
      roadmapsAndSyllabus,
      pyqs,
    },
    suggestions,
  });
}
