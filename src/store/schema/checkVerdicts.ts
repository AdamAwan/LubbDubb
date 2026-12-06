export const CHECK_VERDICTS_SCHEMA = `
-- Each check's verdict on a pull request's head commit, a row each time it changes, so a check that
-- went red then green with no new commit can be counted. → docs/spec/25-insights.md#flaky-checks
CREATE TABLE IF NOT EXISTS check_verdicts (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  pr       INTEGER NOT NULL,
  check_name TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  status   TEXT NOT NULL,
  at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS check_verdicts_key ON check_verdicts (pr, check_name, head_sha, id);
CREATE INDEX IF NOT EXISTS check_verdicts_at ON check_verdicts (at);
`;
