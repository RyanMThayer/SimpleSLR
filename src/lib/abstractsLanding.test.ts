import { describe, expect, it } from "vitest";
import { landingPageAbstract } from "./abstracts";

const ABS =
  "This paper examines how artificial intelligence is applied in enterprise architecture management. Drawing on a systematic review of 48 studies and expert interviews, we identify use cases, enabling capabilities and barriers, and derive a research agenda for practitioners and scholars in the field.";

describe("landingPageAbstract", () => {
  it("reads a Highwire citation_abstract meta tag", () => {
    const html = `<html><head><meta name="citation_title" content="X"><meta name="citation_abstract" content="${ABS}"></head></html>`;
    expect(landingPageAbstract(html)).toBe(ABS);
  });

  it("decodes entities and strips an Abstract label", () => {
    const html = `<meta property="og:description" content="Abstract: ${ABS.replace("and barriers", "&amp; barriers")}">`;
    expect(landingPageAbstract(html)).toContain("capabilities & barriers");
    expect(landingPageAbstract(html)?.startsWith("This paper")).toBe(true);
  });

  it("reads IEEE's embedded metadata", () => {
    const html = `<script>xplGlobal.document.metadata={"title":"X","abstract":"${ABS}","doi":"10.1/x"};</script>`;
    expect(landingPageAbstract(html)).toBe(ABS);
  });

  it("ignores truncated teasers and short descriptions", () => {
    const html = `<meta name="description" content="${ABS.slice(0, 200)}..."><meta name="og:description" content="Read this article on our site.">`;
    expect(landingPageAbstract(html)).toBeNull();
  });
});
