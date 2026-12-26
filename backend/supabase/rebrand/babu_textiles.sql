-- Rename the old shop's wording stored in the database to Babu Textiles.
--
-- RUN THIS ONLY ON BABU TEXTILES' OWN DATABASE, in the Supabase SQL editor, after the migrations.
-- It is kept out of supabase/migrations on purpose, so `npm run migrate` never runs it
-- against the DSS Dubai Sundar shop's live database.
-- Safe to run more than once: it only touches rows that still hold the old wording.

UPDATE promotions
SET code = 'BABU10', name = 'BABU10 Instant 10% Off', updated_at = NOW()
WHERE code = 'DSS10'
  AND NOT EXISTS (SELECT 1 FROM promotions WHERE code = 'BABU10');

UPDATE products SET vendor = 'BABU TEXTILES' WHERE vendor IN ('DSS', 'DSS TEXTILES');
ALTER TABLE products ALTER COLUMN vendor SET DEFAULT 'BABU TEXTILES';

UPDATE homepage_sections
SET title = REPLACE(REPLACE(title, 'DSS Dubai Sundar', 'Babu Textiles'), 'DSS', 'Babu Textiles'),
    subtitle = REPLACE(REPLACE(REPLACE(REPLACE(subtitle, 'DSS DUBAI SUNDAR', 'BABU TEXTILES'), 'DSS TEXTILES', 'BABU TEXTILES'), 'DSS Dubai Sundar', 'Babu Textiles'), 'DSS Textiles', 'Babu Textiles'),
    display_config = REPLACE(REPLACE(REPLACE(REPLACE(display_config::text, 'DSS DUBAI SUNDAR', 'BABU TEXTILES'), 'DSS TEXTILES', 'BABU TEXTILES'), 'DSS Dubai Sundar', 'Babu Textiles'), 'DSS Textiles', 'Babu Textiles')::jsonb,
    updated_at = NOW()
WHERE title LIKE '%DSS%' OR subtitle LIKE '%DSS%' OR display_config::text LIKE '%DSS%';
