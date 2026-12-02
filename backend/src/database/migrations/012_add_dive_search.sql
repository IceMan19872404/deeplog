-- Logbook search (TD-045): search_fold() lowers text and removes accents, so
-- "medes" finds "Illes Medes" and "jose" finds "José". It uses the unaccent
-- contrib extension (trusted since PostgreSQL 13, so the database owner can
-- create it; it ships with the postgres:16 images). Where the extension
-- cannot be created, search_fold() falls back to translate() over the
-- Spanish, Catalan, French and Portuguese accented letters.
DO $migration$
DECLARE
  extension_schema TEXT;
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS unaccent;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'unaccent is not available (%): search_fold() uses translate()', SQLERRM;
  END;

  SELECT namespace.nspname INTO extension_schema
    FROM pg_extension extension
    JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
   WHERE extension.extname = 'unaccent';

  IF extension_schema IS NOT NULL THEN
    EXECUTE format(
      'CREATE OR REPLACE FUNCTION search_fold(value TEXT) RETURNS TEXT
         LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS %L',
      format(
        'SELECT lower(%I.unaccent(%L::regdictionary, value))',
        extension_schema,
        quote_ident(extension_schema) || '.unaccent'
      )
    );
  ELSE
    CREATE OR REPLACE FUNCTION search_fold(value TEXT) RETURNS TEXT
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $fold$
        SELECT lower(translate(
          value,
          'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç',
          'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc'
        ))
      $fold$;
  END IF;
END
$migration$;

-- The buddy filter and the text search look buddies up by dive; the
-- dive_buddies_dive_idx index already covers that. Everything else filters
-- one user's dives, which dives_user_date_idx narrows first: a personal
-- logbook holds hundreds of rows, not millions, so no trigram index is needed.
