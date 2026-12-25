/** One line of the scoreboard: what a report printed for one model. */
export interface Row {
  /** Which square this is, counted through the reports as `field` lists them. */
  square: number;
  modelId: string;
  model: string;
  maker: string;
  value: string;
  /** How long its bar is, 0 to 1, on the test's own scale from zero. */
  share: number;
}

/** One test in one report. */
export interface Board {
  skill: string;
  test: string;
  testId: string;
  report: string;
  reportId: string;
  /** Which ring of the disc the report is. */
  ring: number;
  url: string;
  date: string;
  /** Models with a number on this test in this report. */
  of: number;
  rows: Row[];
}

export interface FrontData {
  numeric: number;
  missing: number;
  reports: number;
  through: string;
  boards: Board[];
  inks: string[];
  /**
   * Every result as one letter, one string per report. The letter is the
   * report's shade ("a" is inks[0]); a capital is a gap, a cell the report
   * leaves without a number.
   */
  field: string[];
}
