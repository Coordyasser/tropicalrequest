import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Execute the real handler with isolated Cloud clients; no real account is deleted.
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

function setup(options: { signedIn?: boolean; callerCompras?: boolean; targetCompras?: boolean; detachFails?: boolean } = {}) {
  let handler: (req: Request) => Promise<Response> = async () => new Response(null, { status: 500 });
  const requests = [{ id: 151073, user_id: 'sector', conta_nome: 'Obra Norte', observacao: 'Material para obra' }];
  const deleted: string[] = [];
  let detachAttempts = 0;
  const userClient = { auth: { getUser: async () => ({ data: { user: options.signedIn === false ? null : { id: 'buyer' } }, error: null }) } };
  const admin = {
    from(table: string) {
      let userId = '';
      let update: Record<string, unknown> | undefined;
      const query = {
        select() { return query; },
        update(value: Record<string, unknown>) { update = value; return query; },
        eq(column: string, value: string) { if (column === 'user_id') userId = value; return query; },
        async maybeSingle() {
          const compras = userId === 'buyer' ? options.callerCompras !== false : options.targetCompras === true;
          return { data: compras ? { id: 'role' } : null, error: null };
        },
        then(resolve: (value: { error: Error | null }) => unknown) {
          if (table === 'requisicoes' && update) {
            detachAttempts++;
            if (options.detachFails) return Promise.resolve(resolve({ error: new Error('Cannot detach') }));
            for (const req of requests) if (req.user_id === userId) Object.assign(req, update);
          }
          return Promise.resolve(resolve({ error: null }));
        },
      };
      return query;
    },
    auth: { admin: { async deleteUser(id: string) { deleted.push(id); return { error: null }; } } },
  };
  vm.runInNewContext(compiled, {
    serve: (fn: typeof handler) => { handler = fn; },
    createClient: (_url: string, key: string) => key === 'anon' ? userClient : admin,
    Deno: { env: { get: (key: string) => ({ SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' })[key] } },
    Response, console: { error() {} },
  });
  return {
    deleted, requests, detachAttempts: () => detachAttempts,
    call: (id: string, authorized = true) => handler(new Request('https://example.invalid', {
      method: 'POST', headers: authorized ? { Authorization: 'Bearer test' } : {},
      body: JSON.stringify({ acao: 'excluir', id }),
    })),
  };
}

describe('Excluir contas de setor', () => {
  test('não permite excluir a própria conta', async () => {
    const app = setup();
    expect((await app.call('buyer')).status).toBe(400);
    expect(app.deleted).toEqual([]);
    expect(app.detachAttempts()).toBe(0);
  });
  test('não permite excluir contas com papel compras', async () => {
    const app = setup({ targetCompras: true });
    expect((await app.call('other-buyer')).status).toBe(400);
    expect(app.deleted).toEqual([]);
    expect(app.detachAttempts()).toBe(0);
  });
  test('não exclui a conta quando a preservação falha', async () => {
    const app = setup({ detachFails: true });
    expect((await app.call('sector')).status).toBe(500);
    expect(app.deleted).toEqual([]);
    expect(app.requests[0].user_id).toBe('sector');
  });
  test('preserva requisições e nome do setor ao excluir', async () => {
    const app = setup();
    expect((await app.call('sector')).status).toBe(200);
    expect(app.deleted).toEqual(['sector']);
    expect(app.requests).toEqual([{ id: 151073, user_id: null, conta_nome: 'Obra Norte', observacao: 'Material para obra' }]);
  });
  test('somente Compras pode excluir contas', async () => {
    const app = setup({ callerCompras: false });
    expect((await app.call('sector')).status).toBe(403);
    expect(app.deleted).toEqual([]);
  });
  test('exige autenticação', async () => {
    const app = setup();
    expect((await app.call('sector', false)).status).toBe(401);
    expect(app.deleted).toEqual([]);
  });
});
