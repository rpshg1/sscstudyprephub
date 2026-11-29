import type { Metadata } from "next";
import { PyqCatalog } from "@/components/pyq-catalog";
import { listPyqCatalog } from "@/lib/resources";
import {
  generateBreadcrumbSchema,
  generateFaqSchema,
  generateItemListSchema,
  getSiteBaseUrl,
} from "@/lib/seo-schemas";
import { BRAND, formatExamLabel } from "@/lib/constants";

const baseUrl = getSiteBaseUrl();

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const exam = typeof sp.exam === "string" && sp.exam !== "ALL" ? sp.exam : "";
  const year =
    typeof sp.year === "string" && /^\d{4}$/.test(sp.year) ? sp.year : "";
  const tier = typeof sp.tier === "string" && sp.tier !== "ALL" ? sp.tier : "";

  const examLabel = exam ? formatExamLabel(exam) : "SSC CGL, CHSL, MTS & CPO";
  const prefixParts = [exam ? examLabel : "SSC", year, tier].filter(Boolean);
  const title =
    prefixParts.length > 1 || exam
      ? `${prefixParts.join(" ")} Previous Year Question Papers (PYQs)`
      : "SSC Previous Year Question Papers (PYQs 2017–2024)";

  const description = `Download official TCS shift-wise ${examLabel}${year ? ` ${year}` : ""}${tier ? ` ${tier}` : ""} previous year solved question papers categorized by exam, year & shift on SSPH.`;

  const canonicalPath =
    exam && !year && !tier && !q
      ? `/pyqs?exam=${encodeURIComponent(exam)}`
      : "/pyqs";

  return {
    title,
    description: description.slice(0, 158),
    keywords: [
      `${exam ? examLabel : "SSC CGL"} previous year question papers PDF`,
      "SSC CHSL PYQ solved papers 2017 2024 download",
      "SSC CGL Tier 1 Tier 2 shift wise question papers PDF",
      "TCS pattern SSC question papers PDF with solutions",
      "SSC MTS CPO GD previous year solved papers",
      "SSC maths English reasoning PYQ PDF download",
    ],
    alternates: { canonical: canonicalPath },
    robots: q ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: `${title} | SSPH`,
      description: description.slice(0, 158),
      url: `${baseUrl}${canonicalPath}`,
      type: "website",
      images: [
        {
          url: `${baseUrl}/og-image.png`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | SSPH`,
      description: description.slice(0, 158),
      images: [`${baseUrl}/og-image.png`],
    },
  };
}

const PYQS_FAQS = [
  {
    question: "Why are previous year question papers (PYQs) essential for SSC exams?",
    answer:
      "TCS frequently repeats question concepts, idioms, grammar rules, and mathematical problem archetypes across SSC shifts. Practicing authentic PYQs familiarizes you with time management, question distribution, and the exact difficulty level of Tier-I and Tier-II.",
  },
  {
    question: "How many years of PYQs should I solve for SSC CGL 2026/2027?",
    answer:
      "Aspirants are strongly recommended to solve all TCS-conducted shifts from 2017–2024 to the latest cycle. This covers over 6,000+ authentic questions across Quantitative Aptitude, English Comprehension, Reasoning, and General Awareness.",
  },
  {
    question: "Are solutions and answer keys included with the PYQ PDFs?",
    answer:
      "Yes, the PYQ sets indexed on SSPH include verified commission answer keys along with step-by-step mathematical explanations and grammatical rationales.",
  },
];

export default async function PyqsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const exam = typeof sp.exam === "string" ? sp.exam : "ALL";
  const yearNum =
    typeof sp.year === "string" && /^\d{4}$/.test(sp.year)
      ? Number(sp.year)
      : null;
  const tier = typeof sp.tier === "string" ? sp.tier : "ALL";
  const sort = typeof sp.sort === "string" ? sp.sort : "newest";
  const pageNum =
    typeof sp.page === "string" && Number(sp.page) > 0 ? Number(sp.page) : 1;

  const catalog = await listPyqCatalog({
    q,
    exam,
    year: yearNum,
    tier,
    sort,
    page: pageNum,
    pageSize: 24,
  });

  const breadcrumbs = generateBreadcrumbSchema([
    { name: "Home", url: "/" },
    { name: "Previous Year Papers", url: "/pyqs" },
  ]);

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "SSC Previous Year Question Papers (PYQs) Library",
    description:
      "Solved shift papers and chapter-wise question compilations for SSC CGL, CHSL, MTS, and CPO examinations.",
    url: `${baseUrl}/pyqs`,
    provider: {
      "@type": "Organization",
      name: BRAND.name,
      url: baseUrl,
    },
  };

  const faqSchema = generateFaqSchema(PYQS_FAQS);
  const itemListSchema = generateItemListSchema(
    "Solved SSC Previous Year Question Papers",
    catalog.items.slice(0, 12).map((item) => ({
      name: item.title,
      url: `/resources/${item.slug}`,
    }))
  );
  const schemas = [breadcrumbs, collectionSchema, itemListSchema, faqSchema];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schemas) }}
      />
      <PyqCatalog
        catalog={catalog}
        filters={{
          q,
          exam,
          year: yearNum,
          tier,
          sort,
        }}
      />
    </>
  );
}
