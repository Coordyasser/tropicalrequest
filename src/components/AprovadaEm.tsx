import { useEffect, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";

interface AprovadaEmProps {
  requisicaoId: number;
  status: string;
}

const ESPERA_NOVA_TENTATIVA_MS = 3000;

// Data e hora da aprovação, lidas do rastreio (a mais recente, se houver mais
// de uma). Requisição pendente não mostra nada.
export const AprovadaEm = ({ requisicaoId, status }: AprovadaEmProps) => {
  const [texto, setTexto] = useState("Carregando...");
  const pendente = status === "pendente";

  useEffect(() => {
    if (pendente) return;
    let ativo = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setTexto("Carregando...");

    const buscar = async (tentarDeNovo: boolean) => {
      const { data, error } = await supabase
        .from("rastreio")
        .select("data_aprovacao")
        .eq("requisicao_id", requisicaoId)
        .not("data_aprovacao", "is", null)
        .order("data_aprovacao", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!ativo) return;
      if (error) {
        console.error("Erro ao buscar horário da aprovação:", error);
        setTexto("Não foi possível carregar");
      } else if (data?.data_aprovacao) {
        setTexto(format(new Date(data.data_aprovacao), "dd/MM/yyyy HH:mm", { locale: ptBR }));
      } else if (tentarDeNovo) {
        // O status muda um instante antes de o rastreio ser gravado
        timer = setTimeout(() => buscar(false), ESPERA_NOVA_TENTATIVA_MS);
      } else {
        setTexto("Não registrado");
      }
    };
    buscar(true);

    return () => {
      ativo = false;
      clearTimeout(timer);
    };
  }, [requisicaoId, pendente]);

  if (pendente) return null;

  return (
    <div>
      <p className="text-sm text-muted-foreground">Aprovada em</p>
      <p className="font-medium">{texto}</p>
    </div>
  );
};
