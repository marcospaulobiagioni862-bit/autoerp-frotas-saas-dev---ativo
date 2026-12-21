/**
 * PH-138 — o que o usuario le quando algo falha.
 *
 * O PROBLEMA QUE ISTO RESOLVE
 * Os componentes mostravam `cause instanceof Error ? cause.message : 'Falha ao
 * X.'`. Como todo cliente de API lanca Error, o fallback em portugues, que
 * estava escrito em 105 pontos, praticamente nunca aparecia: quem aparecia era a
 * mensagem crua, e 225 das 248 mensagens de src/api estavam em ingles. O Marcos
 * lia "Invalid approved CNH draft payload" na tela.
 *
 * AS TRES ORIGENS DE UM ERRO, E O QUE SE FAZ COM CADA UMA
 *
 *   1. Texto que NOS escrevemos para o usuario (validacao no navegador, copy
 *      local do cliente). Sempre exibivel: use `ErroDeNegocio`.
 *
 *   2. Texto que veio do servidor. Exibivel apenas se o servidor declarou, com
 *      `exibivel: true` no corpo da resposta. A lista de mensagens declaradas
 *      esta em src/server/mensagemDoUsuario.ts, e o default e nao exibir.
 *      Nenhuma heuristica aqui: a primeira versao deste card tentou adivinhar
 *      por expressao regular sobre o texto e, medida contra as 214 mensagens
 *      reais do servidor, engolia 18 mensagens de negocio legitimas (entre elas
 *      "Senha atual incorreta") e vazava 6 erros 500.
 *
 *   3. Qualquer outra coisa: TypeError, falha de rede, erro de parse, Error solto
 *      sem marca. Nunca exibivel. O texto vai para console.error e a tela mostra
 *      o fallback do componente.
 *
 * O diagnostico tecnico nunca e descartado (passo 3 do card): o que sai da tela
 * entra no console, senao o suporte fica cego.
 */

const DO_SERVIDOR = Symbol('erro-do-servidor');
const EXIBIVEL = Symbol('erro-exibivel');

type ErroClassificado = Error & { [DO_SERVIDOR]?: true; [EXIBIVEL]?: true };

/**
 * Erro cujo texto fomos nos que escrevemos, pensando em quem le. Use nas
 * validacoes feitas no navegador, antes de chamar a API.
 *
 *   if (km < vehicle.currentKm) throw new ErroDeNegocio('A KM da vistoria nao pode ser menor que a KM atual do veiculo.');
 */
export class ErroDeNegocio extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErroDeNegocio';
    (this as ErroClassificado)[EXIBIVEL] = true;
  }
}

/**
 * Marca um erro montado a partir de uma resposta da API.
 *
 * `exibivel` NAO e opcional de proposito: todo ponto que constroi erro de
 * resposta tem de dizer de onde tirou essa decisao, e a resposta certa e sempre
 * o campo `exibivel` do corpo, nunca um palpite sobre o texto. Passe
 * `exibivel: true` a mao somente quando a mensagem for copy local do proprio
 * cliente, e nesse caso prefira `ErroDeNegocio`.
 */
export function markBusinessError<T extends Error>(error: T, exibivel: boolean): T {
  const classificado = error as ErroClassificado;
  classificado[DO_SERVIDOR] = true;
  if (exibivel) classificado[EXIBIVEL] = true;
  return error;
}

/** Erro genérico de resposta da API, para o cliente que não tem classe própria. */
export class ServerApiError extends Error {
  constructor(message: string, exibivel: boolean) {
    super(message);
    this.name = 'ServerApiError';
    markBusinessError(this, exibivel);
  }
}

/** O corpo da resposta de erro, já separado em texto e permissão de exibir. */
export interface ErroDaResposta {
  readonly message: string;
  readonly exibivel: boolean;
}

/**
 * Le o corpo de uma resposta de erro uma unica vez e devolve o texto junto com a
 * declaracao do servidor. `fallbackTecnico` entra quando o corpo nao e JSON (502
 * de proxy, HTML de erro, conexao cortada) e serve de diagnostico no console,
 * nunca de texto de tela: vem sem `exibivel`.
 */
export async function readErrorResponse(response: Response, fallbackTecnico: string): Promise<ErroDaResposta> {
  try {
    const corpo: unknown = await response.json();
    if (corpo && typeof corpo === 'object' && !Array.isArray(corpo)) {
      const registro = corpo as { error?: unknown; exibivel?: unknown };
      const texto = typeof registro.error === 'string' ? registro.error.trim() : '';
      if (texto.length > 0) return { message: texto, exibivel: registro.exibivel === true };
    }
  } catch {
    // Corpo não-JSON: cai no fallback técnico abaixo.
  }
  return { message: fallbackTecnico, exibivel: false };
}

/**
 * O texto que vai para a tela.
 *
 * Devolve a mensagem do erro quando ela foi declarada como texto de usuario, e o
 * `fallback` do componente em qualquer outro caso. O fallback e o que ja estava
 * escrito em cada ponto de exibicao; nao invente copy nova aqui.
 */
export function messageForUser(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if ((error as ErroClassificado)[EXIBIVEL] === true) return error.message;
    console.error('[AutoERP] Falha não exibível ao usuário; texto técnico preservado aqui.', error);
    return fallback;
  }
  console.error('[AutoERP] Falha não exibível ao usuário; valor lançado não é um Error.', error);
  return fallback;
}
