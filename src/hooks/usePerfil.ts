import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Papel = "compras" | "setor";

export interface Perfil {
  id: string;
  email: string;
  nome: string;
  papel: Papel;
}

export const PERFIL_QUERY_KEY = ["perfil"] as const;

/**
 * Perfil da conta logada. A conta do Setor de Compras é a principal
 * (papel "compras" em user_roles); as demais são contas de setor.
 *
 * Esconder botões aqui é só conforto: quem impede uma conta de setor de
 * aprovar, editar ou ver requisições dos outros são as regras do banco.
 * Enquanto carrega, ou se o perfil não vier, a tela se comporta como setor
 * (o modo mais restrito).
 */
export function usePerfil() {
  const query = useQuery({
    queryKey: PERFIL_QUERY_KEY,
    staleTime: Infinity,
    queryFn: async (): Promise<Perfil | null> => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;

      const [perfilRes, papeisRes] = await Promise.all([
        supabase.from("perfis").select("id, email, nome").eq("id", user.id).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", user.id).limit(10),
      ]);
      if (perfilRes.error) throw perfilRes.error;
      if (papeisRes.error) throw papeisRes.error;
      if (!perfilRes.data) return null;

      const ehCompras = (papeisRes.data || []).some((r) => r.role === "compras");
      return { ...perfilRes.data, papel: ehCompras ? "compras" : "setor" };
    },
  });

  return {
    perfil: query.data ?? null,
    isCompras: query.data?.papel === "compras",
    carregando: query.isLoading,
  };
}
