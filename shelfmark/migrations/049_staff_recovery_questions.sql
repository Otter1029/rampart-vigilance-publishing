-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Recovery questions stay hashed. The app role cannot read the table directly.

CREATE TABLE IF NOT EXISTS public.staff_recovery_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.staff_accounts(id) ON DELETE CASCADE,
  slot_no smallint NOT NULL CHECK (slot_no BETWEEN 1 AND 3),
  question_key text NOT NULL CHECK (question_key IN (
    'birth_city',
    'first_school',
    'first_pet',
    'childhood_street',
    'favorite_book'
  )),
  answer_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, slot_no),
  UNIQUE (account_id, question_key)
);

ALTER TABLE public.staff_recovery_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_recovery_questions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.staff_recovery_questions FROM PUBLIC;
REVOKE ALL ON TABLE public.staff_recovery_questions FROM cypressbound_app;
REVOKE ALL ON TABLE public.staff_recovery_questions FROM anon;
REVOKE ALL ON TABLE public.staff_recovery_questions FROM authenticated;

CREATE OR REPLACE FUNCTION app_private.staff_recovery_question_keys(p_email text)
RETURNS TABLE (slot_no smallint, question_key text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT q.slot_no, q.question_key
    FROM public.staff_recovery_questions q
    JOIN public.staff_accounts a ON a.id = q.account_id
   WHERE a.email = lower(btrim(coalesce(p_email, '')))
     AND a.status = 'ACTIVE'
   ORDER BY q.slot_no;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_recovery_answer_hashes(p_email text)
RETURNS TABLE (slot_no smallint, question_key text, answer_hash text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT q.slot_no, q.question_key, q.answer_hash
    FROM public.staff_recovery_questions q
    JOIN public.staff_accounts a ON a.id = q.account_id
   WHERE a.email = lower(btrim(coalesce(p_email, '')))
     AND a.status = 'ACTIVE'
   ORDER BY q.slot_no;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_recovery_keys_for_account(p_account_id uuid)
RETURNS TABLE (slot_no smallint, question_key text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT q.slot_no, q.question_key
    FROM public.staff_recovery_questions q
   WHERE q.account_id = p_account_id
   ORDER BY q.slot_no;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_replace_recovery_questions(
  p_account_id uuid,
  p_keys text[],
  p_hashes text[]
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  key_count integer;
BEGIN
  IF p_account_id IS NULL OR p_keys IS NULL OR p_hashes IS NULL THEN
    RETURN 'invalid';
  END IF;
  key_count := coalesce(array_length(p_keys, 1), 0);
  IF key_count < 2 OR key_count > 3 OR key_count <> coalesce(array_length(p_hashes, 1), 0) THEN
    RETURN 'invalid';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM unnest(p_keys) AS key
     WHERE key NOT IN ('birth_city', 'first_school', 'first_pet', 'childhood_street', 'favorite_book')
  ) THEN
    RETURN 'invalid';
  END IF;
  IF (SELECT count(DISTINCT key) FROM unnest(p_keys) AS key) <> key_count THEN
    RETURN 'invalid';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_hashes) AS hash WHERE hash IS NULL OR hash NOT LIKE 'scrypt$%') THEN
    RETURN 'invalid';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.staff_accounts a WHERE a.id = p_account_id AND a.status = 'ACTIVE') THEN
    RETURN 'missing';
  END IF;

  DELETE FROM public.staff_recovery_questions WHERE account_id = p_account_id;
  INSERT INTO public.staff_recovery_questions (account_id, slot_no, question_key, answer_hash)
  SELECT p_account_id, ordinality::smallint, p_keys[ordinality], p_hashes[ordinality]
    FROM generate_subscripts(p_keys, 1) AS ordinality;
  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION app_private.staff_recovery_question_keys(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_recovery_answer_hashes(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_recovery_keys_for_account(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_replace_recovery_questions(uuid, text[], text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.staff_recovery_question_keys(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_recovery_answer_hashes(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_recovery_keys_for_account(uuid) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_replace_recovery_questions(uuid, text[], text[]) TO cypressbound_app;
