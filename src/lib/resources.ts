import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAdProviderStatus } from "@/lib/ads/adapter";
import { extractPaymentFields } from "@/lib/resource-payment";
import { scoreResourceMatch } from "@/lib/site-search";
import type { AccessType, ExamCategory, Prisma, ResourceType } from "@prisma/client";

/**
 * Explicitly omits `protectedFileUrl`, `storagePath`, and `adShortlinkUrl`
 * from public listings so storage origins are never leaked in HTML/JSON.
 */
export const PUBLIC_RESOURCE_SELECT = {
  id: true,
  slug: true,
  title: true,
  description: true,
  shortDescription: true,
  examCategory: true,
  resourceType: true,
  subject: true,
  categoryId: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  coverImageUrl: true,
  coverAccent: true,
  fileFormat: true,
  fileSizeLabel: true,
  pageCount: true,
  samplePageCount: true,
  authorSource: true,
  author: true,
  publisher: true,
  yearPublished: true,
  language: true,
  edition: true,
  isbn: true,
  difficulty: true,
  genreJson: true,
  subjectsJson: true,
  examRelevanceJson: true,
  tagsJson: true,
  seoMetadataJson: true,
  accessType: true,
  isPublished: true,
  isFeatured: true,
  isDemo: true,
  downloadCount: true,
  viewCount: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ResourceSelect;

type PublicResourceRow = Prisma.ResourceGetPayload<{
  select: typeof PUBLIC_RESOURCE_SELECT;
}>;

export type PublicResource = Omit<PublicResourceRow, "seoMetadataJson"> & {
  paymentUrl: string | null;
  priceInr: number | null;
};

export function toPublicResource(row: PublicResourceRow): PublicResource {
  const { seoMetadataJson, ...rest } = row;
  const { paymentUrl, priceInr } = extractPaymentFields(seoMetadataJson);
  return {
    ...rest,
    paymentUrl,
    priceInr,
  };
}

export interface ResourceFilterInput {
  q?: string;
  exam?: string;
  category?: string;
  subject?: string;
  type?: string;
  excludeTypes?: ResourceType[];
  access?: string;
  sort?: string;
  take?: number;
}

export async function listPublicResources(filters: ResourceFilterInput = {}) {
  const { items } = await searchPublicResources(filters);
  return items;
}

/**
 * Queries published public resources with PostgreSQL-safe case-insensitive,
 * multi-token, and synonym-aware matching, returning both paginated items and total matched count.
 */
export async function searchPublicResources(
  filters: ResourceFilterInput = {}
): Promise<{ items: PublicResource[]; totalMatched: number }> {
  const where: Prisma.ResourceWhereInput = {
    isPublished: true,
  };

  if (filters.exam && filters.exam !== "ALL") {
    where.examCategory = filters.exam as ExamCategory;
  }

  if (filters.type && filters.type !== "ALL") {
    where.resourceType = filters.type as ResourceType;
  } else if (filters.excludeTypes?.length) {
    where.resourceType = { notIn: filters.excludeTypes };
  }

  if (filters.access && filters.access !== "ALL") {
    where.accessType = filters.access as AccessType;
  }

  if (filters.category && filters.category !== "ALL") {
    where.category = { slug: filters.category };
  }

  const orderBy: Prisma.ResourceOrderByWithRelationInput[] =
    filters.sort === "popular"
      ? [{ downloadCount: "desc" }, { createdAt: "desc" }]
      : [{ createdAt: "desc" }];

  const qTerm = filters.q?.trim() || "";
  const subjectTerm =
    filters.subject && filters.subject !== "ALL" ? filters.subject.trim().toLowerCase() : "";
  const hasTextFilter = Boolean(qTerm || subjectTerm);
  const takeLimit = filters.take ?? 60;

  const rawItems = await prisma.resource.findMany({
    where,
    select: PUBLIC_RESOURCE_SELECT,
    orderBy,
    ...(hasTextFilter ? {} : { take: takeLimit }),
  });

  let matchedRows = rawItems;

  if (subjectTerm) {
    matchedRows = matchedRows.filter(
      (item) =>
        item.subject.toLowerCase().includes(subjectTerm) ||
        (item.subjectsJson?.toLowerCase().includes(subjectTerm) ?? false)
    );
  }

  if (qTerm) {
    const scored = matchedRows
      .map((item) => ({
        item,
        score: scoreResourceMatch(item, qTerm),
      }))
      .filter((entry) => entry.score > 0);

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (filters.sort === "popular") {
        return (
          b.item.downloadCount - a.item.downloadCount ||
          b.item.createdAt.getTime() - a.item.createdAt.getTime()
        );
      }
      return b.item.createdAt.getTime() - a.item.createdAt.getTime();
    });

    matchedRows = scored.map((entry) => entry.item);
  }

  const totalMatched = matchedRows.length;
  const sliced = hasTextFilter ? matchedRows.slice(0, takeLimit) : matchedRows;

  const items = sliced.map((item) => {
    const publicItem = toPublicResource(item);
    const previewDesc =
      publicItem.shortDescription ||
      (publicItem.description.length > 220
        ? `${publicItem.description.slice(0, 217)}...`
        : publicItem.description);
    return {
      ...publicItem,
      description: previewDesc,
    };
  });

  return { items, totalMatched };
}

