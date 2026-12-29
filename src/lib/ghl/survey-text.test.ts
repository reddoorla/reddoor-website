import { describe, expect, it } from "vitest";
import { DEFAULT_INQUIRY_SURVEY_ID } from "./constants";
import { BOISE_QUESTION_SET_ID, DIGITAL_QUESTION_SET_ID, questionsFor } from "./questions";
import { surveyText } from "./survey-text";

describe("surveyText", () => {
  it.each([DEFAULT_INQUIRY_SURVEY_ID, DIGITAL_QUESTION_SET_ID, BOISE_QUESTION_SET_ID])(
    "has every string survey %s shows now (a new one is added, the old one stays)",
    (id) => {
      const { headings, options } = surveyText(id);
      const questions = questionsFor(id)!;
      expect(questions.map((q) => q.heading).filter((h) => !headings.has(h))).toEqual([]);
      expect(
        questions
          .flatMap((q) => (q.kind === "text" ? [] : q.options))
          .filter((o) => !options.has(o)),
      ).toEqual([]);
    },
  );

  it("knows nothing of a survey this build does not have", () => {
    expect(surveyText("someOtherSurvey").options.size).toBe(0);
  });
});
