/**
 * PH-138 — catalogo das mensagens de erro que o usuario pode ler na tela.
 *
 * POR QUE UM CATALOGO, E NAO UMA HEURISTICA
 * O campo `error` das respostas da API carrega duas coisas misturadas: texto
 * pensado para o usuario ("Auto de infracao ja cadastrado") e rotulo interno de
 * categoria ou de validacao de schema ("Vehicle conflict", "Invalid driver
 * request"). Em 2026-11-18 o inventario media 442 pontos `res.status().json({
 * error })` em src/server, com 214 mensagens distintas, e NAO existe nada na
 * resposta que separe os dois casos: "Vehicle conflict" e "Auto de infracao ja
 * cadastrado" sao ambos 409 com campo `error`.
 *
 * Por isso o cliente nao tem como decidir. A primeira tentativa deste card
 * classificava por expressao regular sobre o texto (procurar palavra inglesa,
 * procurar palavra portuguesa) e foi medida contra o inventario real: 18 falsos
 * negativos e 6 falsos positivos. Entre os falsos negativos estavam "Senha atual
 * incorreta" e "Auto de infracao ja cadastrado", ou seja, o usuario deixava de
 * saber que a senha estava errada. Mensagem de negocio engolida e pior que
 * mensagem tecnica exibida.
 *
 * Quem sabe se a mensagem e para o usuario e quem a escreveu, no servidor. Este
 * arquivo e essa declaracao, explicita e auditavel. O default e nao exibir: a
 * mensagem que nao esta aqui nunca chega a tela, e o componente mostra o texto
 * de fallback que ele ja tem escrito.
 *
 * COMO ACRESCENTAR UMA MENSAGEM
 * Escreveu uma mensagem nova que o usuario precisa ler? Acrescente a string
 * exata aqui. Se nao acrescentar, o usuario vai ver o fallback do componente, o
 * que e seguro mas generico. Mensagem interna (validacao de schema, rotulo de
 * categoria, falha de transporte, erro 500) NAO entra: ela vai para o
 * console.error pelo helper do cliente, onde o suporte consegue ler.
 *
 * CRITERIO DE INCLUSAO, nesta ordem:
 *   1. o usuario entende a frase sem conhecer o codigo;
 *   2. ela diz o que aconteceu com os dados dele, nao com a requisicao;
 *   3. ele pode fazer algo a respeito, ou pelo menos para de repetir a acao.
 * Eco de validacao de schema reprova no criterio 2, mesmo escrito em portugues:
 * "Solicitacao de multa invalida" fala da requisicao, nao da multa. Esse caso
 * fica fora de proposito, e esta listado no fim do arquivo.
 *
 * O teste src/server/__tests__/mensagemDoUsuarioCatalogo.ts falha se alguma
 * string daqui deixar de existir em src/server. Sem ele, reescrever a redacao de
 * uma mensagem desligaria a exibicao dela em silencio (CLAUDE.md 3.2-d/e).
 */

