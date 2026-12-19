import { GITHUB_PROFILE, LINKEDIN_PROFILE } from "@/features/finale/links";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { absoluteUrl, siteUrl } from "./siteUrl";

/**
 * Schema.org structured data (Person + WebSite) emitted on the home page.
 * Respects the content rules: no email address and no civilian cities.
 */
export function structuredData(lang: Locale, dict: Pick<Dictionary, "meta" | "hero">) {
  const base = siteUrl();
  const pageUrl = absoluteUrl(`/${lang}`, base);
  const personId = `${base}/#person`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Person",
        "@id": personId,
        name: dict.hero.name,
        jobTitle: dict.hero.role,
        url: pageUrl,
        sameAs: [GITHUB_PROFILE, LINKEDIN_PROFILE],
      },
      {
        "@type": "WebSite",
        "@id": `${base}/#website`,
        name: dict.meta.title,
        description: dict.meta.description,
        url: pageUrl,
        inLanguage: lang,
        author: { "@id": personId },
      },
    ],
  };
}

/** Safe JSON-LD serialization for an inline script tag (escapes `<` to prevent tag breakout). */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
