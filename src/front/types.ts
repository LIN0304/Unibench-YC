/** One line of a scoreboard: what a report printed for one model. */
export interface Row {
  modelId: string;
  model: string;
  maker: string;
  value: string;
  /** How long its bar is, 0 to 1, on the test's own scale from zero. */
  share: number;
}

/** One test in one report: the first scene of the simple Overview. */
export interface Board {
  skill: string;
  test: string;
  testId: string;
  report: string;
  reportId: string;
  url: string;
  date: string;
  /** Models with a number on this test in this report. */
  of: number;
  rows: Row[];
}

export interface FrontTest {
  label: string;
  name: string;
  url: string;
}

export interface FrontData {
  /** Published results in our tables, and the reports they came from. */
  numeric: number;
  reports: number;
  through: string;
  /** When Epoch AI's file and the price pages were read. */
  readAt: string;
  /** The first of the sixty days that count as current, as of `readAt`. */
  from: number;
  /** Every maker, the ones with a row of their own first. */
  makers: string[];
  /** Rows of makers; the last one is shared by the small ones. */
  rows: number;
  tests: FrontTest[];
  /**
   * One line for each model, oldest first: name, maker, release day,
   * dollars for a million tokens written, then its percent on each test. An
   * empty place is a number nobody published.
   */
  models: string[];
  /** The same score at the furthest prices: places in `models`. */
  pair: {
    old: number;
    now: number;
    maker: string;
    page: { name: string; url: string; readAt: string };
  };
}