/** Mensagens exatas. Mantidas em ordem alfabetica para a revisao ser legivel. */
export const MENSAGENS_DO_USUARIO: readonly string[] = [
  // --- acesso e sessao
  'Acesso negado',
  'E-mail ou senha incorretos.',
  'Muitas tentativas. Tente novamente mais tarde.',
  'Este link do contrato expirou ou não é válido.',
  'O link está incompleto. Peça um link novo.',
  'O cadastro completo do motorista inclui dados de saúde, e você não tem permissão para ver esses dados.',

  // --- senha e perfil do proprio usuario
  'A nova senha deve conter no mínimo 12 caracteres',
  'Este usuário ainda não tem senha cadastrada.',
  'Não foi possível usar essa imagem. Envie um arquivo JPG ou PNG.',
  'Imagem de perfil inválida.',
  'Nome não pode ficar em branco',
  'Senha atual é obrigatória',
  'Senha atual incorreta',

  // --- cadastro nao encontrado: o usuario abriu algo que nao existe mais
  'Cadastro do motorista não encontrado.',
  'Contrato não encontrado.',
  'Cadastro não encontrado.',
  'Modelo de manutenção preventiva não encontrado ou inativo.',
  'Motorista não encontrado.',
  'Registro não encontrado',
  'Usuário não encontrado',
  'Veículo não encontrado',

  // --- link publico de formulario, aberto por quem nao tem sessao (as tres
  // variantes de 2026-11-18 viraram uma frase so em 2026-11-27, decisao do Pedro)
  'Este link de formulário não é válido ou expirou.',

  // --- regra de negocio: o dado existe e o sistema recusa a operacao
  'A análise do documento mudou enquanto a operação estava em andamento. Atualize a análise e tente novamente; se persistir, inicie uma nova leitura.',
  'Auto de infração já cadastrado',
  'Esta multa já está cadastrada.',
  'Esta multa já foi confirmada.',
  'Gere o documento do contrato antes de marcá-lo como assinado.',
  'Já existe um veículo com a mesma Placa ou RENAVAM.',
  'O arquivo não corresponde ao arquivo mestre aprovado da MoveFlex.',
  'O modelo padrão MoveFlex não pode ser alterado: ele aceita apenas o arquivo mestre aprovado.',
  'O motorista precisa ter dado consentimento no WhatsApp para receber esta mensagem.',
  'PDF do contrato ainda não foi gerado ou está indisponível.',
  'Para alterar a quilometragem, use o registro de KM.',
  'Selecione exatamente uma obrigação.',
  'Para esta mudança, use "Marcar como vendido" ou "Arquivar / remover" na tela do veículo.',

  // --- entrada que o usuario digitou e pode corrigir na hora
  'Informe entre 1 e 100 leituras de KM.',
  'Informe placa, RENAVAM ou chassi para consulta.',
  'Lote de KM inválido ou com veículo duplicado.',
  'Nome, e-mail e perfil de acesso são obrigatórios.',
  'Telefone do motorista inválido ou motorista não vinculado',

  // --- arquivo e anexo
  'Este anexo veio do sistema antigo e o arquivo não foi trazido. O registro continua no sistema.',
  'O arquivo passa do tamanho máximo permitido.',

  // --- recurso de IA desligado neste ambiente
  'Análise automática de documento veicular indisponível neste ambiente.',
  'Análise automática de multa indisponível neste ambiente.',

  // --- contrato: estado ou modelo nao permite a operacao (acrescentadas em
  // 2026-11-27; a varredura do dia mediu 42 mensagens em portugues fora do
  // catalogo e estas 22 passam no criterio de inclusao, ou seja, estavam sendo
  // engolidas pelo proprio card que existe para nao engolir mensagem boa)
  'O status atual do contrato não permite esta operação.',
  'Os dados ou o artefato do contrato não são elegíveis para esta operação.',
  'Contrato, modelo vinculado ou recurso necessário não foi encontrado.',
  'O contrato ou o modelo vinculado não está elegível para geração neste estado.',
  'O contrato não possui um dos modelos padrão vinculado.',
  'O modelo vinculado ao contrato não foi encontrado.',
  'O modelo vinculado ao contrato não está ativo ou atual.',
  'Não foi possível validar o modelo vinculado ao contrato.',
  'O armazenamento de documentos está temporariamente indisponível.',
  'Muitas requisições para visualização deste contrato. Tente novamente em alguns minutos.',
  'Muitas requisições para visualização de contratos. Tente novamente em alguns minutos.',

  // --- formulario publico do motorista: quem le e o motorista, sem sessao
  'Este formulário já foi preenchido e enviado anteriormente. O link era de uso único e já foi encerrado.',
  'Este formulário já foi enviado anteriormente. O link era de uso único.',
  'Este link expirou após 24 horas de validade. Entre em contato com a locadora para receber um novo link.',
  'Este link expirou após 24 horas de validade.',
  'É obrigatório aceitar o termo de consentimento da LGPD para registrar dados médicos e de emergência.',

  // --- cadastro que ja existe, ou entrada que o usuario corrige
  'Esta CNH já está cadastrada. Abra o cadastro existente antes de substituir ou reenviar o documento.',
  'Já existe uma conta ativa com este nome.',
  'Nome da conta financeira é obrigatório',
  'Já existem títulos de IPVA gerados para este veículo no ano informado.',
  'Atualmente o preset oficial é suportado apenas para UF = SP',
  'Análise automática de CNH indisponível neste ambiente. Configure o Document AI antes de tentar novamente.',
];

