import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { BRAND } from "@/lib/constants";
import { Badge, Card } from "@/components/ui/primitives";
import { SocialBadges } from "@/components/social-icons";

export const metadata: Metadata = {
  title: "About SSCSTUDYPREPHUB (SSPH) — Free SSC Library & Typing Hub",
  description:
    "Learn about SSCSTUDYPREPHUB (SSPH), an independent digital library offering free SSC CGL, CHSL, MTS, CPO & GD books, solved PYQs & DEST typing.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-6">
      <div className="flex items-start gap-4">
        <Image
          src="/logo.png"
          alt={`${BRAND.name} (${BRAND.shortName}) logo`}
          width={56}
          height={56}
          priority
          className="h-14 w-14 shrink-0 rounded-full shadow-xs ring-1 ring-amber-400/50"
        />
        <div>
          <Badge tone="blue">About Us</Badge>
          <h1 className="mt-2 text-3xl font-extrabold text-[#101B33]">
            About {BRAND.name} ({BRAND.shortName})
          </h1>
          <p className="mt-2 text-base text-slate-600">{BRAND.tagline}</p>
        </div>
      </div>

      <Card className="p-6 sm:p-8 space-y-4 text-sm leading-relaxed text-slate-700">
        <p>
          <strong>{BRAND.name} (SSPH)</strong> is an independent digital study repository
          built to help Indian competitive exam aspirants—specifically candidates
          preparing for <strong>SSC CGL, CHSL, MTS, CPO, and GD</strong>—organize
          syllabus-aligned study notes, previous year practice sets, roadmaps, and current
          affairs digests in one distraction-free hub.
        </p>
        <p>
          All paid subscriptions are currently paused so every aspirant can explore the
          library without membership barriers—available study resources are accessible
          for <strong>₹0</strong> directly or through verified ad-supported links.
        </p>
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs text-[#101B33]">
          <strong>Independence Notice:</strong> {BRAND.disclaimerShort}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="font-bold text-[#101B33] dark:text-white mb-2">
            Join Our Aspirant Community ({BRAND.socialHandle}):
          </p>
          <SocialBadges size="md" />
        </div>

        <div className="pt-2 flex flex-wrap gap-4">
          <Link href="/books" className="font-semibold text-[#2563EB] hover:underline">
            Explore Study Books →
          </Link>
          <Link href="/typing" className="font-semibold text-[#2563EB] hover:underline">
            Touch Typing Masterclass →
          </Link>
          <Link href="/contact" className="font-semibold text-[#2563EB] hover:underline">
            Contact Support →
          </Link>
        </div>
      </Card>
    </div>
  );
}
