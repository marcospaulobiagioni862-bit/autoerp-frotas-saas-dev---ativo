import assert from 'node:assert/strict';
import { cachedRead } from '../../api/requestCache';
import { executeLogout } from '../AuthProvider';

async function main() {
  let fetchCount = 0;
  const fetcher = async () => {
    fetchCount += 1;
    return { user: fetchCount === 1 ? 'alice' : 'bob' };
  };

  // 1. Popula o cache como usuario 1
  const first = await cachedRead('test:session:me', fetcher);
  assert.deepEqual(first, { user: 'alice' });
  assert.equal(fetchCount, 1);

  // 2. Segunda leitura dentro do TTL reaproveita o cache
  const cached = await cachedRead('test:session:me', fetcher);
  assert.deepEqual(cached, { user: 'alice' });
  assert.equal(fetchCount, 1);

  // 3. Logout deve invalidar todo o cache (mesmo antes de expirar o TTL de 10s)
  let userCleared = false;
  await executeLogout(
    { logout: async () => {} },
    () => {
      userCleared = true;
    },
  );
  assert.equal(userCleared, true);

  // 4. Leitura apos logout nao pode retornar dado do usuario anterior
  const afterLogout = await cachedRead('test:session:me', fetcher);
  assert.equal(
    fetchCount,
    2,
    'invalidateAllCache_on_logout: cache sobreviveu ao logout e retornou dado do usuario anterior',
  );
  assert.deepEqual(afterLogout, { user: 'bob' });

  console.log('PASS: executeLogout invalida todo o requestCache antes de limpar sessao');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
