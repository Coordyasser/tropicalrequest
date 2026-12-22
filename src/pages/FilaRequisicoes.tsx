import { useEffect, useState } from "react";
import { Layout } from "@/components/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useToast } from "@/hooks/use-toast";
import { motion } from "framer-motion";
import { Eye, CheckCircle, RefreshCw, Loader2, FileText, CalendarIcon, X, Edit, Trash2, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PinDialog } from "@/components/PinDialog";
import { LinkDrive } from "@/components/LinkDrive";
import { AprovadaEm } from "@/components/AprovadaEm";
import { usePerfil } from "@/hooks/usePerfil";
import { enviarWebhook } from "@/lib/enviarWebhook";

interface Requisicao {
  id: number;
  solicitante: string;
  conta_nome: string | null;
  destino: string;
  local_origem: string;
  status: string;
  created_at: string;
  observacao: string;
  drive_url: string | null;
}

interface Item {
  id?: string;
  produto: string;
  unidade: string;
  quantidade: number;
}

const actionButtonClass = "h-8 px-2 text-xs gap-1 rounded-full";

// Webhook do n8n para requisições aprovadas
const N8N_APROVACAO_WEBHOOK_URL = import.meta.env.VITE_N8N_APROVACAO_WEBHOOK_URL as string;

const FilaRequisicoes = () => {
  const [requisicoes, setRequisicoes] = useState<Requisicao[]>([]);
  const [selectedReq, setSelectedReq] = useState<Requisicao | null>(null);
  const [itens, setItens] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [generatingId, setGeneratingId] = useState<number | null>(null);
  const [filtroDestino, setFiltroDestino] = useState<string>("todos");
  const [filtroStatus, setFiltroStatus] = useState<string>("todos");
  const [dataInicio, setDataInicio] = useState<Date | undefined>();
  const [dataFim, setDataFim] = useState<Date | undefined>();
  const [editingReq, setEditingReq] = useState<Requisicao | null>(null);
  const [editForm, setEditForm] = useState({
    destino: "",
    local_origem: "",
    observacao: "",
    itens: [] as Item[]
  });
  const [deletingReq, setDeletingReq] = useState<Requisicao | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showPinDialog, setShowPinDialog] = useState(false);
  const [pendingApprovalReq, setPendingApprovalReq] = useState<Requisicao | null>(null);
  const [pendingEditReq, setPendingEditReq] = useState<Requisicao | null>(null);
  const [pendingDeleteReq, setPendingDeleteReq] = useState<Requisicao | null>(null);
  const [pinAction, setPinAction] = useState<"aprovar" | "editar" | "excluir">("aprovar");
  const { toast } = useToast();
  // Compras vê todas e aprova/edita/exclui. Uma conta de setor só recebe
  // do banco as próprias requisições e só consulta.
  const { isCompras } = usePerfil();

  // Lista de destinos únicos
  const destinosUnicos = Array.from(
    new Set(requisicoes.map((req) => req.destino))
  ).sort();

  const fetchRequisicoes = async () => {
    setLoading(true);
    try {
      const data = await fetchAll<Requisicao>((from, to) =>
        supabase
          .from("requisicoes")
          .select("*")
          .order("created_at", { ascending: false })
          .range(from, to)
      );

      setRequisicoes(data);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao carregar requisições",
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGerarPdf = async (req: Requisicao) => {
    setGeneratingId(req.id);
    try {
      const { data: pdfData, error: pdfError } = await supabase.functions.invoke(
        'generate-pdf',
        {
          body: { requisicaoId: req.id }
        }
      );

      if (pdfError) throw pdfError;

      const pdfUrl = (pdfData as any)?.pdfUrl as string | undefined;
      const fileName = (pdfData as any)?.fileName as string | undefined;
      if (pdfUrl) {
        try {
          const response = await fetch(pdfUrl);
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName || `requisicao_${req.id}.pdf`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        } catch {
          window.open(pdfUrl, '_blank');
        }
      }

      toast({
        title: "PDF gerado!",
        description: "O download da ficha foi iniciado.",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao gerar PDF",
        description: error.message,
      });
    } finally {
      setGeneratingId(null);
    }
  };

  useEffect(() => {
    fetchRequisicoes();

    const aplicarAlteracao = (req: Requisicao) => {
      setRequisicoes((prev) => {
        if (prev.some((r) => r.id === req.id)) {
          return prev.map((r) => (r.id === req.id ? { ...r, ...req } : r));
        }
        return [req, ...prev].sort((a, b) => b.created_at.localeCompare(a.created_at));
      });
      setSelectedReq((prev) => (prev?.id === req.id ? { ...prev, ...req } : prev));
    };

    // Mudanças feitas em outra máquina ou pelo n8n (ex.: link do Drive
    // gravado alguns segundos depois da aprovação) aparecem sem recarregar.
    let jaConectou = false;
    const canal = supabase
      .channel("fila-requisicoes")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "requisicoes" }, (payload) =>
        aplicarAlteracao(payload.new as Requisicao)
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "requisicoes" }, (payload) =>
        aplicarAlteracao(payload.new as Requisicao)
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "requisicoes" }, (payload) => {
        const id = (payload.old as { id?: number }).id;
        if (id === undefined) return;
        setRequisicoes((prev) => prev.filter((r) => r.id !== id));
        setSelectedReq((prev) => (prev?.id === id ? null : prev));
      })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // Reconexão: recarrega para pegar o que mudou com o canal fora
        if (jaConectou) fetchRequisicoes();
        jaConectou = true;
      });

    return () => {
      supabase.removeChannel(canal);
    };
  }, []);

  const handleEditarRequisicao = async (req: Requisicao) => {
    try {
      // Buscar itens da requisição
      // eslint-disable-next-line no-restricted-syntax -- limitado a uma requisicao (max ~17 itens), nunca chega perto de 1000
      const { data: itensData, error } = await supabase
        .from("itens_requisicao")
        .select("*")
        .eq("requisicao_id", req.id);

      if (error) throw error;

      setEditingReq(req);
      setEditForm({
        destino: req.destino,
        local_origem: req.local_origem,
        observacao: req.observacao || "",
        itens: itensData?.map(item => ({
          id: item.id,
          produto: item.produto,
          unidade: item.unidade,
          quantidade: Number(item.quantidade)
        })) || []
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao carregar dados",
        description: error.message,
      });
    }
  };

  const handleSalvarEdicao = async () => {
    if (!editingReq) return;

    try {
      setProcessing(true);

      // Atualizar dados da requisição
      const { error: reqError } = await supabase
        .from("requisicoes")
        .update({
          destino: editForm.destino,
          local_origem: editForm.local_origem,
          observacao: editForm.observacao,
        })
        .eq("id", editingReq.id);

      if (reqError) throw reqError;

      // Obter itens atuais
      // eslint-disable-next-line no-restricted-syntax -- limitado a uma requisicao (max ~17 itens), nunca chega perto de 1000
      const { data: itensAtuais } = await supabase
        .from("itens_requisicao")
        .select("id")
        .eq("requisicao_id", editingReq.id);

      const idsAtuais = itensAtuais?.map(i => i.id) || [];
      const idsEditados = editForm.itens.filter(i => i.id).map(i => i.id!);
      
      // Deletar itens removidos
      const idsParaDeletar = idsAtuais.filter(id => !idsEditados.includes(id));
      if (idsParaDeletar.length > 0) {
        const { error: delError } = await supabase
          .from("itens_requisicao")
          .delete()
          .in("id", idsParaDeletar);
        
        if (delError) throw delError;
      }

      // Atualizar itens existentes e inserir novos
      for (const item of editForm.itens) {
        if (item.id) {
          // Atualizar item existente
          const { error: updateError } = await supabase
            .from("itens_requisicao")
            .update({
              produto: item.produto,
              unidade: item.unidade,
              quantidade: item.quantidade,
            })
            .eq("id", item.id);
          
          if (updateError) throw updateError;
        } else {
          // Inserir novo item
          const { error: insertError } = await supabase
            .from("itens_requisicao")
            .insert({
              requisicao_id: editingReq.id,
              produto: item.produto,
              unidade: item.unidade,
              quantidade: item.quantidade,
            });
          
          if (insertError) throw insertError;
        }
      }

      toast({
        title: "Requisição atualizada",
        description: "As alterações foram salvas com sucesso.",
      });

      setEditingReq(null);
      fetchRequisicoes();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao atualizar",
        description: error.message,
      });
    } finally {
      setProcessing(false);
    }
  };

  const viewDetails = async (req: Requisicao) => {
    try {
      // eslint-disable-next-line no-restricted-syntax -- limitado a uma requisicao (max ~17 itens), nunca chega perto de 1000
      const { data, error } = await supabase
        .from("itens_requisicao")
        .select("*")
        .eq("requisicao_id", req.id);

      if (error) throw error;
      setItens(data || []);
      setSelectedReq(req);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao carregar itens",
        description: error.message,
      });
    }
  };

  const requestAprovar = (req: Requisicao) => {
    setPendingApprovalReq(req);
    setPinAction("aprovar");
    setShowPinDialog(true);
  };

  const requestEditar = (req: Requisicao) => {
    setPendingEditReq(req);
    setPinAction("editar");
    setShowPinDialog(true);
  };

  const requestExcluir = (req: Requisicao) => {
    setPendingDeleteReq(req);
    setPinAction("excluir");
    setShowPinDialog(true);
  };

  const handlePinSuccess = () => {
    if (pinAction === "aprovar" && pendingApprovalReq) {
      handleAprovar(pendingApprovalReq);
      setPendingApprovalReq(null);
    } else if (pinAction === "editar" && pendingEditReq) {
      handleEditarRequisicao(pendingEditReq);
      setPendingEditReq(null);
    } else if (pinAction === "excluir" && pendingDeleteReq) {
      // Abre a confirmação "Tem certeza?"; só ela exclui de fato
      setDeletingReq(pendingDeleteReq);
      setPendingDeleteReq(null);
    }
  };

  const handleAprovar = async (req: Requisicao) => {
    setProcessing(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      // Generate PDF
      const { data: pdfData, error: pdfError } = await supabase.functions.invoke(
        'generate-pdf',
        {
          body: { requisicaoId: req.id }
        }
      );

      if (pdfError) throw pdfError;

      // Disparar download do PDF gerado
      const pdfUrl = (pdfData as any)?.pdfUrl as string | undefined;
      const fileName = (pdfData as any)?.fileName as string | undefined;
      if (pdfUrl) {
        try {
          const response = await fetch(pdfUrl);
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName || `requisicao_${req.id}.pdf`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        } catch {
          // Fallback: abre em nova aba caso o download direto falhe
          window.open(pdfUrl, '_blank');
        }
      }

      // Atualizar status
      const { error: updateError } = await supabase
        .from("requisicoes")
        .update({ status: "aprovada" })
        .eq("id", req.id);

      if (updateError) throw updateError;

      // Criar rastreio
      const { error: rastreioError } = await supabase
        .from("rastreio")
        .insert({
          requisicao_id: req.id,
          aprovado_por: user.email,
          observacao: "Requisição aprovada e PDF gerado",
        });

      if (rastreioError) throw rastreioError;

      // Buscar itens da requisição para enviar no webhook
      // eslint-disable-next-line no-restricted-syntax -- limitado a uma requisicao (max ~17 itens), nunca chega perto de 1000
      const { data: itensData, error: itensError } = await supabase
        .from("itens_requisicao")
        .select("produto, unidade, quantidade")
        .eq("requisicao_id", req.id);

      if (itensError) throw itensError;

      // Enviar dados da requisição aprovada para o n8n (tenta de novo sozinho
      // se falhar; não bloqueia: a aprovação já está salva)
      const payload = {
        id: req.id,
        solicitante: req.solicitante,
        conta_solicitante: req.conta_nome,
        destino: req.destino,
        local_origem: req.local_origem,
        status: "aprovada",
        observacao: req.observacao,
        data_criacao: req.created_at,
        aprovado_por: user.email,
        pdf_url: pdfUrl,
        pdf_file_name: fileName,
        itens: (itensData || []).map((item) => ({
          produto: item.produto,
          unidade: item.unidade,
          quantidade: item.quantidade,
        })),
      };

      const webhookOk = await enviarWebhook(N8N_APROVACAO_WEBHOOK_URL, payload);

      if (webhookOk) {
        toast({
          title: "Requisição aprovada!",
          description: "PDF gerado com sucesso e registrado no rastreio.",
        });
      } else {
        toast({
          variant: "destructive",
          title: "Aviso: envio ao n8n falhou",
          description: `A requisição #${req.id} foi aprovada, mas o envio ao n8n falhou (o PDF não vai para o Drive automaticamente). Confira o n8n.`,
        });
      }

      setSelectedReq(null);
      fetchRequisicoes();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao aprovar requisição",
        description: error.message,
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleExcluirRequisicao = async () => {
    if (!deletingReq) return;
    
    setDeleting(true);
    try {
      // Primeiro deletar os itens da requisição
      const { error: itensError } = await supabase
        .from("itens_requisicao")
        .delete()
        .eq("requisicao_id", deletingReq.id);

      if (itensError) throw itensError;

      // Depois deletar a requisição
      const { error: reqError } = await supabase
        .from("requisicoes")
        .delete()
        .eq("id", deletingReq.id);

      if (reqError) throw reqError;

      toast({
        title: "Requisição excluída",
        description: `A requisição #${deletingReq.id} foi excluída com sucesso.`,
      });

      setDeletingReq(null);
      fetchRequisicoes();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erro ao excluir requisição",
        description: error.message,
      });
    } finally {
      setDeleting(false);
    }
  };

  // Filtrar requisições
  const requisicoesFiltered = requisicoes.filter((req) => {
    // Filtro por destino
    if (filtroDestino !== "todos" && req.destino !== filtroDestino) {
      return false;
    }

    // Filtro por status
    if (filtroStatus !== "todos" && req.status !== filtroStatus) {
      return false;
    }

    // Filtro por data
    const dataReq = new Date(req.created_at);
    if (dataInicio && dataReq < dataInicio) {
      return false;
    }
    if (dataFim) {
      const fimDia = new Date(dataFim);
      fimDia.setHours(23, 59, 59, 999);
      if (dataReq > fimDia) {
        return false;
      }
    }

    return true;
  });

  const getStatusColor = (status: string) => {
    switch (status) {
      case "pendente":
        return "bg-status-pendente text-white";
      case "aprovada":
        return "bg-status-aprovada text-white";
      case "gerada":
        return "bg-status-gerada text-white";
      default:
        return "bg-muted";
    }
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-3xl font-bold">
            {isCompras ? "Fila de Requisições" : "Minhas Requisições"}
          </h2>
          <Button onClick={fetchRequisicoes} variant="outline" className="gap-2">
            <RefreshCw className="h-4 w-4" />
            Atualizar
          </Button>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Card className="shadow-lg">
            <CardContent className="p-6">
              {/* Filtros */}
              <div className="mb-6 flex flex-wrap gap-4 pb-6 border-b">
                {/* Filtro por Destino */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium">Destino</label>
                  <Select value={filtroDestino} onValueChange={setFiltroDestino}>
                    <SelectTrigger className="w-[200px]">
                      <SelectValue placeholder="Todos os destinos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os destinos</SelectItem>
                      <SelectItem value="Setor de Compras">Setor de Compras</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Filtro por Status */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium">Status</label>
                  <Select value={filtroStatus} onValueChange={setFiltroStatus}>
                    <SelectTrigger className="w-[200px]">
                      <SelectValue placeholder="Todos os status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os status</SelectItem>
                      <SelectItem value="pendente">Pendente</SelectItem>
                      <SelectItem value="aprovada">Aprovada</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Filtro Data Início */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium">Data Início</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-[200px] justify-start text-left font-normal",
                          !dataInicio && "text-muted-foreground"
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {dataInicio ? format(dataInicio, "dd/MM/yyyy") : "Selecione"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={dataInicio}
                        onSelect={setDataInicio}
                        initialFocus
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                  {dataInicio && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDataInicio(undefined)}
                      className="w-fit px-2"
                    >
                      <X className="h-3 w-3 mr-1" />
                      Limpar
                    </Button>
                  )}
                </div>

                {/* Filtro Data Fim */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium">Data Fim</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-[200px] justify-start text-left font-normal",
                          !dataFim && "text-muted-foreground"
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {dataFim ? format(dataFim, "dd/MM/yyyy") : "Selecione"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={dataFim}
                        onSelect={setDataFim}
                        initialFocus
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                  {dataFim && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDataFim(undefined)}
                      className="w-fit px-2"
                    >
                      <X className="h-3 w-3 mr-1" />
                      Limpar
                    </Button>
                  )}
                </div>
              </div>
              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Data</TableHead>
                      {isCompras && <TableHead>Conta</TableHead>}
                      <TableHead>Solicitante</TableHead>
                      <TableHead>Destino</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {requisicoesFiltered.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={isCompras ? 7 : 6} className="text-center py-12 text-muted-foreground">
                          Nenhuma requisição encontrada
                        </TableCell>
                      </TableRow>
                    ) : (
                      requisicoesFiltered.map((req) => (
                        <TableRow key={req.id}>
                          <TableCell className="font-medium">#{req.id}</TableCell>
                          <TableCell>
                            {format(new Date(req.created_at), "dd/MM/yyyy", {
                              locale: ptBR,
                            })}
                          </TableCell>
                          {isCompras && (
                            <TableCell>
                              <Badge variant="outline" className="font-medium whitespace-nowrap">
                                {req.conta_nome || "—"}
                              </Badge>
                            </TableCell>
                          )}
                          <TableCell>{req.solicitante}</TableCell>
                          <TableCell>{req.destino}</TableCell>
                          <TableCell>
                            <Badge className={getStatusColor(req.status)}>
                              {req.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-wrap justify-end gap-1">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 rounded-full border"
                                onClick={() => viewDetails(req)}
                                title="Ver detalhes"
                              >
                                <Eye className="h-4 w-4" />
                              </Button>
                              {isCompras && req.status === "pendente" && (
                                <>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 rounded-full border"
                                    onClick={() => requestEditar(req)}
                                    title="Editar"
                                  >
                                    <Edit className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    className="h-8 w-8 rounded-full bg-primary text-primary-foreground"
                                    onClick={() => requestAprovar(req)}
                                    disabled={processing}
                                    title="Aprovar"
                                  >
                                    <CheckCircle className="h-4 w-4" />
                                  </Button>
                                </>
                              )}
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 rounded-full border"
                                onClick={() => handleGerarPdf(req)}
                                disabled={generatingId === req.id}
                                title="Gerar PDF"
                              >
                                {generatingId === req.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <FileText className="h-4 w-4" />
                                )}
                              </Button>
                              {isCompras && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 rounded-full border text-destructive hover:text-destructive hover:bg-destructive/10"
                                  onClick={() => requestExcluir(req)}
                                  title="Excluir"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Modal de Detalhes */}
        <Dialog open={!!selectedReq} onOpenChange={() => setSelectedReq(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Detalhes da Requisição #{selectedReq?.id}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Conta solicitante</p>
                  <p className="font-medium">{selectedReq?.conta_nome || "—"}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Solicitante</p>
                  <p className="font-medium">{selectedReq?.solicitante}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Destino</p>
                  <p className="font-medium">{selectedReq?.destino}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Data</p>
                  <p className="font-medium">
                    {selectedReq &&
                      format(new Date(selectedReq.created_at), "dd/MM/yyyy HH:mm", {
                        locale: ptBR,
                      })}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Status</p>
                  <Badge className={getStatusColor(selectedReq?.status || "")}>
                    {selectedReq?.status}
                  </Badge>
                </div>
                {selectedReq && (
                  <AprovadaEm requisicaoId={selectedReq.id} status={selectedReq.status} />
                )}
              </div>

              {selectedReq && (
                <LinkDrive status={selectedReq.status} driveUrl={selectedReq.drive_url} />
              )}

              {selectedReq?.observacao && (
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Observação</p>
                  <p className="text-sm bg-muted p-3 rounded-lg">
                    {selectedReq.observacao}
                  </p>
                </div>
              )}

              <div>
                <h4 className="font-semibold mb-3">Itens Requisitados</h4>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Produto</TableHead>
                      <TableHead>Unidade</TableHead>
                      <TableHead className="text-right">Quantidade</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {itens.map((item, i) => (
                      <TableRow key={i}>
                        <TableCell>{item.produto}</TableCell>
                        <TableCell>{item.unidade}</TableCell>
                        <TableCell className="text-right">{item.quantidade}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Button
                  onClick={() => selectedReq && handleGerarPdf(selectedReq)}
                  className="w-full gap-2"
                  variant="secondary"
                  disabled={!!selectedReq && generatingId === selectedReq.id}
                >
                  {selectedReq && generatingId === selectedReq.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileText className="h-4 w-4" />
                  )}
                  Gerar PDF
                </Button>

              {isCompras && selectedReq?.status === "pendente" && (
                <Button
                  onClick={() => requestAprovar(selectedReq)}
                  className="w-full gap-2"
                  disabled={processing}
                >
                  {processing && <Loader2 className="h-4 w-4 animate-spin" />}
                  <CheckCircle className="h-4 w-4" />
                  Aprovar e Gerar PDF
                </Button>
              )}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Dialog de Edição */}
        <Dialog open={!!editingReq} onOpenChange={() => setEditingReq(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Editar Requisição #{editingReq?.id}</DialogTitle>
            </DialogHeader>
            {editingReq && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="destino">Destino</Label>
                    <Input
                      id="destino"
                      value={editForm.destino}
                      onChange={(e) => setEditForm({ ...editForm, destino: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="local_origem">Local de Origem</Label>
                    <Input
                      id="local_origem"
                      value={editForm.local_origem}
                      onChange={(e) => setEditForm({ ...editForm, local_origem: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="observacao">Observação</Label>
                  <Textarea
                    id="observacao"
                    value={editForm.observacao}
                    onChange={(e) => setEditForm({ ...editForm, observacao: e.target.value })}
                    rows={3}
                  />
                </div>
                
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <Label>Itens</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditForm({
                        ...editForm,
                        itens: [...editForm.itens, { produto: "", unidade: "", quantidade: 1 }]
                      })}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Adicionar Item
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {editForm.itens.map((item, index) => (
                      <div key={index} className="grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-5">
                          <Label>Produto</Label>
                          <Input
                            value={item.produto}
                            onChange={(e) => {
                              const newItens = [...editForm.itens];
                              newItens[index].produto = e.target.value;
                              setEditForm({ ...editForm, itens: newItens });
                            }}
                            placeholder="Nome do produto"
                          />
                        </div>
                        <div className="col-span-3">
                          <Label>Unidade</Label>
                          <Input
                            value={item.unidade}
                            onChange={(e) => {
                              const newItens = [...editForm.itens];
                              newItens[index].unidade = e.target.value;
                              setEditForm({ ...editForm, itens: newItens });
                            }}
                            placeholder="Ex: Unidade"
                          />
                        </div>
                        <div className="col-span-3">
                          <Label>Quantidade</Label>
                          <Input
                            type="number"
                            min="1"
                            value={item.quantidade}
                            onChange={(e) => {
                              const newItens = [...editForm.itens];
                              newItens[index].quantidade = Number(e.target.value);
                              setEditForm({ ...editForm, itens: newItens });
                            }}
                          />
                        </div>
                        <div className="col-span-1">
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon"
                            onClick={() => {
                              const newItens = editForm.itens.filter((_, i) => i !== index);
                              setEditForm({ ...editForm, itens: newItens });
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-4">
                  <Button
                    variant="outline"
                    onClick={() => setEditingReq(null)}
                    disabled={processing}
                  >
                    Cancelar
                  </Button>
                  <Button
                    onClick={handleSalvarEdicao}
                    disabled={processing || editForm.itens.length === 0}
                  >
                    {processing ? "Salvando..." : "Salvar Alterações"}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Dialog de Confirmação de Exclusão */}
        <AlertDialog open={!!deletingReq} onOpenChange={() => setDeletingReq(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir Requisição</AlertDialogTitle>
              <AlertDialogDescription>
                Tem certeza que deseja excluir a requisição #{deletingReq?.id}? Esta ação não pode ser desfeita e todos os itens associados também serão excluídos.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
              <AlertDialogAction 
                onClick={handleExcluirRequisicao}
                disabled={deleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleting ? "Excluindo..." : "Excluir"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* PIN Dialog para aprovar, editar ou excluir requisição */}
        <PinDialog
          acao={pinAction === "editar" ? "editar" : "geral"}
          open={showPinDialog}
          onOpenChange={setShowPinDialog}
          onSuccess={handlePinSuccess}
          title="PIN Necessário"
          description={`Digite o PIN para ${pinAction} a requisição`}
        />
      </div>
    </Layout>
  );
};

export default FilaRequisicoes;
