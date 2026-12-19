import { afterEach, describe, expect, it, vi } from "vitest";
import { GITHUB_PROFILE, LINKEDIN_PROFILE } from "@/features/finale/links";
import { getDictionary } from "@/i18n/dictionaries";
import { serializeJsonLd, structuredData } from "./structuredData";

afterEach(() => vi.unstubAllEnvs());

describe("structuredData", () => {
  it("emits Person and WebSite graph nodes with canonical locale URL and social profiles", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
    const dict = await getDictionary("es");
    const data = structuredData("es", dict);
    expect(data["@context"]).toBe("https://schema.org");
    expect(data["@graph"]).toHaveLength(2);
    const [person, website] = data["@graph"];
    expect(person).toMatchObject({
      "@type": "Person",
      name: dict.hero.name,
      jobTitle: dict.hero.role,
      url: "https://example.com/es",
      sameAs: [GITHUB_PROFILE, LINKEDIN_PROFILE],
    });
    expect(website).toMatchObject({
      "@type": "WebSite",
      url: "https://example.com/es",
      inLanguage: "es",
      author: { "@id": "https://example.com/#person" },
    });
  });

  it("escapes < in serialized JSON-LD", () => {
    expect(serializeJsonLd({ text: "</script>" })).toBe('{"text":"\\u003c/script>"}');
  });
});
