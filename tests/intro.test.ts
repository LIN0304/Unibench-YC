import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evidence, REPORT, TEST } from "../scripts/intro/evidence";
import timeline from "../scripts/intro/timeline.json";
import front from "../src/front/data.json";
import { scoreObservations } from "../src/lib/modelScores";

const [board] = front.boards;
const [top] = board.rows;

describe("the intro film tells the truth", () => {
  it("shows the front page's own first test, and its top score", () => {
    // The friend's message and what the voice says about it.
    expect(readFileSync("scripts/intro/index.html", "utf8")).toContain(
      `<strong>${top.value}</strong>`,
    );
    expect(top.value).toBe("57.9%");
    expect(board.skill).toBe("Coding");
    // "That's the best one here."
    expect(Math.max(...board.rows.map((row) => row.share))).toBe(top.share);
    // "This one's from OpenAI's own report."
    expect(board.report).toMatch(/^OpenAI /);
    expect(board.url).toMatch(/^https:\/\/openai\.com\//);
  });

  it("shows a score that really is missing, beside three that are not", () => {
    const rows = scoreObservations.filter(
      (o) => o.sourceId === REPORT && o.benchmarkId === TEST,
    );
    expect(board.reportId).toBe(REPORT);
    for (const { modelId, value } of evidence) {
      const row = rows.find((o) => o.modelId === modelId);
      expect(row, modelId).toBeDefined();
      expect(row!.value === null ? null : `${row!.value}%`, modelId).toBe(
        value,
      );
    }
    expect(evidence.filter((tile) => tile.value === null)).toHaveLength(1);
  });

  it("has a voice line inside every scene, and captions with the same words", () => {
    const { cuts, lines } = timeline;
    lines.forEach((line, i) => {
      const next = lines[i + 1]?.at ?? cuts.over;
      expect(line.at + line.for, line.id).toBeLessThanOrEqual(next);
    });
    const captions = readFileSync("public/intro/unibench-intro.vtt", "utf8");
    const said = captions
      .split("\n")
      .filter((line) => line && !/^WEBVTT|-->/.test(line))
      .join(" ");
    expect(said).toBe(lines.map((line) => line.says).join(" "));
  });

  it("is there in both shapes, with a picture to stand before it", () => {
    for (const shape of ["wide", "tall"])
      for (const kind of ["mp4", "jpg"])
        expect(existsSync(`public/intro/unibench-intro-${shape}.${kind}`)).toBe(
          true,
        );
  });
});
