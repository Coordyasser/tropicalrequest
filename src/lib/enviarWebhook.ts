/**
 * Envia um POST para um webhook do n8n, tentando de novo se falhar.
 *
 * O envio sai do navegador e não pode travar a criação/aprovação da
 * requisição (que já está salva no banco quando isto roda). Por isso esta
 * função nunca lança erro: devolve true se o n8n aceitou e false se todas
 * as tentativas falharam, para a tela avisar quem está usando.
 *
 * Tenta de novo só quando faz sentido: sem rede, tempo esgotado, n8n fora
 * do ar (5xx) ou sobrecarregado (429). Um 4xx é erro no pedido e se
 * repetiria igual, então para na hora.
 */

const TENTATIVAS = 3;
const ESPERAS_MS = [1000, 3000]; // antes da 2ª e da 3ª tentativa
const TEMPO_LIMITE_MS = 10000;

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function enviarWebhook(url: string, payload: unknown): Promise<boolean> {
  if (!url) {
    console.error("Webhook do n8n sem URL configurada (veja as variáveis VITE_N8N_* no .env/Vercel)");
    return false;
  }

  const corpo = JSON.stringify(payload);

  for (let tentativa = 1; tentativa <= TENTATIVAS; tentativa++) {
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: corpo,
        signal: controle.signal,
      });

      if (response.ok) return true;

      const vaiRepetir = response.status >= 500 || response.status === 429;
      console.error(
        `Webhook do n8n respondeu ${response.status} (tentativa ${tentativa}/${TENTATIVAS})`
      );
      if (!vaiRepetir) return false;
    } catch (erro) {
      // Sem rede, DNS, CORS ou tempo esgotado (AbortError)
      console.error(`Falha ao enviar webhook do n8n (tentativa ${tentativa}/${TENTATIVAS}):`, erro);
    } finally {
      clearTimeout(timer);
    }

    if (tentativa < TENTATIVAS) await esperar(ESPERAS_MS[tentativa - 1]);
  }

  return false;
}
