-- ilovelegal knowledge base (Cloudflare D1)

-- One row per country the agent knows how to build.
CREATE TABLE IF NOT EXISTS countries (
  iso TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL,              -- official | agent-built | community-corrected
  config TEXT NOT NULL,            -- the kb/countries/<iso>.json the run used
  stats TEXT,                      -- last check report (JSON)
  updated_at TEXT
);

-- Raw text of one article in one published snapshot (immutable once fetched).
CREATE TABLE IF NOT EXISTS snapshots (
  iso TEXT NOT NULL,
  article TEXT NOT NULL,
  edition INTEGER NOT NULL,
  status TEXT NOT NULL,            -- ok | absent (article did not exist in that edition)
  url TEXT NOT NULL,
  sha TEXT NOT NULL,
  text TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (iso, article, edition)
);

-- Distinct versions: consecutive identical snapshots merged.
CREATE TABLE IF NOT EXISTS versions (
  iso TEXT NOT NULL,
  article TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  editions TEXT NOT NULL,          -- e.g. "1994–1997"
  url TEXT NOT NULL,
  sha TEXT NOT NULL,
  text TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,  -- orders same-day amendments (the later one wins)
  meta TEXT,                       -- source-specific ids (JSON), e.g. Légifrance ids and the stable label
  PRIMARY KEY (iso, article, valid_from, seq)
);

-- Every agent run and what its checks found.
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  iso TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  report TEXT
);

-- Reader feedback on answers: the loop that corrects the agent.
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  iso TEXT NOT NULL,
  article TEXT,
  version_from TEXT,
  kind TEXT NOT NULL,              -- wrong | confirmed | source
  message TEXT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'   -- open | applied | rejected
);

-- What the agent has learned per country (from the kb file and from feedback).
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  iso TEXT NOT NULL,
  text TEXT NOT NULL,
  origin TEXT NOT NULL,            -- kb | feedback
  created_at TEXT NOT NULL
);
