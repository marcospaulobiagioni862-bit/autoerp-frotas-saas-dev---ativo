import { DriverDocumentIntakeClient } from '../driverDocumentIntakeClient';
import { ErroDeNegocio, messageForUser } from '../apiErrorPresentation';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const originalFetch = globalThis.fetch;
const base = {
  id: 'intake-1',
  companyId: 'company-a',
  createdBy: 'user-a',
  status: 'DRAFT',
  idempotencyKey: 'idem-1',
  expiresAt: '2026-08-30T00:00:00.000Z',
  createdAt: '2026-08-29T00:00:00.000Z',
  updatedAt: '2026-08-29T00:00:00.000Z',
};

try {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({ item: base }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const created = await DriverDocumentIntakeClient.create('idem-1');
  assert(created.id === 'intake-1', 'intake create payload was not accepted');
  assert(requestUrl === '/api/driver-document-intakes', 'intake create endpoint changed');
  assert(requestInit?.method === 'POST', 'intake create must use POST');
  assert(String(requestInit?.body).includes('idem-1'), 'idempotency key was not sent');

  // PH-138: `exibivel: true` e o que o middleware do servidor acrescenta quando a
  // mensagem esta declarada em src/server/mensagemDoUsuario.ts. O cliente exibe
  // texto do servidor so com essa marca, e nunca por palpite sobre o texto.
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'Informe uma CNH válida.', exibivel: true }), {
    status: 422,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch;
  let businessMessage = '';
  try {
    await DriverDocumentIntakeClient.create('idem-business-error');
  } catch (error) {
    businessMessage = messageForUser(error, 'Falha ao salvar o documento.');
  }
  assert(businessMessage === 'Informe uma CNH válida.', 'server business error was not marked for display');

  // O mesmo texto SEM a declaracao do servidor nao pode aparecer: e isto que
  // separa o desenho novo do classificador por regex, que mostrava qualquer
  // coisa que parecesse portugues.
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'Informe uma CNH válida.' }), {
    status: 422,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch;
  let undeclaredMessage = '';
  try {
    await DriverDocumentIntakeClient.create('idem-undeclared');
  } catch (error) {
    undeclaredMessage = messageForUser(error, 'Falha ao salvar o documento.');
  }
  assert(undeclaredMessage === 'Falha ao salvar o documento.', 'undeclared server message must not reach the user');

  globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'Invalid approved CNH draft payload' }), {
    status: 422,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch;
  let technicalMessage = '';
  try {
    await DriverDocumentIntakeClient.create('idem-technical-error');
  } catch (error) {
    technicalMessage = messageForUser(error, 'Falha ao salvar o documento.');
  }
  assert(technicalMessage === 'Falha ao salvar o documento.', 'technical server error escaped to the user');
  // Validacao escrita por nos no navegador passa a ser marcada na classe, nao
  // deduzida do texto: Error solto nunca mais chega a tela.
  assert(messageForUser(new ErroDeNegocio('Informe um valor válido.'), 'Falha na operação.') === 'Informe um valor válido.', 'local Portuguese validation feedback was hidden');
  assert(messageForUser(new Error('Informe um valor válido.'), 'Falha na operação.') === 'Falha na operação.', 'unmarked Error must not reach the user');

  globalThis.fetch = (async () => new Response(JSON.stringify({ item: { ...base, status: 'INVALID' } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch;
  let malformedRejected = false;
  try {
    await DriverDocumentIntakeClient.get('intake-1');
  } catch {
    malformedRejected = true;
  }
  assert(malformedRejected, 'unknown intake status must fail closed');

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requestUrl = String(input);
    return new Response(JSON.stringify({ item: { ...base, status: 'DOCUMENT_UPLOADED', attachmentId: 'att-1' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const fetched = await DriverDocumentIntakeClient.get('intake/encoded');
  assert(fetched.attachmentId === 'att-1', 'intake attachment id was not preserved');
  assert(requestUrl.endsWith('/intake%2Fencoded'), 'intake id was not URL encoded');

  const checksum = 'a'.repeat(64);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({
      created: true,
      item: {
        id: 'extraction-1',
        attachmentId: 'att-1',
        attachmentChecksum: checksum,
        status: 'PENDING',
        createdAt: '2026-08-29T01:00:00.000Z',
        updatedAt: '2026-08-29T01:00:00.000Z',
      },
    }), { status: 201, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const extraction = await DriverDocumentIntakeClient.requestDocumentAi('intake/encoded');
  assert(extraction.created === true, 'enqueue created flag was not preserved');
  assert(extraction.item.id === 'extraction-1', 'enqueue extraction payload was not accepted');
  assert(requestUrl.endsWith('/intake%2Fencoded/document-ai'), 'enqueue intake id was not URL encoded');
  assert(requestInit?.method === 'POST', 'enqueue must use POST');
  assert(String(requestInit?.body) === '{}', 'enqueue client must not send browser authority fields');

  globalThis.fetch = (async () => new Response(JSON.stringify({
    created: false,
    item: {
      id: 'extraction-1',
      attachmentId: 'att-1',
      attachmentChecksum: 'bad',
      status: 'PENDING',
      createdAt: '2026-08-29T01:00:00.000Z',
      updatedAt: '2026-08-29T01:00:00.000Z',
    },
  }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  let malformedExtractionRejected = false;
  try {
    await DriverDocumentIntakeClient.requestDocumentAi('intake-1');
  } catch {
    malformedExtractionRejected = true;
  }
  assert(malformedExtractionRejected, 'malformed extraction summary must fail closed');

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({
      item: { driverId: 'driver-expected', attachmentId: 'att-renewed', created: false },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const renewed = await DriverDocumentIntakeClient.materializeApprovedCnh('intake/encoded', 'driver-expected');
  assert(renewed.driverId === 'driver-expected', 'renewal materialization payload was not accepted');
  assert(requestUrl.endsWith('/intake%2Fencoded/materialize-driver'), 'materialization intake id was not URL encoded');
  assert(requestInit?.method === 'POST', 'materialization must use POST');
  assert(String(requestInit?.body) === JSON.stringify({ expectedDriverId: 'driver-expected' }), 'renewal must bind materialization to the selected driver');

  console.log('Driver document intake client tests PASS');
} finally {
  globalThis.fetch = originalFetch;
}
