import { BRAND } from "./constants";

/**
 * Returns the canonical production base URL, avoiding ephemeral preview deployment hosts.
 */
export function getSiteBaseUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (explicit) return explicit;

  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim().replace(/\/+$/, "");
  if (prodHost) {
    return prodHost.startsWith("http") ? prodHost : `https://${prodHost}`;
  }

  return "https://sscstudyprephub-rpqv.vercel.app";
}

export function generateOrganizationSchema() {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "EducationalOrganization",
    "@id": `${baseUrl}/#organization`,
    name: BRAND.name,
    alternateName: [BRAND.shortName, "SSC Study Prep Hub", "SSCStudyPrepHub"],
    description: BRAND.heroSubtitle,
    url: baseUrl,
    email: BRAND.supportEmail,
    areaServed: {
      "@type": "Country",
      name: "India",
    },
    knowsAbout: [
      "SSC CGL Tier-I and Tier-II Examination",
      "SSC CHSL Combined Higher Secondary Level",
      "SSC MTS Multi-Tasking Staff",
      "SSC CPO Sub-Inspector Examination",
      "SSC GD Constable",
      "SSC Data Entry Skill Test (DEST) Touch Typing",
      "Previous Year Question Papers (PYQs)",
      "Quantitative Aptitude, English Comprehension, Reasoning, and General Awareness",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "student support",
      email: BRAND.supportEmail,
      availableLanguage: ["English", "Hindi"],
    },
    sameAs: [BRAND.telegramUrl, BRAND.instagramUrl, BRAND.youtubeUrl],
    logo: {
      "@type": "ImageObject",
      url: `${baseUrl}/logo.png`,
      width: 512,
      height: 512,
    },
    image: `${baseUrl}/og-image.png`,
  };
}

export function generateWebSiteSchema() {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${baseUrl}/#website`,
    name: BRAND.name,
    alternateName: [BRAND.shortName, "SSC Study Prep Hub", "sscstudyprephub-rpqv.vercel.app"],
    url: `${baseUrl}/`,
    inLanguage: "en-IN",
    publisher: {
      "@id": `${baseUrl}/#organization`,
    },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${baseUrl}/library?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function generateSpeakableSchema(
  urlPath: string,
  title: string,
  description: string,
  cssSelectors: string[] = ["h1", ".geo-summary", "details summary", "details p"]
) {
  const baseUrl = getSiteBaseUrl();
  const fullUrl = urlPath.startsWith("http") ? urlPath : `${baseUrl}${urlPath}`;
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description,
    url: fullUrl,
    isPartOf: { "@id": `${baseUrl}/#website` },
    about: { "@id": `${baseUrl}/#organization` },
    inLanguage: "en-IN",
    speakable: {
      "@type": "SpeakableSpecification",
      cssSelector: cssSelectors,
    },
  };
}

export function generateItemListSchema(
  name: string,
  items: ReadonlyArray<{ readonly name: string; readonly url: string; readonly description?: string }>
) {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      url: item.url.startsWith("http") ? item.url : `${baseUrl}${item.url}`,
      ...(item.description ? { description: item.description } : {}),
    })),
  };
}

export function generateBreadcrumbSchema(
  items: ReadonlyArray<{ readonly name: string; readonly url: string }>
) {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url.startsWith("http") ? item.url : `${baseUrl}${item.url}`,
    })),
  };
}

export function generateFaqSchema(
  faqs: ReadonlyArray<{ readonly question: string; readonly answer: string }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    })),
  };
}

export function generateCourseSchema() {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Course",
    name: "Complete SSC Touch Typing Masterclass (365+ Lessons)",
    description:
      "Free interactive touch typing course designed for SSC CGL Tier-II DEST, SSC CHSL 35 WPM English & 30 WPM Hindi typing tests, RRB, and central government exams. Master all 10 fingers from scratch to advanced speed.",
    provider: {
      "@type": "Organization",
      name: BRAND.name,
      url: baseUrl,
      logo: `${baseUrl}/logo.png`,
      sameAs: [BRAND.telegramUrl, BRAND.instagramUrl, BRAND.youtubeUrl],
    },
    educationalLevel: "Beginner to Advanced (0 to 50+ WPM)",
    isAccessibleForFree: true,
    inLanguage: "en-IN",
    hasCourseInstance: {
      "@type": "CourseInstance",
      courseMode: "Online",
      courseWorkload: "PT15M per day",
    },
    offers: {
      "@type": "Offer",
      category: "Free",
      price: "0",
      priceCurrency: "INR",
      availability: "https://schema.org/InStock",
    },
    syllabusSections: [
      {
        "@type": "Syllabus",
        name: "Stage 1: Home Row Foundations (Ch. 1-40)",
        description: "Posture, tactile F/J bumps, 8 base finger anchors.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 2: Top Row Expansion (Ch. 41-90)",
        description: "Vowels E, I, U, O and consonants R, T, Y, W, P, Q.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 3: Bottom Row Mastery (Ch. 91-145)",
        description: "Downward curls V, B, M, N, C, X, Z, comma, and period.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 4: Capitalization & Shift Sync (Ch. 146-195)",
        description: "Opposite-hand Shift rules, proper nouns, and polity terms.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 5: Number Row & Common Symbols (Ch. 196-250)",
        description: "Numbers 0-9, administrative punctuation, and math symbols.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 6: SSC High-Frequency Vocabulary (Ch. 251-305)",
        description: "Polity, Constitution, Judiciary, and exam bigrams.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 7: Paragraph Fluency & Endurance (Ch. 306-345)",
        description: "Backspace control, metronome rhythm, and speed pacing.",
      },
      {
        "@type": "Syllabus",
        name: "Stage 8: Authentic SSC CGL & CHSL DEST Simulator (Ch. 346-365+)",
        description: "15-minute 2000 keystroke exam tests with commission error formula.",
      },
    ],
  };
}

export function generateDestExamSchema() {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "SSC CGL & CHSL DEST Typing Test Simulator",
    description:
      "Simulate official Staff Selection Commission Data Entry Skill Test (DEST) with authentic 15-minute 2000 key depressions and 10-minute 1750 key depressions, commission penalty scoring, and pass/fail evaluation.",
    applicationCategory: "EducationalApplication",
    operatingSystem: "Web, Windows, macOS, Android, Linux",
    url: `${baseUrl}/typing/exam`,
    browserRequirements: "Requires modern web browser with JavaScript enabled",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "INR",
      availability: "https://schema.org/InStock",
    },
    creator: {
      "@type": "Organization",
      name: BRAND.name,
      url: baseUrl,
      sameAs: [BRAND.telegramUrl, BRAND.instagramUrl, BRAND.youtubeUrl],
    },
  };
}
