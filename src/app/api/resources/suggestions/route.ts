import { NextResponse } from "next/server";
import { getCachedPublishedCatalog, type CachedCatalogEntry } from "@/lib/resources";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  scoreResourceMatch,
  searchSiteQuickMatches,
  type QuickSearchMatch,
} from "@/lib/site-search";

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

function toSuggestionPayload(row: CachedCatalogEntry): ResourceSuggestionPayload {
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

  const catalog = await getCachedPublishedCatalog();
  const scopedRows =
    scope === "PYQ"
      ? catalog.filter((r) => r.resourceType === "PYQ")
      : scope === "BOOK"
        ? catalog.filter((r) => r.resourceType === "BOOK")
        : scope === "ROADMAP"
          ? catalog.filter((r) => r.resourceType === "ROADMAP")
          : catalog;

  const scored = scopedRows
    .map((row) => ({
      row,
      score: scoreResourceMatch(
        { ...row, seoMetadataJson: row.seoSearchText },
        q
      ),
    }))
    .filter((entry) => entry.score > 0);

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (
      b.row.downloadCount - a.row.downloadCount ||
      (b.row.yearPublished ?? 0) - (a.row.yearPublished ?? 0) ||
      new Date(b.row.createdAt).getTime() - new Date(a.row.createdAt).getTime()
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

  return NextResponse.json(
    {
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
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    }
  );
}
