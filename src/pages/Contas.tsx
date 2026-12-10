import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { usePerfil, type Perfil } from "@/hooks/usePerfil";
import { Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

type ContaLista = Perfil & { created_at: string };

const SENHA_MINIMA = 6;

// A função devolve a mensagem de erro no corpo; o supabase-js a esconde
// dentro de error.context.
async function chamarGerenciarContas(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("gerenciar-contas", { body });
  if (error) {
    let mensagem = error.message;
    try {
      const corpo = await (error as { context?: Response }).context?.json();
      if (corpo?.error) mensagem = corpo.error;
    } catch {
      // corpo não era JSON: fica a mensagem genérica
    }
    throw new Error(mensagem);
  }
  return data;
}

const Contas = () => {
  const { isCompras, carregando: carregandoPerfil } = usePerfil();
  const { toast } = useToast();
  const [contas, setContas] = useState<ContaLista[]>([]);
  const [loading, setLoading] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const [criando, setCriando] = useState(false);
  const [novo, setNovo] = useState({ nome: "", email: "", senha: "" });

  const [editando, setEditando] = useState<ContaLista | null>(null);
  const [edicao, setEdicao] = useState({ nome: "", senha: "" });

  const [excluindo, setExcluindo] = useState<ContaLista | null>(null);

  const carregarContas = async () => {
    setLoading(true);
    // Uma linha por conta de setor: nunca chega perto do limite de 1000
    const [perfisRes, papeisRes] = await Promise.all([
      supabase.from("perfis").select("id, email, nome, created_at").order("nome").limit(1000),
      supabase.from("user_roles").select("user_id, role").eq("role", "compras").limit(1000),
    ]);
    const error = perfisRes.error || papeisRes.error;
    if (error) {
      toast({ variant: "destructive", title: "Erro ao carregar contas", description: error.message });
    } else {
      const compras = new Set((papeisRes.data || []).map((r) => r.user_id));
      const lista: ContaLista[] = (perfisRes.data || []).map((p) => ({
        ...p,
        papel: compras.has(p.id) ? "compras" : "setor",
      }));
      // Conta principal primeiro, depois os setores em ordem alfabética
      lista.sort((a, b) => (a.papel === b.papel ? 0 : a.papel === "compras" ? -1 : 1));
      setContas(lista);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (isCompras) carregarContas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCompras]);

  if (carregandoPerfil) {
    return (
      <Layout>
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </Layout>
    );
  }

  if (!isCompras) return <Navigate to="/" replace />;

  const criarConta = async () => {
    if (!novo.nome.trim() || !novo.email.trim()) {
      toast({ variant: "destructive", title: "Preencha o nome do setor e o e-mail" });
      return;
    }
    if (novo.senha.length < SENHA_MINIMA) {
      toast({ variant: "destructive", title: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres` });
      return;
    }
    setSalvando(true);
    try {
      await chamarGerenciarContas({ acao: "criar", ...novo });
      toast({
        title: "Conta criada",
        description: `${novo.nome.trim()} já pode entrar com ${novo.email.trim()}.`,
      });
      setCriando(false);
      setNovo({ nome: "", email: "", senha: "" });
      carregarContas();
    } catch (error) {
      toast({ variant: "destructive", title: "Erro ao criar conta", description: (error as Error).message });
    } finally {
      setSalvando(false);
    }
  };

  const abrirEdicao = (conta: ContaLista) => {
    setEditando(conta);
    setEdicao({ nome: conta.nome, senha: "" });
  };

  const salvarEdicao = async () => {
    if (!editando) return;
    const body: Record<string, unknown> = { acao: "atualizar", id: editando.id };
    if (edicao.nome.trim() !== editando.nome) body.nome = edicao.nome;
    if (edicao.senha) {
      if (edicao.senha.length < SENHA_MINIMA) {
        toast({ variant: "destructive", title: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres` });
        return;
      }
      body.senha = edicao.senha;
    }
    if (body.nome === undefined && body.senha === undefined) {
      setEditando(null);
      return;
    }
    setSalvando(true);
    try {
      await chamarGerenciarContas(body);
      toast({ title: "Conta atualizada" });
      setEditando(null);
      carregarContas();
    } catch (error) {
      toast({ variant: "destructive", title: "Erro ao atualizar conta", description: (error as Error).message });
    } finally {
      setSalvando(false);
    }
  };

  const excluirConta = async () => {
    if (!excluindo) return;
    setSalvando(true);
    try {
      await chamarGerenciarContas({ acao: "excluir", id: excluindo.id });
      toast({
        title: "Conta excluída",
        description: `${excluindo.nome} não consegue mais entrar. As requisições dela continuam no histórico.`,
      });
      setExcluindo(null);
      carregarContas();
    } catch (error) {
      toast({ variant: "destructive", title: "Erro ao excluir conta", description: (error as Error).message });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold">Contas</h2>
            <p className="text-muted-foreground">
              Contas de setor criam requisições e veem só as próprias. O Setor de Compras vê e aprova todas.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={carregarContas} disabled={loading} className="gap-2">
              <RefreshCw className="h-4 w-4" />
              Atualizar
            </Button>
            <Button onClick={() => setCriando(true)} className="gap-2">
              <Plus className="h-4 w-4" />
              Nova conta de setor
            </Button>
          </div>
        </div>

        <Card className="shadow-lg">
          <CardContent className="p-0">
            {loading && contas.length === 0 ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Setor / conta</TableHead>
                    <TableHead>E-mail de login</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contas.map((conta) => (
                    <TableRow key={conta.id}>
                      <TableCell className="font-medium">{conta.nome}</TableCell>
                      <TableCell>{conta.email}</TableCell>
                      <TableCell>
                        {conta.papel === "compras" ? (
                          <Badge>Principal (Compras)</Badge>
                        ) : (
                          <Badge variant="secondary">Setor</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" className="gap-1" onClick={() => abrirEdicao(conta)}>
                            <Pencil className="h-4 w-4" />
                            Editar
                          </Button>
                          {conta.papel !== "compras" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="gap-1 text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setExcluindo(conta)}
                            >
                              <Trash2 className="h-4 w-4" />
                              Excluir
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Nova conta */}
        <Dialog open={criando} onOpenChange={(aberto) => !salvando && setCriando(aberto)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nova conta de setor</DialogTitle>
              <DialogDescription>
                Passe o e-mail e a senha para o setor. A conta já fica pronta para entrar.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="novo-nome">Nome do setor</Label>
                <Input
                  id="novo-nome"
                  value={novo.nome}
                  onChange={(e) => setNovo({ ...novo, nome: e.target.value })}
                  placeholder="Ex.: Manutenção"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="novo-email">E-mail de login</Label>
                <Input
                  id="novo-email"
                  type="email"
                  value={novo.email}
                  onChange={(e) => setNovo({ ...novo, email: e.target.value })}
                  placeholder="setor@empresa.com"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="novo-senha">Senha</Label>
                <Input
                  id="novo-senha"
                  type="text"
                  autoComplete="new-password"
                  value={novo.senha}
                  onChange={(e) => setNovo({ ...novo, senha: e.target.value })}
                  placeholder={`Mínimo de ${SENHA_MINIMA} caracteres`}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCriando(false)} disabled={salvando}>
                Cancelar
              </Button>
              <Button onClick={criarConta} disabled={salvando}>
                {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Criar conta
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Editar conta */}
        <Dialog open={!!editando} onOpenChange={(aberto) => !salvando && !aberto && setEditando(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Editar conta</DialogTitle>
              <DialogDescription>{editando?.email}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-nome">Nome do setor</Label>
                <Input
                  id="edit-nome"
                  value={edicao.nome}
                  onChange={(e) => setEdicao({ ...edicao, nome: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  O novo nome também aparece nas requisições que essa conta já fez.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-senha">Nova senha</Label>
                <Input
                  id="edit-senha"
                  type="text"
                  autoComplete="new-password"
                  value={edicao.senha}
                  onChange={(e) => setEdicao({ ...edicao, senha: e.target.value })}
                  placeholder="Deixe em branco para não mudar"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditando(null)} disabled={salvando}>
                Cancelar
              </Button>
              <Button onClick={salvarEdicao} disabled={salvando}>
                {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Salvar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {/* Excluir conta */}
        <AlertDialog open={!!excluindo} onOpenChange={(aberto) => !salvando && !aberto && setExcluindo(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir a conta {excluindo?.nome}?</AlertDialogTitle>
              <AlertDialogDescription>
                O login {excluindo?.email} deixa de funcionar e não pode ser recuperado (dá para criar uma
                conta nova com o mesmo e-mail depois). As requisições feitas por ela continuam na Fila, no
                Kanban e no Rastreio, com o nome do setor.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={salvando}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  excluirConta();
                }}
                disabled={salvando}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {salvando ? "Excluindo..." : "Excluir conta"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Layout>
  );
};

export default Contas;
