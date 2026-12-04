const assert = require('node:assert/strict');
const { compareScopeImages } = require('../assets/js/imagem-scope-order.js');
const rows = [
  { imagem_id: 1, imagem_nome: '10.NOW_BIO Piscina' },
  { imagem_id: 2, imagem_nome: '2.NOW_BIO Fotomontagem' },
  { imagem_id: 3, imagem_nome: '1.NOW_BIO Fotomontagem' },
  { imagem_id: 5, imagem_nome: 'Sem número' },
  { imagem_id: 6, imagem_nome: 'Outro legado' },
  { imagem_id: 7, imagem_nome: '12 legado sem ponto' },
  { imagem_id: 8, versoes: [{ imagem_nome: ' 3.NOW_BIO Hall' }] },
];
assert.deepEqual([...rows].sort(compareScopeImages).map(x => x.imagem_id), [3, 2, 8, 1, 7, 6, 5]);
assert.equal(rows[0].imagem_id, 1);
assert(compareScopeImages({imagem_id: 9, imagem_nome:'2.NOW_BIO A'}, {imagem_id: 10, imagem_nome:'2.NOW_BIO A'}) < 0);
assert(compareScopeImages({imagem_nome:'0002.NOW_BIO A'}, {imagem_nome:'10.NOW_BIO A'}) < 0);
assert(compareScopeImages({imagem_nome:'2.NOW_BIO B'}, {imagem_nome:'2.NOW_BIO A'}) > 0);
assert.doesNotThrow(() => compareScopeImages({}, {}));
console.log('OK: sequência numérica, fallback legado, versão, empates e ausência de mutação.');
