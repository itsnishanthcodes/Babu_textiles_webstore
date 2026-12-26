-- ====================================================================
-- CONTACT MESSAGES (contact form messages + newsletter sign-ups)
-- ====================================================================
CREATE TABLE IF NOT EXISTS contact_messages (
  id         BIGSERIAL PRIMARY KEY,
  kind       VARCHAR(20) NOT NULL CHECK (kind IN ('message', 'newsletter')),
  name       VARCHAR(100),
  phone      VARCHAR(20),
  email      VARCHAR(254),
  message    TEXT,
  handled    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contact_messages_created_at ON contact_messages(created_at DESC);

-- Joining the newsletter twice keeps one row.
CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_messages_newsletter_email
  ON contact_messages(LOWER(email)) WHERE kind = 'newsletter';

-- Only the backend (service role / postgres) can read or write.
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;
GRANT ALL ON contact_messages TO service_role;
GRANT ALL ON contact_messages TO postgres;
GRANT USAGE, SELECT ON SEQUENCE contact_messages_id_seq TO service_role;
