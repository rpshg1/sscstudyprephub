import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  FileCheck2,
  Layers,
  RotateCcw,
  SearchX,
} from "lucide-react";
import { formatExamLabel } from "@/lib/constants";
import type { PyqCatalogResult } from "@/lib/resources";
import { SearchBar } from "@/components/search-bar";
import { ResourceCard } from "@/components/resource-card";
import { Badge } from "@/components/ui/primitives";

function buildPyqHref(params: {
  exam?: string;
  year?: number | null;
  tier?: string;
  q?: string;
  sort?: string;
  page?: number;
}) {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.exam && params.exam !== "ALL") sp.set("exam", params.exam);
  if (params.year) sp.set("year", String(params.year));
  if (params.tier && params.tier !== "ALL") sp.set("tier", params.tier);
  if (params.sort && params.sort !== "newest") sp.set("sort", params.sort);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `/pyqs?${qs}` : "/pyqs";
}

const EXAM_DESCRIPTIONS: Record<string, string> = {
  SSC_CGL: "Combined Graduate Level • Tier-I & Tier-II",
  SSC_CHSL: "10+2 Higher Secondary • Tier-I & Tier-II",
  SSC_MTS: "Multi-Tasking Staff • Shift Papers",
  SSC_CPO: "Delhi Police & CAPF SI • Paper-I & II",
  SSC_GD: "Constable GD • Solved Shift PDFs",
  UPSSSC_PET: "UP Preliminary Eligibility Test Papers",
  RRB_NTPC: "Railway NTPC • CBT-1 & CBT-2 Papers",
  ALL_SSC: "Combined SSC & Govt Exam Papers",
};

