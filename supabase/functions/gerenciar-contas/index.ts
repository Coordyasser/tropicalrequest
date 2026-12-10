import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Criar, alterar e excluir contas de setor. Só a conta de Compras pode chamar.
// Criar conta para outra pessoa exige a chave de administrador
// (service role), que não pode ficar no navegador: por isso passa por aqui.
//
// Ações:
//   { acao: "criar", email, senha, nome }
//   { acao: "atualizar", id, nome?, senha? }
//   { acao: "excluir", id }   (só contas de setor; as requisições ficam no histórico)

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') || '*';
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ALLOWED_ORIGIN aceita uma ou mais origens separadas por vírgula, ex.:
// "https://tropicalrequest.vercel.app,http://localhost:8080". A barra final é
// ignorada: o navegador compara a origem exata, que nunca termina em "/".
// Cada resposta devolve a origem de quem chamou, se ela estiver na lista.
const origensPermitidas = allowedOrigin
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

function origemPermitida(req: Request): string {
  if (origensPermitidas.includes('*')) return '*';
  const origem = req.headers.get('Origin') ?? '';
  return origensPermitidas.includes(origem) ? origem : (origensPermitidas[0] ?? '*');
}

function responder(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const SENHA_MINIMA = 6;

const tratar = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return responder(405, { error: 'Método não permitido' });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return responder(401, { error: 'Não autorizado' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return responder(500, { error: 'Configuração do serviço indisponível' });
  }
  const userSupabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: authError } = await userSupabase.auth.getUser();
  if (authError || !user) {
    return responder(401, { error: 'Não autorizado' });
  }

  const admin = createClient(supabaseUrl, serviceKey);

  const { data: papelCompras } = await admin
    .from('user_roles')
    .select('id')
    .eq('user_id', user.id)
    .eq('role', 'compras')
    .maybeSingle();
  if (!papelCompras) {
    return responder(403, { error: 'Só a conta do Setor de Compras pode gerenciar contas' });
  }

  try {
    const body = await req.json();
    const acao = body?.acao;

    if (acao === 'criar') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const senha = typeof body.senha === 'string' ? body.senha : '';
      const nome = typeof body.nome === 'string' ? body.nome.trim() : '';

      if (!email || !email.includes('@')) return responder(400, { error: 'E-mail inválido' });
      if (!nome) return responder(400, { error: 'Informe o nome do setor' });
      if (senha.length < SENHA_MINIMA) {
        return responder(400, { error: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres` });
      }

      // O gatilho criar_perfil_nova_conta cria o perfil de setor com este nome
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: senha,
        email_confirm: true,
        user_metadata: { nome },
      });
      if (error) {
        const jaExiste = /already|registered|exists/i.test(error.message);
        return responder(400, { error: jaExiste ? 'Já existe uma conta com esse e-mail' : error.message });
      }
      return responder(200, { ok: true, id: data.user?.id });
    }

    if (acao === 'atualizar') {
      const id = typeof body.id === 'string' ? body.id : '';
      if (!id) return responder(400, { error: 'Conta não informada' });

      const { data: alvo } = await admin.from('perfis').select('id').eq('id', id).maybeSingle();
      if (!alvo) return responder(404, { error: 'Conta não encontrada' });

      if (body.nome !== undefined) {
        const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
        if (!nome) return responder(400, { error: 'Informe o nome do setor' });
        const { error } = await admin.from('perfis').update({ nome }).eq('id', id);
        if (error) throw error;
      }

      if (body.senha !== undefined) {
        const senha = typeof body.senha === 'string' ? body.senha : '';
        if (senha.length < SENHA_MINIMA) {
          return responder(400, { error: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres` });
        }
        const { error } = await admin.auth.admin.updateUserById(id, { password: senha });
        if (error) throw error;
      }

      return responder(200, { ok: true });
    }

    if (acao === 'excluir') {
      const id = typeof body.id === 'string' ? body.id : '';
      if (!id) return responder(400, { error: 'Conta não informada' });
      if (id === user.id) return responder(400, { error: 'Você não pode excluir a própria conta' });

      const { data: alvoCompras } = await admin
        .from('user_roles')
        .select('id')
        .eq('user_id', id)
        .eq('role', 'compras')
        .maybeSingle();
      if (alvoCompras) {
        return responder(400, { error: 'A conta do Setor de Compras não pode ser excluída' });
      }

      // Solta as requisições da conta antes de apagá-la: elas continuam no
      // histórico de Compras, com o nome do setor em conta_nome. Se a coluna
      // user_id ainda for NOT NULL (migration não aplicada), isto falha e a
      // conta NÃO é excluída, então nenhuma requisição se perde.
      const { error: soltarError } = await admin
        .from('requisicoes')
        .update({ user_id: null })
        .eq('user_id', id);
      if (soltarError) {
        console.error('Erro ao preservar requisições antes de excluir conta:', soltarError);
        return responder(500, {
          error: 'Não foi possível preservar as requisições desta conta. Nada foi excluído.',
        });
      }

      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
      return responder(200, { ok: true });
    }

    return responder(400, { error: 'Ação inválida' });
  } catch (error) {
    console.error('Erro em gerenciar-contas:', error);
    return responder(500, { error: (error as Error).message || 'Erro interno' });
  }
};

serve(async (req) => {
  const resposta = await tratar(req);
  resposta.headers.set('Access-Control-Allow-Origin', origemPermitida(req));
  resposta.headers.append('Vary', 'Origin');
  return resposta;
});
