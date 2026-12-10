-- Contas: o Setor de Compras é a conta principal, as demais são contas de setor.
-- Papéis ficam em public.user_roles, separados dos dados de perfil.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.app_role AS ENUM ('compras', 'setor');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.perfis (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  nome TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

GRANT SELECT ON public.perfis TO authenticated;
GRANT ALL ON public.perfis TO service_role;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

ALTER TABLE public.perfis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS update_perfis_updated_at ON public.perfis;
CREATE TRIGGER update_perfis_updated_at
  BEFORE UPDATE ON public.perfis
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.criar_perfil_nova_conta()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.perfis (id, email, nome)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'nome'), ''), NEW.email, 'Sem nome')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'setor')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_perfil ON auth.users;
CREATE TRIGGER on_auth_user_created_perfil
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.criar_perfil_nova_conta();

INSERT INTO public.perfis (id, email, nome)
SELECT u.id, COALESCE(u.email, ''), COALESCE(u.email, 'Sem nome')
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'setor'
FROM auth.users u
ON CONFLICT (user_id, role) DO NOTHING;

UPDATE public.perfis
SET nome = 'Setor de Compras'
WHERE lower(email) = 'setordecomprastropical@gmail.com';

DELETE FROM public.user_roles
WHERE user_id IN (
  SELECT id FROM auth.users WHERE lower(email) = 'setordecomprastropical@gmail.com'
);

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'compras'
FROM auth.users u
WHERE lower(u.email) = 'setordecomprastropical@gmail.com'
ON CONFLICT (user_id, role) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN auth.users u ON u.id = ur.user_id
    WHERE lower(u.email) = 'setordecomprastropical@gmail.com' AND ur.role = 'compras'
  ) THEN
    RAISE EXCEPTION 'Conta setordecomprastropical@gmail.com não encontrada em auth.users. Nada foi alterado.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_compras()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(auth.uid(), 'compras');
$$;

ALTER TABLE public.requisicoes
  ADD COLUMN IF NOT EXISTS conta_nome TEXT;

UPDATE public.requisicoes r
SET conta_nome = p.nome
FROM public.perfis p
WHERE p.id = r.user_id AND r.conta_nome IS NULL;

CREATE OR REPLACE FUNCTION public.preencher_conta_requisicao()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
  END IF;
  SELECT nome INTO NEW.conta_nome FROM public.perfis WHERE id = NEW.user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS preencher_conta_requisicao ON public.requisicoes;
CREATE TRIGGER preencher_conta_requisicao
  BEFORE INSERT ON public.requisicoes
  FOR EACH ROW EXECUTE FUNCTION public.preencher_conta_requisicao();

CREATE OR REPLACE FUNCTION public.propagar_nome_perfil()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.nome IS DISTINCT FROM OLD.nome THEN
    UPDATE public.requisicoes SET conta_nome = NEW.nome WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS propagar_nome_perfil ON public.perfis;
CREATE TRIGGER propagar_nome_perfil
  AFTER UPDATE OF nome ON public.perfis
  FOR EACH ROW EXECUTE FUNCTION public.propagar_nome_perfil();

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('requisicoes', 'itens_requisicao', 'rastreio', 'opcoes_formulario', 'perfis', 'user_roles')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

ALTER TABLE public.requisicoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_requisicao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rastreio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opcoes_formulario ENABLE ROW LEVEL SECURITY;

CREATE POLICY "user_roles_ler" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_compras());

CREATE POLICY "perfis_ler" ON public.perfis
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_compras());

CREATE POLICY "requisicoes_ler" ON public.requisicoes
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_compras());

CREATE POLICY "requisicoes_criar" ON public.requisicoes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "requisicoes_alterar_compras" ON public.requisicoes
  FOR UPDATE TO authenticated
  USING (public.is_compras())
  WITH CHECK (public.is_compras());

CREATE POLICY "requisicoes_excluir_compras" ON public.requisicoes
  FOR DELETE TO authenticated
  USING (public.is_compras());

CREATE POLICY "itens_ler" ON public.itens_requisicao
  FOR SELECT TO authenticated
  USING (
    public.is_compras() OR EXISTS (
      SELECT 1 FROM public.requisicoes r
      WHERE r.id = itens_requisicao.requisicao_id AND r.user_id = auth.uid()
    )
  );

CREATE POLICY "itens_criar" ON public.itens_requisicao
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_compras() OR EXISTS (
      SELECT 1 FROM public.requisicoes r
      WHERE r.id = itens_requisicao.requisicao_id
        AND r.user_id = auth.uid()
        AND r.status = 'pendente'
    )
  );

CREATE POLICY "itens_alterar_compras" ON public.itens_requisicao
  FOR UPDATE TO authenticated
  USING (public.is_compras())
  WITH CHECK (public.is_compras());

CREATE POLICY "itens_excluir_compras" ON public.itens_requisicao
  FOR DELETE TO authenticated
  USING (public.is_compras());

CREATE POLICY "rastreio_ler" ON public.rastreio
  FOR SELECT TO authenticated
  USING (
    public.is_compras() OR EXISTS (
      SELECT 1 FROM public.requisicoes r
      WHERE r.id = rastreio.requisicao_id AND r.user_id = auth.uid()
    )
  );

CREATE POLICY "rastreio_criar_compras" ON public.rastreio
  FOR INSERT TO authenticated
  WITH CHECK (public.is_compras());

CREATE POLICY "opcoes_ler" ON public.opcoes_formulario
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "opcoes_criar_compras" ON public.opcoes_formulario
  FOR INSERT TO authenticated
  WITH CHECK (public.is_compras());

CREATE POLICY "opcoes_alterar_compras" ON public.opcoes_formulario
  FOR UPDATE TO authenticated
  USING (public.is_compras())
  WITH CHECK (public.is_compras());

CREATE POLICY "opcoes_excluir_compras" ON public.opcoes_formulario
  FOR DELETE TO authenticated
  USING (public.is_compras());

REVOKE EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.is_compras() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_compras() TO authenticated, service_role;