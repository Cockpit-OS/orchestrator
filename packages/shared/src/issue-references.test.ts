import { describe, expect, it } from "vitest";
import {
  buildIssueReferenceHref,
  extractIssueReferenceIdentifiers,
  findIssueReferenceMatches,
  normalizeIssueIdentifier,
  parseIssueReferenceHref,
} from "./issue-references.js";

describe("issue references", () => {
  it("normalizes identifiers to uppercase", () => {
    expect(normalizeIssueIdentifier("orc-123")).toBe("ORC-123");
    expect(normalizeIssueIdentifier("pc1a2-7")).toBe("PC1A2-7");
    expect(normalizeIssueIdentifier("not-an-issue")).toBeNull();
  });

  it("parses relative and absolute issue hrefs", () => {
    expect(parseIssueReferenceHref("/issues/ORC-123")).toEqual({ identifier: "ORC-123" });
    expect(parseIssueReferenceHref("/ORC/issues/orc-456")).toEqual({ identifier: "ORC-456" });
    expect(parseIssueReferenceHref("https://orchestrator.example.test/ORC/issues/orc-789#comment-1")).toEqual({
      identifier: "ORC-789",
    });
    expect(parseIssueReferenceHref("https://orchestrator.example.test/projects/ORC-789")).toBeNull();
  });

  it("builds canonical issue hrefs", () => {
    expect(buildIssueReferenceHref("orc-123")).toBe("/issues/ORC-123");
  });

  it("finds identifiers and issue paths in plain text", () => {
    expect(findIssueReferenceMatches("See ORC-1, /issues/PC1A2-2, and https://x.test/ORC/issues/pc1a2-3.")).toEqual([
      { index: 4, length: 5, identifier: "ORC-1", matchedText: "ORC-1" },
      { index: 11, length: 15, identifier: "PC1A2-2", matchedText: "/issues/PC1A2-2" },
      {
        index: 32,
        length: 33,
        identifier: "PC1A2-3",
        matchedText: "https://x.test/ORC/issues/pc1a2-3",
      },
    ]);
  });

  it("trims unmatched square brackets from issue path tokens", () => {
    expect(findIssueReferenceMatches("See /issues/ORC-123] for context.")).toEqual([
      { index: 4, length: 15, identifier: "ORC-123", matchedText: "/issues/ORC-123" },
    ]);
  });

  it("extracts and dedupes references from markdown", () => {
    expect(extractIssueReferenceIdentifiers("ORC-1 [again](/issues/orc-1) ORC-2")).toEqual(["ORC-1", "ORC-2"]);
  });

  it("ignores inline code and fenced code blocks", () => {
    const markdown = [
      "Use ORC-1 here.",
      "",
      "`ORC-2` should not count.",
      "",
      "```md",
      "ORC-3",
      "/issues/ORC-4",
      "```",
      "",
      "Final /issues/ORC-5 mention.",
    ].join("\n");

    expect(extractIssueReferenceIdentifiers(markdown)).toEqual(["ORC-1", "ORC-5"]);
  });
});