export function PyqCatalog({
  catalog,
  filters,
}: {
  catalog: PyqCatalogResult;
  filters: {
    q: string;
    exam: string;
    year: number | null;
    tier: string;
    sort: string;
  };
}) {
  const hasActiveFilter = Boolean(
    filters.q ||
      (filters.exam && filters.exam !== "ALL") ||
      filters.year ||
      (filters.tier && filters.tier !== "ALL") ||
      filters.sort !== "newest"
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Header + Search */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Badge tone="blue">Solved Shift &amp; Tier Archive</Badge>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#101B33] dark:text-white">
            Previous Year Question Papers (PYQs)
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Browse authentic TCS-pattern solved question papers auto-categorized by examination, year, tier, and shift.
          </p>
        </div>

        <div className="w-full lg:max-w-md">
          <SearchBar
            key={filters.q}
            initialQuery={filters.q}
            basePath="/pyqs"
            placeholder="Search by exam, date, shift, or paper..."
          />
        </div>
      </div>

      {/* Exam Category Summary Cards */}
      {catalog.totalAllPyqs > 0 && (
        <div className="mt-7">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <Layers className="h-3.5 w-3.5 text-[#2563EB]" />
              Browse by Examination
            </span>
            {hasActiveFilter && (
              <Link
                href="/pyqs"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                Reset all filters
              </Link>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Link
              href={buildPyqHref({ q: filters.q, sort: filters.sort })}
              className={`rounded-xl border p-3.5 transition-all ${
                filters.exam === "ALL"
                  ? "border-[#2563EB] bg-blue-50/70 ring-1 ring-[#2563EB] dark:bg-blue-950/40"
                  : "border-[#E2E8F0] bg-white hover:border-[#2563EB] dark:border-slate-800 dark:bg-slate-900"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#101B33] dark:text-white">
                  All Exams
                </span>
                <Badge tone={filters.exam === "ALL" ? "blue" : "slate"}>
                  {catalog.totalAllPyqs}
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Complete PYQ PDF archive
              </p>
            </Link>

            {catalog.examCounts.map(({ examCategory, count }) => {
              const active = filters.exam === examCategory;
              return (
                <Link
                  key={examCategory}
                  href={buildPyqHref({
                    exam: examCategory,
                    q: filters.q,
                    sort: filters.sort,
                  })}
                  className={`rounded-xl border p-3.5 transition-all ${
                    active
                      ? "border-[#2563EB] bg-blue-50/70 ring-1 ring-[#2563EB] dark:bg-blue-950/40"
                      : "border-[#E2E8F0] bg-white hover:border-[#2563EB] dark:border-slate-800 dark:bg-slate-900"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#101B33] dark:text-white truncate">
                      {formatExamLabel(examCategory)}
                    </span>
                    <Badge tone={active ? "blue" : "slate"}>{count}</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 line-clamp-1">
                    {EXAM_DESCRIPTIONS[examCategory] || "Solved official papers"}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Year, Tier & Sort Filter Bar */}
      {(catalog.availableYears.length > 0 || catalog.availableTiers.length > 0) && (
        <div className="mt-5 rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          {catalog.availableYears.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 mr-1">
                <Calendar className="h-3.5 w-3.5 text-[#2563EB]" />
                Year:
              </span>
              <Link
                href={buildPyqHref({
                  exam: filters.exam,
                  tier: filters.tier,
                  q: filters.q,
                  sort: filters.sort,
                })}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  !filters.year
                    ? "border-[#101B33] bg-[#101B33] text-white"
                    : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
                }`}
              >
                All Years
              </Link>
              {catalog.availableYears.map((yr) => (
                <Link
                  key={yr}
                  href={buildPyqHref({
                    exam: filters.exam,
                    year: yr,
                    tier: filters.tier,
                    q: filters.q,
                    sort: filters.sort,
                  })}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    filters.year === yr
                      ? "border-[#2563EB] bg-[#2563EB] text-white"
                      : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
                  }`}
                >
                  {yr}
                </Link>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 mr-1">
                <FileCheck2 className="h-3.5 w-3.5 text-[#2563EB]" />
                Tier:
              </span>
              <Link
                href={buildPyqHref({
                  exam: filters.exam,
                  year: filters.year,
                  tier: "ALL",
                  q: filters.q,
                  sort: filters.sort,
                })}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  filters.tier === "ALL"
                    ? "border-[#101B33] bg-[#101B33] text-white"
                    : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
                }`}
              >
                All Tiers
              </Link>
              {(catalog.availableTiers.length > 0
                ? catalog.availableTiers
                : ["Tier-I", "Tier-II"]
              ).map((tierName) => (
                <Link
                  key={tierName}
                  href={buildPyqHref({
                    exam: filters.exam,
                    year: filters.year,
                    tier: tierName,
                    q: filters.q,
                    sort: filters.sort,
                  })}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    filters.tier === tierName
                      ? "border-[#2563EB] bg-[#2563EB] text-white"
                      : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
                  }`}
                >
                  {tierName}
                </Link>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-500">Order:</span>
              {[
                { id: "newest", label: "Newest" },
                { id: "popular", label: "Most Downloaded" },
                { id: "oldest", label: "Oldest" },
              ].map((s) => (
                <Link
                  key={s.id}
                  href={buildPyqHref({
                    exam: filters.exam,
                    year: filters.year,
                    tier: filters.tier,
                    q: filters.q,
                    sort: s.id,
                  })}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    filters.sort === s.id
                      ? "bg-blue-50 text-[#2563EB]"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {s.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Result Count */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="h-4 w-4 text-[#2563EB]" />
          Showing <strong className="text-[#101B33] dark:text-white">{catalog.items.length}</strong>{" "}
          of <strong className="text-[#101B33] dark:text-white">{catalog.totalMatched}</strong>{" "}
          matching PYQ PDFs
        </span>
        {catalog.totalPages > 1 && (
          <span>
            Page <strong>{catalog.page}</strong> of <strong>{catalog.totalPages}</strong>
          </span>
        )}
      </div>

      {/* Results Grid or Empty State */}
      {catalog.items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-12 text-center">
          <SearchX className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-4 text-lg font-bold text-[#101B33]">
            No PYQ papers match these filters
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Try clearing the year, tier, or search filter, or browse SSC books and roadmaps.
          </p>
          <Link
            href="/pyqs"
            className="mt-5 inline-flex h-10 items-center rounded-lg bg-[#2563EB] px-5 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Reset PYQ Filters
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {catalog.items.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} />
            ))}
          </div>

          {catalog.totalPages > 1 && (
            <nav
              aria-label="PYQ pagination"
              className="mt-10 flex flex-wrap items-center justify-center gap-2"
            >
              {catalog.page > 1 ? (
                <Link
                  href={buildPyqHref({
                    ...filters,
                    page: catalog.page - 1,
                  })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-semibold text-[#172033] hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </Link>
              ) : (
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-slate-50 px-3.5 text-xs font-semibold text-slate-400">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </span>
              )}

              {Array.from({ length: catalog.totalPages }, (_, idx) => idx + 1)
                .filter(
                  (p) =>
                    p === 1 ||
                    p === catalog.totalPages ||
                    Math.abs(p - catalog.page) <= 2
                )
                .map((p, idx, arr) => {
                  const prev = arr[idx - 1];
                  const showEllipsis = prev && p - prev > 1;
                  return (
                    <span key={p} className="inline-flex items-center gap-2">
                      {showEllipsis && (
                        <span className="px-1 text-xs text-slate-400">…</span>
                      )}
                      <Link
                        href={buildPyqHref({ ...filters, page: p })}
                        className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          p === catalog.page
                            ? "border-[#2563EB] bg-[#2563EB] text-white"
                            : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
                        }`}
                      >
                        {p}
                      </Link>
                    </span>
                  );
                })}

              {catalog.page < catalog.totalPages ? (
                <Link
                  href={buildPyqHref({
                    ...filters,
                    page: catalog.page + 1,
                  })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-semibold text-[#172033] hover:bg-slate-50"
                >
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-slate-50 px-3.5 text-xs font-semibold text-slate-400">
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
