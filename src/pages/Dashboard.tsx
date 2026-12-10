import { useEffect, useState } from "react";
import { Layout } from "@/components/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { motion } from "framer-motion";
import { 
  Clock, 
  CheckCircle, 
  TrendingUp,
  FileText,
  Users,
  MapPin,
  Target,
  Filter,
  Calendar
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { useToast } from "@/hooks/use-toast";
import { produtoToFinalidade } from "@/data/produtosFinalidade";
import { usePerfil } from "@/hooks/usePerfil";

interface Stats {
  pendentes: number;
  aprovadas: number;
  ultimosDias: number;
  solicitantesUnicos: number;
}

interface ChartData {
  destino: string;
  quantidade: number;
}

interface FinalidadeChartData {
  finalidade: string;
  quantidade: number;
}

interface OrigemChartData {
  name: string;
  value: number;
}

interface StatusChartData {
  status: string;
  quantidade: number;
}

// Paleta de cores do dashboard (preto, vermelho e amarelo)
// Utilizada em todos os gráficos para manter consistência visual
const COLORS = [
  "#000000", // preto
  "#B71C1C", // vermelho escuro
  "#F44336", // vermelho
  "#FBC02D", // amarelo escuro
  "#FFC107", // amarelo
  "#FFEB3B", // amarelo claro
];

const Dashboard = () => {
  const [stats, setStats] = useState<Stats>({
    pendentes: 0,
    aprovadas: 0,
    ultimosDias: 0,
    solicitantesUnicos: 0,
  });
  const [chartData, setChartData] = useState<ChartData[]>([]);
  const [finalidadeData, setFinalidadeData] = useState<FinalidadeChartData[]>([]);
  const [origemData, setOrigemData] = useState<OrigemChartData[]>([]);
  const [statusData, setStatusData] = useState<StatusChartData[]>([]);
  const { toast } = useToast();
  // Os números já vêm filtrados pelo banco: conta de setor vê só as próprias
  // requisições, Compras vê todas.
  const { perfil, isCompras } = usePerfil();

  // Filtros
  const [dataInicio, setDataInicio] = useState<string>("");
  const [dataFim, setDataFim] = useState<string>("");
  const [localOrigemFilter, setLocalOrigemFilter] = useState<string>("todos");
  const [locaisOrigem, setLocaisOrigem] = useState<string[]>([]);

  useEffect(() => {
    const fetchLocaisOrigem = async () => {
      const data = await fetchAll<{ local_origem: string }>((from, to) =>
        supabase.from("requisicoes").select("local_origem").order("id").range(from, to)
      );
      const uniqueLocais = [...new Set(data.map(r => r.local_origem))];
      setLocaisOrigem(uniqueLocais);
    };
    fetchLocaisOrigem();
  }, []);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        // Requisições pendentes
        const { count: pendentes } = await supabase
          .from("requisicoes")
          .select("*", { count: "exact", head: true })
          .eq("status", "pendente");

        // Requisições aprovadas
        const { count: aprovadas } = await supabase
          .from("requisicoes")
          .select("*", { count: "exact", head: true })
          .eq("status", "aprovada");

        // Itens dos últimos 7 dias
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        
        const recentItems = await fetchAll<{ quantidade: number }>((from, to) =>
          supabase
            .from("itens_requisicao")
            .select("quantidade, requisicao:requisicoes!inner(created_at)")
            .gte("requisicao.created_at", sevenDaysAgo.toISOString())
            .order("id")
            .range(from, to)
        );

        const totalItems = recentItems.reduce(
          (sum, item) => sum + Number(item.quantidade),
          0
        );

        // Solicitantes únicos
        const allRequisicoes = await fetchAll<{ solicitante: string }>((from, to) =>
          supabase.from("requisicoes").select("solicitante").order("id").range(from, to)
        );

        const uniqueSolicitantes = new Set(
          allRequisicoes.map((r) => r.solicitante)
        ).size;

        setStats({
          pendentes: pendentes || 0,
          aprovadas: aprovadas || 0,
          ultimosDias: totalItems,
          solicitantesUnicos: uniqueSolicitantes,
        });

        // Aplicar filtros de data
        const requisicoes = await fetchAll<{ destino: string; local_origem: string; created_at: string }>((from, to) => {
          let query = supabase
            .from("requisicoes")
            .select("destino, local_origem, created_at")
            .order("id")
            .range(from, to);

          if (dataInicio) {
            query = query.gte("created_at", new Date(dataInicio).toISOString());
          } else {
            const thirtyDaysAgo = new Date();
            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
            query = query.gte("created_at", thirtyDaysAgo.toISOString());
          }

          if (dataFim) {
            const endDate = new Date(dataFim);
            endDate.setHours(23, 59, 59, 999);
            query = query.lte("created_at", endDate.toISOString());
          }

          if (localOrigemFilter && localOrigemFilter !== "todos") {
            query = query.eq("local_origem", localOrigemFilter);
          }

          return query;
        });

        // Agrupar por destino (para gráfico de pizza)
        const groupedDestino = requisicoes.reduce((acc: any, req) => {
          acc[req.destino] = (acc[req.destino] || 0) + 1;
          return acc;
        }, {});

        const chartData = Object.entries(groupedDestino || {}).map(
          ([destino, quantidade]) => ({
            destino,
            quantidade: quantidade as number,
          })
        );

        setChartData(chartData);

        // Agrupar por Local de Origem (para gráfico de barras horizontal)
        const groupedOrigem = requisicoes?.reduce((acc: any, req) => {
          acc[req.local_origem] = (acc[req.local_origem] || 0) + 1;
          return acc;
        }, {});

        const origemChartData = Object.entries(groupedOrigem || {}).map(
          ([name, value]) => ({
            name,
            value: value as number,
          })
        );

        setOrigemData(origemChartData);

        // Buscar dados de status para o gráfico
        const statusRequisicoes = await fetchAll<{ status: string; created_at: string; local_origem: string }>((from, to) => {
          let statusQuery = supabase
            .from("requisicoes")
            .select("status, created_at, local_origem")
            .order("id")
            .range(from, to);

          if (dataInicio) {
            statusQuery = statusQuery.gte("created_at", new Date(dataInicio).toISOString());
          }

          if (dataFim) {
            const endDate = new Date(dataFim);
            endDate.setHours(23, 59, 59, 999);
            statusQuery = statusQuery.lte("created_at", endDate.toISOString());
          }

          if (localOrigemFilter && localOrigemFilter !== "todos") {
            statusQuery = statusQuery.eq("local_origem", localOrigemFilter);
          }

          return statusQuery;
        });

        const groupedStatus = statusRequisicoes.reduce((acc: any, req) => {
          const statusLabel = req.status === "pendente" ? "Pendente" : 
                             req.status === "aprovada" ? "Aprovada" : req.status;
          acc[statusLabel] = (acc[statusLabel] || 0) + 1;
          return acc;
        }, {});

        const statusChartData = Object.entries(groupedStatus || {}).map(
          ([status, quantidade]) => ({
            status,
            quantidade: quantidade as number,
          })
        );

        setStatusData(statusChartData);

        // Dados para o gráfico de barras - Finalidade (com filtros)
        const itensData = await fetchAll<{ produto: string; quantidade: number }>((from, to) => {
          let itensQuery = supabase
            .from("itens_requisicao")
            .select("produto, quantidade, requisicao:requisicoes!inner(created_at, local_origem)")
            .order("id")
            .range(from, to);

          if (dataInicio) {
            itensQuery = itensQuery.gte("requisicao.created_at", new Date(dataInicio).toISOString());
          } else {
            const thirtyDaysAgo = new Date();
            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
            itensQuery = itensQuery.gte("requisicao.created_at", thirtyDaysAgo.toISOString());
          }

          if (dataFim) {
            const endDate = new Date(dataFim);
            endDate.setHours(23, 59, 59, 999);
            itensQuery = itensQuery.lte("requisicao.created_at", endDate.toISOString());
          }

          if (localOrigemFilter && localOrigemFilter !== "todos") {
            itensQuery = itensQuery.eq("requisicao.local_origem", localOrigemFilter);
          }

          return itensQuery;
        });

        const groupedFinalidade = itensData.reduce((acc: any, item) => {
          const finalidade = produtoToFinalidade[item.produto] || "Outros";
          acc[finalidade] = (acc[finalidade] || 0) + Number(item.quantidade);
          return acc;
        }, {});

        const finalidadeChartData = Object.entries(groupedFinalidade || {})
          .map(([finalidade, quantidade]) => ({
            finalidade,
            quantidade: quantidade as number,
          }))
          .sort((a, b) => b.quantidade - a.quantidade)
          .slice(0, 10);

        setFinalidadeData(finalidadeChartData);

      } catch (error: any) {
        toast({
          variant: "destructive",
          title: "Erro ao carregar estatísticas",
          description: error.message,
        });
      }
    };

    fetchStats();
  }, [toast, dataInicio, dataFim, localOrigemFilter]);

  const cards = [
    {
      title: "Requisições Pendentes",
      value: stats.pendentes,
      icon: Clock,
      color: "text-status-pendente",
      bgColor: "bg-status-pendente/10",
    },
    {
      title: "Requisições Aprovadas",
      value: stats.aprovadas,
      icon: CheckCircle,
      color: "text-status-aprovada",
      bgColor: "bg-status-aprovada/10",
    },
    {
      title: "Itens - Últimos 7 dias",
      value: stats.ultimosDias,
      icon: TrendingUp,
      color: "text-primary",
      bgColor: "bg-primary/10",
    },
    {
      title: "Solicitantes Únicos",
      value: stats.solicitantesUnicos,
      icon: Users,
      color: "text-chart-4",
      bgColor: "bg-chart-4/10",
    },
  ];

  return (
    <Layout>
      <div className="space-y-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <h2 className="text-3xl font-bold text-foreground mb-2">
            Olá, {perfil?.nome ?? ""} 👋
          </h2>
          <p className="text-muted-foreground">
            {isCompras
              ? "Bem-vindo ao sistema de requisições internas"
              : "Aqui estão os números das requisições da sua conta"}
          </p>
        </motion.div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {cards.map((card, index) => {
            const Icon = card.icon;
            return (
              <motion.div
                key={card.title}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1 }}
              >
                <Card className="shadow-lg hover:shadow-xl transition-shadow">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      {card.title}
                    </CardTitle>
                    <div className={`p-2 rounded-lg ${card.bgColor}`}>
                      <Icon className={`h-5 w-5 ${card.color}`} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-foreground">
                      {card.value}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </div>

        {/* Filtros */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
        >
          <Card className="shadow-lg">
            <CardHeader className="pb-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Filter className="h-5 w-5 text-primary" />
                Filtros dos Gráficos
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                <div className="space-y-2">
                  <Label htmlFor="dataInicio" className="flex items-center gap-1">
                    <Calendar className="h-4 w-4" />
                    Data de Início
                  </Label>
                  <Input
                    id="dataInicio"
                    type="date"
                    value={dataInicio}
                    onChange={(e) => setDataInicio(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dataFim" className="flex items-center gap-1">
                    <Calendar className="h-4 w-4" />
                    Data Fim
                  </Label>
                  <Input
                    id="dataFim"
                    type="date"
                    value={dataFim}
                    onChange={(e) => setDataFim(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="localOrigem" className="flex items-center gap-1">
                    <MapPin className="h-4 w-4" />
                    Local de Origem
                  </Label>
                  <Select value={localOrigemFilter} onValueChange={setLocalOrigemFilter}>
                    <SelectTrigger>
                      <SelectValue placeholder="Todos os locais" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os locais</SelectItem>
                      {locaisOrigem.map((local) => (
                        <SelectItem key={local} value={local}>
                          {local}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  variant="outline"
                  onClick={() => {
                    setDataInicio("");
                    setDataFim("");
                    setLocalOrigemFilter("todos");
                  }}
                >
                  Limpar Filtros
                </Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Chart - Local de Origem (Horizontal Bar - Full Width) */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.6 }}
        >
          <Card className="shadow-lg">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-chart-4" />
                Requisições por Local de Origem
              </CardTitle>
            </CardHeader>
            <CardContent>
              {origemData.length > 0 ? (
                <ResponsiveContainer width="100%" height={350}>
                  <BarChart data={origemData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis type="number" />
                    <YAxis
                      dataKey="name"
                      type="category"
                      width={150}
                      tick={{ fontSize: 12 }}
                    />
                    <Tooltip />
                    <Bar dataKey="value" radius={[0, 8, 8, 0]}>
                      {origemData.map((_, index) => (
                        <Cell
                          key={`origem-cell-${index}`}
                          fill={COLORS[index % COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="text-center text-muted-foreground py-12">
                  Nenhum dado de origem disponível
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Tabela - Finalidade */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
        >
          <Card className="shadow-lg">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="h-5 w-5 text-chart-3" />
                Quantidade por Finalidade
              </CardTitle>
            </CardHeader>
            <CardContent>
              {finalidadeData.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left py-3 px-4 font-semibold text-foreground">Finalidade</th>
                        <th className="text-right py-3 px-4 font-semibold text-foreground">Total</th>
                        <th className="text-right py-3 px-4 font-semibold text-foreground">Porcentagem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const totalGeral = finalidadeData.reduce((sum, item) => sum + item.quantidade, 0);
                        return finalidadeData.map((item, index) => {
                          const percentual = totalGeral > 0 ? (item.quantidade / totalGeral) * 100 : 0;
                          return (
                            <tr key={item.finalidade} className="border-b border-border/50 hover:bg-muted/50 transition-colors">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <div 
                                    className="w-3 h-3 rounded-full" 
                                    style={{ backgroundColor: COLORS[index % COLORS.length] }}
                                  />
                                  <span className="text-foreground">{item.finalidade}</span>
                                </div>
                              </td>
                              <td className="text-right py-3 px-4 font-medium text-foreground">
                                {item.quantidade.toLocaleString('pt-BR')}
                              </td>
                              <td className="text-right py-3 px-4 text-muted-foreground">
                                {percentual.toFixed(1)}%
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                    <tfoot>
                      <tr className="bg-muted/30 font-semibold">
                        <td className="py-3 px-4 text-foreground">Total</td>
                        <td className="text-right py-3 px-4 text-foreground">
                          {finalidadeData.reduce((sum, item) => sum + item.quantidade, 0).toLocaleString('pt-BR')}
                        </td>
                        <td className="text-right py-3 px-4 text-foreground">100%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <div className="text-center text-muted-foreground py-12">
                  Nenhum dado de finalidade disponível
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </Layout>
  );
};

export default Dashboard;