/**
 * Mensagens montadas em tempo de execucao. Cada padrao corresponde a UMA
 * mensagem conhecida de src/server, com a parte variavel marcada. Nao use isso
 * para abrir caminho a texto generico: o padrao tem de ancorar inicio e fim.
 */
export const PADROES_DO_USUARIO: readonly RegExp[] = [
  // src/server/attachmentRoutes.ts — provedor de armazenamento nao configurado
  /^Este arquivo está armazenado no provedor .+, que não está configurado neste ambiente\. O registro permanece íntegro no banco de dados\.$/,
  // src/server/userProfileRoutes.ts — campo bloqueado no perfil pessoal
  /^Operação negada: não é permitido alterar o campo '.+' pelo perfil pessoal\.$/,
  // src/server/contractRoutes.ts — campos que faltam para gerar o contrato
  /^Preencha os dados obrigatórios antes de gerar o contrato: .+\.$/,
];

const EXATAS = new Set(MENSAGENS_DO_USUARIO);

/** Esta mensagem foi declarada como texto para o usuario final? */
export function ehMensagemDoUsuario(mensagem: unknown): boolean {
  if (typeof mensagem !== 'string') return false;
  const texto = mensagem.trim();
  if (texto.length === 0) return false;
  if (EXATAS.has(texto)) return true;
  return PADROES_DO_USUARIO.some((padrao) => padrao.test(texto));
}

/**
 * FORA DE PROPOSITO, e a lista existe para a decisao ficar registrada: estas
 * mensagens estao em portugues e MESMO ASSIM nao entram, porque falam da
 * requisicao e nao do dado do usuario (criterio 2 acima). Quem le "Solicitacao
 * de multa invalida" na tela nao sabe o que corrigir; o fallback do componente
 * ("Nao foi possivel salvar a multa.") diz o mesmo com menos ruido, e o texto
 * tecnico continua no console para o suporte.
 *
 *   'Dados da vistoria inválidos'                             vehicleInspectionRoutes.ts
 *   'ID do motorista inválido.'                               driverFormTokenRoutes.ts
 *   'Parâmetros inválidos para geração de link do WhatsApp'    whatsappRoutes.ts
 *   'Payload de renegociação inválido'                         financeRoutes.ts
 *   'Solicitação de ciclo de vida do veículo inválida'         vehicleLifecycleRoutes.ts
 *   'Solicitação de multa inválida'                            trafficTicketRoutes.ts
 *   'Tabela de credenciais não disponível'                     authRoutes
 *
 * Fora tambem, por alcance: 'Unauthorized: Authentication required' aparece 61
 * vezes em 53 arquivos de src/server. Traduzir exigiria tocar os 53 no mesmo
 * commit (CLAUDE.md 3.2-b) e um 401 de sessao expirada nao chega a tela: o
 * frontend trata o 401 levando de volta ao login. Fica em ingles, invisivel.
 *
 * Os 500 tambem ficam fora por inteiro, inclusive os seis escritos em portugues
 * ('Falha ao carregar perfil' e parentes). Erro 500 e defeito nosso: o usuario
 * nao tem acao possivel, e o fallback do componente ja diz que a operacao
 * falhou.
 */

/**
 * Acrescenta `exibivel: true` a resposta de erro cuja mensagem foi declarada
 * acima. Fica aqui, e nao solto dentro do server.ts, para poder ser exercitado
 * por teste sem subir o Express inteiro.
 *
 * So mexe em resposta com status >= 400 e corpo objeto. O corpo de sucesso
 * nunca e tocado, o que importa porque ha clientes que validam a lista exata de
 * chaves do corpo e quebrariam com um campo a mais.
 */
export function marcarRespostasExibiveis() {
  return function middleware(
    _req: unknown,
    res: { statusCode: number; json: (corpo: unknown) => unknown },
    next: () => void,
  ): void {
    const jsonOriginal = res.json.bind(res);
    res.json = (corpo: unknown) => {
      if (
        corpo !== null &&
        typeof corpo === 'object' &&
        !Array.isArray(corpo) &&
        res.statusCode >= 400 &&
        ehMensagemDoUsuario((corpo as { error?: unknown }).error)
      ) {
        return jsonOriginal({ ...(corpo as Record<string, unknown>), exibivel: true });
      }
      return jsonOriginal(corpo);
    };
    next();
  };
}
