-- Excluir uma conta de setor mantém as requisições dela no histórico:
-- user_id vira NULL e o nome do setor continua em conta_nome.
ALTER TABLE public.requisicoes ALTER COLUMN user_id DROP NOT NULL;

DO $$
DECLARE
  fk RECORD;
BEGIN
  -- Remove a(s) FK(s) atual(is) de requisicoes.user_id -> auth.users, seja qual for o nome
  FOR fk IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.requisicoes'::regclass
      AND c.contype = 'f'
      AND a.attname = 'user_id'
  LOOP
    EXECUTE format('ALTER TABLE public.requisicoes DROP CONSTRAINT %I', fk.conname);
  END LOOP;
END $$;

ALTER TABLE public.requisicoes
  ADD CONSTRAINT requisicoes_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;