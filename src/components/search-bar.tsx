"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
  FileText,
  ArrowRight,
  Keyboard,
  Compass,
  BookOpen,
  History,
  Map,
  Loader2,
} from "lucide-react";
import { formatExamLabel, formatResourceTypeLabel } from "@/lib/constants";
import { notifyNavigationStart } from "@/components/navigation-progress";

interface SuggestionItem {
  slug: string;
  title: string;
  subject: string;
  examCategory: string;
  resourceType?: string;
  accessType: string;
  edition?: string | null;
  yearPublished?: number | null;
  categoryName?: string | null;
}

interface QuickMatchItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  kind: "SECTION" | "TYPING" | "EXAM";
  badge: string;
}

interface SuggestionsResponse {
  totalMatchedResources?: number;
  totalMatchedPyqs?: number;
  quickMatches?: QuickMatchItem[];
  resourceGroups?: {
    booksAndNotes?: SuggestionItem[];
    roadmapsAndSyllabus?: SuggestionItem[];
    pyqs?: SuggestionItem[];
  };
  suggestions?: SuggestionItem[];
}

const POPULAR_SEARCH_CHIPS = [
  "SSC CGL",
  "2024 PYQ",
  "Tier 2",
  "Maths",
  "English",
  "Roadmap",
  "Typing",
  "Syllabus",
];

function inferSearchScope(basePath: string): string {
  if (basePath === "/pyqs") return "PYQ";
  if (basePath === "/books") return "BOOK";
  if (basePath === "/roadmaps") return "ROADMAP";
  return "ALL";
}

function SuggestionRow({
  item,
  onSelect,
}: {
  item: SuggestionItem;
  onSelect: () => void;
}) {
  const typeLabel = item.resourceType
    ? formatResourceTypeLabel(item.resourceType)
    : item.categoryName || "Resource";
  const tierMatch = item.edition?.match(/Tier[\s_-]*(I{1,2}|1|2)/i)?.[0];

  return (
    <li>
      <Link
        href={`/resources/${item.slug}`}
        onClick={onSelect}
        className="flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70 transition-colors"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#101B33] dark:text-slate-100">
              {item.title}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-300">
                {typeLabel}
              </span>
              <span>{formatExamLabel(item.examCategory)}</span>
              {item.yearPublished ? <span>• {item.yearPublished}</span> : null}
              {tierMatch ? <span>• {tierMatch}</span> : null}
              {item.subject ? <span className="truncate">• {item.subject}</span> : null}
            </div>
          </div>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
      </Link>
    </li>
  );
}

