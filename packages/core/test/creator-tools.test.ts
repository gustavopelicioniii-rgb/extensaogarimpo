import { expect, test } from "vitest";
import { findDisclosures, readTimestamp, suggestAdBreaks, summarizeComments } from "../src/creator-tools";
test("recognizes public statements without matching unrelated mentions",()=>{
  expect(findDisclosures("My favorite brand\nSponsored by Acme\n#publi\nSponsored by Acme")).toEqual(["Sponsored by Acme","#publi"]);
});
test("uses only plausible pauses on eligible videos",()=>{
  expect(readTimestamp("1:02:45")).toBe(3765);
  expect(readTimestamp("1:62:15")).toBeNull();
  expect(suggestAdBreaks(479,[140])).toEqual([]);
  expect(suggestAdBreaks(1000,[99,140,140,320,420,990])).toEqual([140,420]);
});
test("keeps unrecognized sentiment separate and surfaces audience questions",()=>{
  const report=summarizeComments(["Great engine rebuild", "Wrong engine for this model", "Which engine do you prefer?", "1", "Awesome but wrong"]);
  expect(report.sentiments).toEqual({positive:1,negative:1,mixed:1,unclear:2});
  expect(report.repeated).toContainEqual(["engine",3]);
  expect(report.questions).toEqual(["Which engine do you prefer?"]);
});

