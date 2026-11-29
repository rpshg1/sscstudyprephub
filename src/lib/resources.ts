import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAdProviderStatus } from "@/lib/ads/adapter";
import { extractPaymentFields } from "@/lib/resource-payment";
import { scoreResourceMatch } from "@/lib/site-search";
import type { Prisma, ResourceType } from "@prisma/client";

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

/** Compact cached resource entry stored under Data Cache (<2MB safe) for fast SSR & search. */
export interface CachedCatalogEntry extends PublicResource {
  seoSearchText: string;
}

const CATALOG_INDEX_SELECT = {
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
  tagsJson: true,
  subjectsJson: true,
  examRelevanceJson: true,
  genreJson: true,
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

function toTimestampMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function compactSeoSearchJson(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const compact: Record<string, unknown> = {};
    if (Array.isArray(parsed.keywords)) compact.keywords = parsed.keywords.slice(0, 15);
    if (Array.isArray(parsed.seoKeywords)) compact.seoKeywords = parsed.seoKeywords.slice(0, 15);
    if (parsed.pyqMeta && typeof parsed.pyqMeta === "object") {
      compact.pyqMeta = parsed.pyqMeta;
    }
    return JSON.stringify(compact);
  } catch {
    return "";
  }
}

export function toPublicResource(row: PublicResourceRow): PublicResource {
  const { seoMetadataJson, ...rest } = row;
  const { paymentUrl, priceInr } = extractPaymentFields(seoMetadataJson);
  return {
    ...rest,
    paymentUrl,
    priceInr,
  };
}

async function fetchPublishedCatalogFromDb(): Promise<CachedCatalogEntry[]> {
  const rows = await prisma.resource.findMany({
    where: { isPublished: true },
    select: CATALOG_INDEX_SELECT,
    orderBy: [{ createdAt: "desc" }],
  });

  return rows.map((row) => {
    const publicItem = toPublicResource(row);
    const trimmedDesc =
      publicItem.description.length > 260
        ? `${publicItem.description.slice(0, 257)}...`
        : publicItem.description;

    return {
      ...publicItem,
      description: trimmedDesc,
      seoSearchText: compactSeoSearchJson(row.seoMetadataJson),
    };
  });
}

const getCachedCatalogInner = unstable_cache(
  fetchPublishedCatalogFromDb,
  ["published-catalog-index-v1"],
  { revalidate: 120, tags: ["catalog"] }
);

/**
 * Returns the cached published resource catalog index, automatically falling back
 * to a direct DB query if invoked outside a Next.js cache runtime (e.g. CLI scripts/tests).
 */
export async function getCachedPublishedCatalog(): Promise<CachedCatalogEntry[]> {
  try {
    return await getCachedCatalogInner();
  } catch {
    return fetchPublishedCatalogFromDb();
  }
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
 * Queries cached published public resources with PostgreSQL-safe case-insensitive,
 * multi-token, and synonym-aware matching, returning both paginated items and total matched count.
 */
export async function searchPublicResources(
  filters: ResourceFilterInput = {}
): Promise<{ items: PublicResource[]; totalMatched: number }> {
  const catalog = await getCachedPublishedCatalog();

  const qTerm = filters.q?.trim() || "";
  const subjectTerm =
    filters.subject && filters.subject !== "ALL"
      ? filters.subject.trim().toLowerCase()
      : "";
  const takeLimit = filters.take ?? 60;

  let filtered = catalog.filter((item) => {
    if (filters.exam && filters.exam !== "ALL" && item.examCategory !== filters.exam) {
      return false;
    }
    if (filters.type && filters.type !== "ALL") {
      if (item.resourceType !== filters.type) return false;
    } else if (filters.excludeTypes?.length) {
      if (filters.excludeTypes.includes(item.resourceType)) return false;
    }
    if (filters.access && filters.access !== "ALL" && item.accessType !== filters.access) {
      return false;
    }
    if (filters.category && filters.category !== "ALL" && item.category.slug !== filters.category) {
      return false;
    }
    if (subjectTerm) {
      const subMatch =
        item.subject.toLowerCase().includes(subjectTerm) ||
        (item.subjectsJson?.toLowerCase().includes(subjectTerm) ?? false);
      if (!subMatch) return false;
    }
    return true;
  });

  if (qTerm) {
    const scored = filtered
      .map((item) => ({
        item,
        score: scoreResourceMatch(
          {
            ...item,
            seoMetadataJson: item.seoSearchText,
          },
          qTerm
        ),
      }))
      .filter((entry) => entry.score > 0);

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (filters.sort === "popular") {
        return (
          b.item.downloadCount - a.item.downloadCount ||
          toTimestampMs(b.item.createdAt) - toTimestampMs(a.item.createdAt)
        );
      }
      return toTimestampMs(b.item.createdAt) - toTimestampMs(a.item.createdAt);
    });

    filtered = scored.map((entry) => entry.item);
  } else {
    filtered = [...filtered].sort((a, b) => {
      if (filters.sort === "popular") {
        return (
          b.downloadCount - a.downloadCount ||
          toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt)
        );
      }
      return toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt);
    });
  }

  const totalMatched = filtered.length;
  const items: PublicResource[] = filtered.slice(0, takeLimit).map((entry) => {
    const { seoSearchText: _seoSearchText, ...publicFields } = entry;
    void _seoSearchText;
    const previewDesc =
      publicFields.shortDescription ||
      (publicFields.description.length > 220
        ? `${publicFields.description.slice(0, 217)}...`
        : publicFields.description);

    return {
      ...publicFields,
      createdAt: new Date(publicFields.createdAt),
      updatedAt: new Date(publicFields.updatedAt),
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
  const catalog = await getCachedPublishedCatalog();
  const rawRows = catalog.filter((r) => r.resourceType === "PYQ");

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
    if (
      qTrimmed &&
      scoreResourceMatch({ ...row, seoMetadataJson: row.seoSearchText }, qTrimmed) <= 0
    ) {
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
        toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt)
    );
  }

  const totalMatched = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
  const page = Math.max(1, Math.min(totalPages, filters.page ?? 1));
  const start = (page - 1) * pageSize;

  const items: PublicResource[] = filtered.slice(start, start + pageSize).map((row) => {
    const { seoSearchText: _seoSearchText, ...publicFields } = row;
    void _seoSearchText;
    const previewDesc =
      publicFields.shortDescription ||
      (publicFields.description.length > 220
        ? `${publicFields.description.slice(0, 217)}...`
        : publicFields.description);
    return {
      ...publicFields,
      createdAt: new Date(publicFields.createdAt),
      updatedAt: new Date(publicFields.updatedAt),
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
  { revalidate: 300, tags: ["catalog"] }
);

async function fetchPublicResourceDetailRaw(slug: string) {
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
}

const getCachedDetailInner = unstable_cache(
  fetchPublicResourceDetailRaw,
  ["public-resource-detail-v1"],
  { revalidate: 180, tags: ["catalog"] }
);

export const getPublicResourceDetailBySlug = cache(async (slug: string) => {
  try {
    const detail = await getCachedDetailInner(slug);
    if (!detail) return null;
    return {
      ...detail,
      createdAt: new Date(detail.createdAt),
      updatedAt: new Date(detail.updatedAt),
    };
  } catch {
    return fetchPublicResourceDetailRaw(slug);
  }
});