export async function ensureSyllabusCategory() {
  return prisma.category.upsert({
    where: { slug: "syllabus" },
    update: {},
    create: {
      name: "Syllabus",
      slug: "syllabus",
      description:
        "Official Tier-I and Tier-II exam pattern, marks breakdown, and SSC syllabus PDFs.",
      iconName: "ClipboardList",
      sortOrder: 5,
      isActive: true,
    },
    select: { id: true, name: true, slug: true },
  });
}

export async function ensurePyqCategory() {
  return prisma.category.upsert({
    where: { slug: "previous-year-questions" },
    update: {},
    create: {
      name: "Previous Year Questions",
      slug: "previous-year-questions",
      description:
        "Solved TCS-pattern shift papers and previous year question compilations for SSC & govt exams.",
      iconName: "History",
      sortOrder: 3,
      isActive: true,
    },
    select: { id: true, name: true, slug: true },
  });
}

export interface PyqCatalogResult {
  items: PublicResource[];
  totalMatched: number;
  totalAllPyqs: number;
  page: number;
  totalPages: number;
  pageSize: number;
  examCounts: Array<{ examCategory: string; count: number }>;
  availableYears: number[];
  availableTiers: string[];
}

export async function listPyqCatalog(filters: {
  q?: string;
  exam?: string;
  year?: number | null;
  tier?: string;
  access?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<PyqCatalogResult> {
  const pageSize = Math.max(12, Math.min(48, filters.pageSize ?? 24));
  const rawRows = await prisma.resource.findMany({
    where: {
      isPublished: true,
      resourceType: "PYQ",
    },
    select: PUBLIC_RESOURCE_SELECT,
    orderBy: [{ yearPublished: "desc" }, { createdAt: "desc" }],
  });

  const examCountsMap = new Map<string, number>();
  for (const row of rawRows) {
    examCountsMap.set(
      row.examCategory,
      (examCountsMap.get(row.examCategory) ?? 0) + 1
    );
  }
  const examCounts = Array.from(examCountsMap.entries())
    .map(([examCategory, count]) => ({ examCategory, count }))
    .sort((a, b) => b.count - a.count);

  const selectedExam = filters.exam && filters.exam !== "ALL" ? filters.exam : "ALL";
  const examScopedRows =
    selectedExam === "ALL"
      ? rawRows
      : rawRows.filter((r) => r.examCategory === selectedExam);

  const yearsSet = new Set<number>();
  const tiersSet = new Set<string>();
  for (const r of examScopedRows) {
    if (r.yearPublished && r.yearPublished > 2000) {
      yearsSet.add(r.yearPublished);
    }
    const ed = (r.edition || "").trim();
    if (/tier[\s_-]*(1|i)\b/i.test(ed) || /tier[\s_-]*(1|i)\b/i.test(r.title)) {
      tiersSet.add("Tier-I");
    }
    if (/tier[\s_-]*(2|ii)\b/i.test(ed) || /tier[\s_-]*(2|ii)\b/i.test(r.title)) {
      tiersSet.add("Tier-II");
    }
  }
  const availableYears = Array.from(yearsSet).sort((a, b) => b - a);
  const availableTiers = Array.from(tiersSet).sort();

  const qTrimmed = filters.q?.trim() || "";
  const selectedTier = filters.tier && filters.tier !== "ALL" ? filters.tier : "ALL";
  const selectedAccess = filters.access && filters.access !== "ALL" ? filters.access : "ALL";

  const filtered = examScopedRows.filter((row) => {
    if (filters.year && row.yearPublished !== filters.year) {
      return false;
    }
    if (selectedTier !== "ALL") {
      const ed = row.edition || "";
      const haystack = `${ed} ${row.title}`;
      if (selectedTier === "Tier-I" && !/tier[\s_-]*(1|i)\b/i.test(haystack)) {
        return false;
      }
      if (selectedTier === "Tier-II" && !/tier[\s_-]*(2|ii)\b/i.test(haystack)) {
        return false;
      }
    }
    if (selectedAccess !== "ALL" && row.accessType !== selectedAccess) {
      return false;
    }
    if (qTrimmed && scoreResourceMatch(row, qTrimmed) <= 0) {
      return false;
    }
    return true;
  });

  if (filters.sort === "popular") {
    filtered.sort(
      (a, b) =>
        b.downloadCount - a.downloadCount ||
        (b.yearPublished ?? 0) - (a.yearPublished ?? 0)
    );
  } else if (filters.sort === "oldest") {
    filtered.sort(
      (a, b) =>
        (a.yearPublished ?? 0) - (b.yearPublished ?? 0) ||
        a.title.localeCompare(b.title)
    );
  } else {
    filtered.sort(
      (a, b) =>
        (b.yearPublished ?? 0) - (a.yearPublished ?? 0) ||
        b.createdAt.getTime() - a.createdAt.getTime()
    );
  }

  const totalMatched = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
  const page = Math.max(1, Math.min(totalPages, filters.page ?? 1));
  const start = (page - 1) * pageSize;

  const items = filtered.slice(start, start + pageSize).map((row) => {
    const publicItem = toPublicResource(row);
    const previewDesc =
      publicItem.shortDescription ||
      (publicItem.description.length > 220
        ? `${publicItem.description.slice(0, 217)}...`
        : publicItem.description);
    return {
      ...publicItem,
      description: previewDesc,
    };
  });

  return {
    items,
    totalMatched,
    totalAllPyqs: rawRows.length,
    page,
    totalPages,
    pageSize,
    examCounts,
    availableYears,
    availableTiers,
  };
}

export const getCachedActiveCategories = unstable_cache(
  async () =>
    prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, slug: true },
    }),
  ["active-categories"],
  { revalidate: 300 }
);

export const getPublicResourceDetailBySlug = cache(async (slug: string) => {
  const resource = await prisma.resource.findUnique({
    where: { slug },
    select: {
      ...PUBLIC_RESOURCE_SELECT,
      adShortlinkUrl: true,
      sampleStoragePath: true,
    },
  });

  if (!resource || !resource.isPublished) {
    return null;
  }

  // Return boolean flags & sanitized ad status without leaking storage origins or Drive IDs
  const { adShortlinkUrl, sampleStoragePath, seoMetadataJson, ...rest } = resource;
  const { paymentUrl, priceInr } = extractPaymentFields(seoMetadataJson);
  return {
    ...rest,
    paymentUrl,
    priceInr,
    hasAdShortlink: Boolean(adShortlinkUrl),
    hasSamplePreview: Boolean(sampleStoragePath),
    adProvider: getAdProviderStatus(adShortlinkUrl),
  };
});
