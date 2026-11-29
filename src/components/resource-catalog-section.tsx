import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, Compass, Keyboard, SearchX } from "lucide-react";
import { getCachedActiveCategories, searchPublicResources } from "@/lib/resources";
import { searchSiteQuickMatches } from "@/lib/site-search";
import { SearchBar } from "@/components/search-bar";
import { LibraryFilters } from "@/components/library-filters";
import { ResourceCard } from "@/components/resource-card";
import { Badge } from "@/components/ui/primitives";

export async function ResourceCatalogSection({
  badge,
  badgeTone = "blue",
  title,
  subtitle,
  basePath,
  searchPlaceholder,
  lockedType,
  lockedCategorySlug,
  showCategoryPills = false,
  emptyTitle,
  emptyDescription,
  topSlot,
  searchParams,
}: {
  badge: string;
  badgeTone?: "navy" | "blue" | "slate" | "green" | "amber" | "red";
  title: string;
  subtitle: string;
  basePath: string;
  searchPlaceholder?: string;
  lockedType?: string;
  lockedCategorySlug?: string;
  showCategoryPills?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  topSlot?: ReactNode;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const q = typeof searchParams.q === "string" ? searchParams.q : "";
  const exam = typeof searchParams.exam === "string" ? searchParams.exam : "ALL";
  const category =
    lockedCategorySlug ||
    (typeof searchParams.category === "string" ? searchParams.category : "ALL");
  const subject =
    typeof searchParams.subject === "string" ? searchParams.subject : "ALL";
  const type =
    lockedType || (typeof searchParams.type === "string" ? searchParams.type : "ALL");
  const access = typeof searchParams.access === "string" ? searchParams.access : "ALL";
  const sort = typeof searchParams.sort === "string" ? searchParams.sort : "newest";

  const [categories, searchResult] = await Promise.all([
    getCachedActiveCategories(),
    searchPublicResources({
      q,
      exam,
      category,
      subject,
      type,
      access,
      sort,
      take: basePath === "/library" ? (q.trim() ? 36 : 24) : 60,
    }),
  ]);

  const { items: resources, totalMatched } = searchResult;
  const quickMatches =
    basePath === "/library" && q.trim() ? searchSiteQuickMatches(q, 6) : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Badge tone={badgeTone}>{badge}</Badge>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#101B33]">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">{subtitle}</p>
        </div>

        <div className="w-full lg:max-w-md">
          <SearchBar
            key={q}
            initialQuery={q}
            basePath={basePath}
            placeholder={searchPlaceholder}
          />
        </div>
      </div>

      {topSlot}

      {showCategoryPills && !lockedCategorySlug && (
        <div className="mt-6 flex items-center gap-2 overflow-x-auto pb-2">
          <Link
            href={basePath}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              category === "ALL"
                ? "border-[#101B33] bg-[#101B33] text-white"
                : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
            }`}
          >
            All Categories ({categories.length})
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`${basePath}?category=${cat.slug}`}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                category === cat.slug
                  ? "border-[#2563EB] bg-[#2563EB] text-white"
                  : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-slate-50"
              }`}
            >
              {cat.name}
            </Link>
          ))}
        </div>
      )}

      <div className="mt-4">
        <LibraryFilters
          categories={categories}
          state={{ q, exam, category, type, access, sort }}
          basePath={basePath}
          hideTypeFilter={Boolean(lockedType)}
          hideCategoryFilter={Boolean(lockedCategorySlug)}
        />
      </div>

      {quickMatches.length > 0 && (
        <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
            <Compass className="h-4 w-4" />
            <span>Sections, Typing Lessons &amp; Exam Tools Matching &ldquo;{q.trim()}&rdquo;</span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {quickMatches.map((match) => (
              <Link
                key={match.id}
                href={match.href}
                className="group flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3.5 shadow-2xs transition-all hover:border-[#2563EB] dark:border-slate-800 dark:bg-[#0F172A]"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {match.kind === "TYPING" ? (
                    <Keyboard className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  ) : (
                    <Compass className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <div className="min-w-0">
                    <span className="inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#2563EB] dark:bg-blue-950 dark:text-blue-300">
                      {match.badge}
                    </span>
                    <p className="mt-1 truncate text-sm font-bold text-[#101B33] group-hover:text-[#2563EB] dark:text-white">
                      {match.title}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {match.subtitle}
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#2563EB]" />
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="h-4 w-4 text-[#2563EB]" />
          Showing <strong className="text-[#101B33]">{resources.length}</strong>
          {totalMatched > resources.length ? (
            <> of <strong className="text-[#101B33]">{totalMatched}</strong></>
          ) : null}{" "}
          matching items
        </span>
        {totalMatched > resources.length && q.trim() && (
          <Link
            href={`/pyqs?q=${encodeURIComponent(q.trim())}`}
            className="font-semibold text-[#2563EB] hover:underline"
          >
            Browse all matching PYQs with filters &rarr;
          </Link>
        )}
      </div>

      {resources.length === 0 && quickMatches.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-12 text-center">
          <SearchX className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-4 text-lg font-bold text-[#101B33]">
            {emptyTitle || "No matching study resources found"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            {emptyDescription ||
              "Try clearing one or more filters or explore another SSC section from the top menu."}
          </p>
          <Link
            href={basePath}
            className="mt-5 inline-flex h-10 items-center rounded-lg bg-[#2563EB] px-5 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Reset View
          </Link>
        </div>
      ) : resources.length > 0 ? (
        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {resources.map((resource) => (
            <ResourceCard key={resource.id} resource={resource} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