export function SearchBar({
  initialQuery = "",
  placeholder = "Search books, notes, PYQs, roadmaps, typing...",
  className = "",
  basePath = "/library",
}: {
  initialQuery?: string;
  placeholder?: string;
  className?: string;
  basePath?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [resultState, setResultState] = useState<{
    query: string;
    data: SuggestionsResponse;
  } | null>(null);
  const [settledQuery, setSettledQuery] = useState("");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);

  const scope = inferSearchScope(basePath);
  const trimmed = query.trim();

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/resources/suggestions?q=${encodeURIComponent(trimmed)}&scope=${encodeURIComponent(scope)}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          setSettledQuery(trimmed);
          return;
        }
        const data = (await res.json()) as SuggestionsResponse;
        setResultState({ query: trimmed, data });
        setSettledQuery(trimmed);
      } catch {
        // Ignore aborted fetch
      }
    }, 160);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, scope]);

  const result = resultState?.query === trimmed ? resultState.data : null;
  const loading = trimmed.length >= 2 && settledQuery !== trimmed && result === null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setOpen(false);
    notifyNavigationStart();
    router.push(trimmed ? `${basePath}?q=${encodeURIComponent(trimmed)}` : basePath);
  }

  function handleChipClick(term: string) {
    setQuery(term);
    setOpen(true);
  }

  const quickMatches = trimmed.length >= 2 ? result?.quickMatches ?? [] : [];
  const booksAndNotes = trimmed.length >= 2 ? result?.resourceGroups?.booksAndNotes ?? [] : [];
  const roadmapsAndSyllabus =
    trimmed.length >= 2 ? result?.resourceGroups?.roadmapsAndSyllabus ?? [] : [];
  const pyqs = trimmed.length >= 2 ? result?.resourceGroups?.pyqs ?? [] : [];
  const legacySuggestions =
    booksAndNotes.length === 0 && roadmapsAndSyllabus.length === 0 && pyqs.length === 0
      ? result?.suggestions ?? []
      : [];

  const totalMatchedResources = result?.totalMatchedResources ?? 0;
  const totalMatchedPyqs = result?.totalMatchedPyqs ?? 0;
  const hasAnyResults =
    quickMatches.length > 0 ||
    booksAndNotes.length > 0 ||
    roadmapsAndSyllabus.length > 0 ||
    pyqs.length > 0 ||
    legacySuggestions.length > 0;

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <form
        onSubmit={handleSubmit}
        role="search"
        className="flex w-full items-center rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-sm focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0F172A]"
      >
        <Search className="ml-3 h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder={placeholder}
          aria-label="Search SSC study resources"
          className="h-10 w-full bg-transparent px-3 text-sm text-[#172033] placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
        />
        <button
          type="submit"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors cursor-pointer"
        >
          <span>Search</span>
        </button>
      </form>

      {/* Popular keywords panel when focused on empty query */}
      {open && trimmed.length < 2 && scope === "ALL" && (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 rounded-xl border border-[#E2E8F0] bg-white p-4 text-left shadow-xl dark:border-slate-700 dark:bg-[#0F172A]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Search Everything — Books, PYQs, Roadmaps, Syllabus &amp; Typing
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {POPULAR_SEARCH_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleChipClick(chip)}
                className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#101B33] hover:border-[#2563EB] hover:bg-blue-50 hover:text-[#2563EB] transition-colors cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500"
              >
                <Search className="h-3 w-3 text-slate-400" />
                {chip}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Rich categorized search results panel */}
      {open && trimmed.length >= 2 && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white text-left shadow-xl dark:border-slate-700 dark:bg-[#0F172A]"
        >
          {loading ? (
            <div className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
              <span>Searching books, PYQs, roadmaps &amp; typing for &ldquo;{trimmed}&rdquo;...</span>
            </div>
          ) : !hasAnyResults ? (
            <div className="p-5 text-center">
              <p className="text-sm font-semibold text-[#101B33] dark:text-slate-100">
                No exact matches found for &ldquo;{trimmed}&rdquo;
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try keywords like CGL, CHSL, Maths, English, Roadmap, Syllabus, PYQ, or Typing.
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <Link
                  href="/books"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#101B33] hover:border-[#2563EB] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Browse Books
                </Link>
                <Link
                  href="/pyqs"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#101B33] hover:border-[#2563EB] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Explore PYQs
                </Link>
                <Link
                  href="/typing"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#101B33] hover:border-[#2563EB] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Touch Typing
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="max-h-[68vh] overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {quickMatches.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 bg-[#F8FAFC] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                      <Compass className="h-3.5 w-3.5 text-[#2563EB]" />
                      Sections, Typing &amp; Exam Tools
                    </div>
                    <ul className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {quickMatches.map((item) => (
                        <li key={item.id}>
                          <Link
                            href={item.href}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70 transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              {item.kind === "TYPING" ? (
                                <Keyboard className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                              ) : (
                                <Compass className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="truncate text-sm font-semibold text-[#101B33] dark:text-slate-100">
                                    {item.title}
                                  </p>
                                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                    {item.badge}
                                  </span>
                                </div>
                                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                  {item.subtitle}
                                </p>
                              </div>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {booksAndNotes.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 bg-[#F8FAFC] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                      <BookOpen className="h-3.5 w-3.5 text-[#2563EB]" />
                      Books &amp; Study Notes
                    </div>
                    <ul className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {booksAndNotes.map((item) => (
                        <SuggestionRow
                          key={item.slug}
                          item={item}
                          onSelect={() => setOpen(false)}
                        />
                      ))}
                    </ul>
                  </div>
                )}

                {roadmapsAndSyllabus.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 bg-[#F8FAFC] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                      <Map className="h-3.5 w-3.5 text-emerald-600" />
                      Roadmaps &amp; Syllabus
                    </div>
                    <ul className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {roadmapsAndSyllabus.map((item) => (
                        <SuggestionRow
                          key={item.slug}
                          item={item}
                          onSelect={() => setOpen(false)}
                        />
                      ))}
                    </ul>
                  </div>
                )}

                {pyqs.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between gap-2 bg-[#F8FAFC] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <History className="h-3.5 w-3.5 text-amber-600" />
                        Previous Year Question Papers ({totalMatchedPyqs} found)
                      </span>
                      {totalMatchedPyqs > pyqs.length && (
                        <Link
                          href={`/pyqs?q=${encodeURIComponent(trimmed)}`}
                          onClick={() => setOpen(false)}
                          className="text-[11px] font-bold normal-case text-[#2563EB] hover:underline"
                        >
                          See all {totalMatchedPyqs} PYQs &rarr;
                        </Link>
                      )}
                    </div>
                    <ul className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {pyqs.map((item) => (
                        <SuggestionRow
                          key={item.slug}
                          item={item}
                          onSelect={() => setOpen(false)}
                        />
                      ))}
                    </ul>
                  </div>
                )}

                {legacySuggestions.length > 0 && (
                  <ul className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {legacySuggestions.map((item) => (
                      <SuggestionRow
                        key={item.slug}
                        item={item}
                        onSelect={() => setOpen(false)}
                      />
                    ))}
                  </ul>
                )}
              </div>

              {totalMatchedResources > 0 && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  className="flex w-full items-center justify-center gap-1.5 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs font-semibold text-[#2563EB] hover:bg-blue-50 cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
                >
                  View all {totalMatchedResources} matching PDFs for &ldquo;{trimmed}&rdquo; &rarr;
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
