import React, { useState, useEffect } from "react";
import { Layout } from "@/components/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Plus, Trash2, Send, Loader2 } from "lucide-react";
import { useOpcoesFormulario } from "@/hooks/useOpcoesFormulario";
import { ProdutoCombobox } from "@/components/ProdutoCombobox";
import { PinDialog } from "@/components/PinDialog";
import { usePerfil } from "@/hooks/usePerfil";
import { enviarWebhook } from "@/lib/enviarWebhook";

interface Item {
  produto: string;
  unidade: string;
  quantidade: string;
  finalidade: string;
}

// URL do webhook N8N - configurada via variável de ambiente
const N8N_WEBHOOK_URL = import.meta.env.VITE_N8N_WEBHOOK_URL as string;
// Requisições criadas por contas de setor vão para outro webhook. O padrão
// evita depender da variável estar cadastrada na Vercel.
const N8N_SETOR_WEBHOOK_URL =
  (import.meta.env.VITE_N8N_SETOR_WEBHOOK_URL as string | undefined) || "/api/n8n/setor";

const formatFinalidade = (valor: string): string => {
  if (!valor) return "";
  const lower = valor.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

const NovaRequisicao = () => {
  const [solicitante, setSolicitante] = useState("");
  const [localOrigem, setLocalOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [observacao, setObservacao] = useState("");
  const [itens, setItens] = useState<Item[]>([
    { produto: "", unidade: "", quantidade: "", finalidade: "" },
  ]);
  const [loading, setLoading] = useState(false);
  const [showPinDialog, setShowPinDialog] = useState(false);
  const [pendingLocalAction, setPendingLocalAction] = useState<"add" | "remove" | null>(null);
  const [pendingLocalValue, setPendingLocalValue] = useState("");
  const { toast } = useToast();
  const navigate = useNavigate();
  // Só Compras mexe nas listas de locais e produtos (o banco também barra)
  const { perfil, isCompras } = usePerfil();

  const {
    locaisOrigem,
    destinos,
    produtos,
    unidades,
    produtoToFinalidade,
    addOpcao,
    removeOpcao,
  } = useOpcoesFormulario();

  // Preencher solicitante com o nome da conta (setor) ao carregar
  useEffect(() => {
    if (perfil?.nome) {
      setSolicitante((atual) => atual || perfil.nome);
    }
  }, [perfil?.nome]);

  const addItem = () => {
    setItens([...itens, { produto: "", unidade: "", quantidade: "", finalidade: "" }]);
  };

  const removeItem = (index: number) => {
    if (itens.length > 1) {
      setItens(itens.filter((_, i) => i !== index));
    }
  };

  const updateItem = (index: number, field: keyof Item, value: string) => {
    const newItens = [...itens];
    newItens[index][field] = value;
    
    // Auto-preencher finalidade quando produto é selecionado
    if (field === "produto" && value) {
      const finalidadeBruta = produtoToFinalidade[value] || "";
      newItens[index].finalidade = formatFinalidade(finalidadeBruta);
    }
    
    setItens(newItens);
  };

  const handleLocalOrigemChange = async (value: string) => {
    if (value === "__novo__") {
      setPendingLocalAction("add");
      setShowPinDialog(true);
      return;
    }

    if (value === "__remover__") {
      if (!localOrigem) return;
      setPendingLocalAction("remove");
      setShowPinDialog(true);
      return;
    }

    setLocalOrigem(value);
  };

  const handlePinSuccess = async () => {
    if (pendingLocalAction === "add") {
      const novoLocal = window.prompt("Digite o novo local de origem:");
      if (novoLocal && novoLocal.trim()) {
        const novoTrimado = novoLocal.trim();
        const result = await addOpcao("local_origem", novoTrimado);
        if (result.success) {
          setLocalOrigem(novoTrimado);
        } else {
          toast({
            variant: "destructive",
            title: "Erro ao adicionar local de origem",
            description: result.message || "Tente novamente.",
          });
        }
      }
    } else if (pendingLocalAction === "remove" && localOrigem) {
      const result = await removeOpcao("local_origem", localOrigem);
      if (result.success) {
        setLocalOrigem("");
      } else {
        toast({
          variant: "destructive",
          title: "Erro ao remover local de origem",
          description: result.message || "Tente novamente.",
        });
      }
    }
    setPendingLocalAction(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!solicitante || !localOrigem || !destino) {
      toast({
        variant: "destructive",
        title: "Erro",
        description: "Preencha todos os campos obrigatórios",
      });
      return;
    }

    const itemsValidos = itens.filter(
      (item) => item.produto && item.unidade && item.quantidade
    );

    if (itemsValidos.length === 0) {
      toast({
        variant: "destructive",
        title: "Erro",
        description: "Adicione pelo menos um item válido",
      });
      return;
    }

    setLoading(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      // Criar requisição. user_id e conta_nome são confirmados pelo banco
      // (gatilho preencher_conta_requisicao) com a conta logada.
      const { data: requisicao, error: reqError } = await supabase
        .from("requisicoes")
        .insert({
          solicitante,
          local_origem: localOrigem,
          destino,
          observacao,
          status: "pendente",
          user_id: user.id,
        })
        .select()
        .single();

      if (reqError) throw reqError;

      // Inserir itens
      const { error: itensError } = await supabase
        .from("itens_requisicao")
        .insert(
          itemsValidos.map((item) => ({
            requisicao_id: requisicao.id,
            produto: item.produto,
            unidade: item.unidade,
            quantidade: parseFloat(item.quantidade),
          }))
        );

      if (itensError) throw itensError;

      // Cada tipo de conta tem seu webhook no n8n: requisição criada pela
      // conta do Setor de Compras vai para N8N_WEBHOOK_URL; criada por conta
      // de setor, para N8N_SETOR_WEBHOOK_URL. O papel é conferido no banco na
      // hora (não no perfil que a tela carregou, que pode ainda estar
      // carregando).
      const { data: papelCompras } = await supabase
        .from("user_roles")
        .select("id")
        .eq("user_id", user.id)
        .eq("role", "compras")
        .maybeSingle();
      const criadaPorCompras = !!papelCompras;

      // Tenta de novo sozinho se falhar; não bloqueia: a requisição já está salva
      const webhookPayload = {
        requisicao_id: requisicao.id,
        solicitante,
        conta_solicitante: requisicao.conta_nome,
        local_origem: localOrigem,
        destino,
        observacao,
        status: "pendente",
        data_criacao: new Date().toISOString(),
        itens: itemsValidos.map((item) => ({
          produto: item.produto,
          unidade: item.unidade,
          quantidade: item.quantidade,
        })),
      };

      const webhookOk = await enviarWebhook(
        criadaPorCompras ? N8N_WEBHOOK_URL : N8N_SETOR_WEBHOOK_URL,
        webhookPayload
      );

      if (webhookOk) {
        toast({
          title: "Requisição enviada!",
          description: criadaPorCompras
            ? "Sua requisição foi criada com sucesso."
            : `A requisição #${requisicao.id} foi enviada para aprovação do Setor de Compras.`,
        });
      } else {
        toast({
          variant: "destructive",
          title: "Aviso: notificação não enviada",
          description: criadaPorCompras
            ? `A requisição #${requisicao.id} foi salva, mas o envio ao n8n falhou. Confira o n8n.`
            : `A requisição #${requisicao.id} foi salva e já aparece para o Setor de Compras, mas o aviso automático falhou.`,
        });
      }

      navigate("/fila");
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao enviar requisição",
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle className="text-2xl">Nova Requisição</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Solicitante *
                </label>
                <Input
                  value={solicitante}
                  onChange={(e) => setSolicitante(e.target.value)}
                  placeholder="Nome do solicitante"
                  className="rounded-lg"
                />
                {perfil && (
                  <p className="text-xs text-muted-foreground">
                    Enviada pela conta <span className="font-medium">{perfil.nome}</span>
                  </p>
                )}
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Local de Origem *
                  </label>
                  <Select
                    value={localOrigem}
                    onValueChange={handleLocalOrigemChange}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione ou cadastre um local..." />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      {locaisOrigem.map((local) => (
                        <SelectItem key={local} value={local}>
                          {local}
                        </SelectItem>
                      ))}
                      {isCompras && (
                        <SelectItem value="__novo__">
                          + Adicionar novo local...
                        </SelectItem>
                      )}
                      {isCompras && localOrigem && (
                        <SelectItem value="__remover__">
                          Remover local selecionado
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  {isCompras && (
                    <p className="text-xs text-muted-foreground">
                      Use &quot;+ Adicionar novo local...&quot; para incluir um novo
                      local de origem na lista.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Destino *</label>
                  <Select value={destino} onValueChange={setDestino}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione..." />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      {destinos.map((dest) => (
                        <SelectItem key={dest} value={dest}>
                          {dest}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Observação</label>
                <Textarea
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  placeholder="Informações adicionais..."
                  className="min-h-24"
                />
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">Itens</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addItem}
                    className="gap-2"
                  >
                    <Plus className="h-4 w-4" />
                    Adicionar Item
                  </Button>
                </div>

                <div className="space-y-3">
                  {itens.map((item, index) => (
                    <motion.div
                      key={index}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex flex-wrap gap-3 items-end"
                    >
                      <div className="flex-1 min-w-[200px] space-y-2">
                        <label className="text-sm">Produto</label>
                        <ProdutoCombobox
                          value={item.produto}
                          onValueChange={(value) =>
                            updateItem(index, "produto", value)
                          }
                          produtos={produtos}
                          onAddProduto={
                            isCompras
                              ? (nome, finalidade) => addOpcao("produto", nome, finalidade)
                              : undefined
                          }
                          onRemoveProduto={
                            isCompras ? (nome) => removeOpcao("produto", nome) : undefined
                          }
                        />
                      </div>
                      <div className="w-32 space-y-2">
                        <label className="text-sm">Finalidade</label>
                        <Input
                          value={item.finalidade}
                          readOnly
                          disabled
                          placeholder="Automático"
                          className="bg-muted"
                        />
                      </div>
                      <div className="w-28 space-y-2">
                        <label className="text-sm">Unidade</label>
                        <Select
                          value={item.unidade}
                          onValueChange={(value) =>
                            updateItem(index, "unidade", value)
                          }
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="-" />
                          </SelectTrigger>
                          <SelectContent className="bg-popover z-50">
                            {unidades.map((un) => (
                              <SelectItem key={un} value={un}>
                                {un}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="w-24 space-y-2">
                        <label className="text-sm">Quantidade</label>
                        <Input
                          type="number"
                          step="0.01"
                          value={item.quantidade}
                          onChange={(e) =>
                            updateItem(index, "quantidade", e.target.value)
                          }
                          placeholder="0"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon"
                        onClick={() => removeItem(index)}
                        disabled={itens.length === 1}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </motion.div>
                  ))}
                </div>
              </div>

              <Button
                type="submit"
                className="w-full gap-2 shadow-lg"
                size="lg"
                disabled={loading}
              >
                {loading && <Loader2 className="h-5 w-5 animate-spin" />}
                <Send className="h-5 w-5" />
                Enviar Requisição
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* PIN Dialog para Local de Origem */}
        <PinDialog
          acao="geral"
          open={showPinDialog}
          onOpenChange={setShowPinDialog}
          onSuccess={handlePinSuccess}
          title="PIN Necessário"
          description="Digite o PIN para modificar locais de origem"
        />
      </motion.div>
    </Layout>
  );
};

export default NovaRequisicao;
