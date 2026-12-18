// Pruebas de las partes de las conexiones que no necesitan Electron ni cuentas reales.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as chrome from '../src/chrome.js';
import { interpretar, nombres } from '../src/conectores.js';
import { esDireccionDeMeta } from '../src/subida-meta.js';

const metaOk = {
  name: 'Meta',
  status: 'connected',
  source: 'claudeai',
  config: { type: 'claudeai-proxy', url: 'https://mcp.example/meta', id: 'srv_1' },
  tools: [{ name: 'ads_get_ad_accounts' }, { name: 'ads_get_ad_entities' }, { name: 'ads_create_campaign' }, { name: 'ads_activate_entity' }],
};

test('el conector de Meta conectado vuelve con su servidor y solo las herramientas permitidas', () => {
  const r = interpretar([{ name: 'otro', status: 'connected', source: 'user', tools: [{ name: 'ads_get_ad_accounts' }] }, metaOk]);
  assert.equal(r.estado, 'conectado');
  assert.deepEqual(r.servidor, { type: 'claudeai-proxy', url: 'https://mcp.example/meta', id: 'srv_1' });
  assert.deepEqual(r.lectura, ['ads_get_ad_accounts', 'ads_get_ad_entities']);
  assert.deepEqual(r.subida, ['ads_create_campaign']);
  assert.ok(!r.lectura.includes('ads_activate_entity') && !r.subida.includes('ads_activate_entity'));
});

test('un MCP propio del alumno con las mismas herramientas no cuenta como conector de Meta', () => {
  assert.equal(interpretar([{ name: 'meta', status: 'connected', source: 'user', tools: [{ name: 'ads_get_ad_accounts' }] }]).estado, 'sin-claudeai');
});

test('conector agregado sin iniciar sesión', () => {
  const r = interpretar([{ name: 'Meta Ads', status: 'needs-auth', source: 'claudeai', config: { type: 'claudeai-proxy', url: 'https://mcp.facebook.com/ads', id: 'x' } }]);
  assert.equal(r.estado, 'falta-login');
});

test('sin conector de Meta entre los de claude.ai', () => {
  assert.equal(interpretar([{ name: 'Gmail', status: 'connected', source: 'claudeai', tools: [{ name: 'search' }] }]).estado, 'no-esta');
});

test('nombres completos para allowedTools', () => {
  assert.deepEqual(nombres(['ads_get_ad_accounts']), ['mcp__meta__ads_get_ad_accounts']);
});

test('los archivos solo se suben a direcciones de Meta', () => {
  assert.ok(esDireccionDeMeta('https://rupload.facebook.com/x?y=1'));
  assert.ok(!esDireccionDeMeta('http://rupload.facebook.com/x'));
  assert.ok(!esDireccionDeMeta('https://facebook.com.evil.example/x'));
  assert.ok(!esDireccionDeMeta('https://evil.example/facebook.com'));
});

test('Claude in Chrome: Meta, Shopify y pagos nunca; cada sitio nuevo lo aprueba el alumno', async () => {
  const pedidos = [];
  const p = chrome.permisos(async (h) => {
    pedidos.push(h);
    return h === 'apimart.ai';
  });
  const nav = `${chrome.PREFIJO}navigate`;
  assert.equal((await p(nav, { url: 'https://business.facebook.com/' })).behavior, 'deny');
  assert.equal((await p(nav, { url: 'https://tienda.myshopify.com/admin' })).behavior, 'deny');
  assert.equal((await p(nav, { url: 'https://www.mercadopago.com.ar/' })).behavior, 'deny');
  assert.equal((await p(nav, { url: 'https://apimart.ai/keys' })).behavior, 'allow');
  assert.equal((await p(nav, { url: 'https://apimart.ai/otra' })).behavior, 'allow');
  assert.equal((await p(nav, { url: 'https://elevenlabs.io/' })).behavior, 'deny');
  assert.deepEqual(pedidos, ['apimart.ai', 'elevenlabs.io']);
  assert.equal((await p(`${chrome.PREFIJO}javascript_tool`, {})).behavior, 'deny');
  assert.equal((await p('Bash', { command: 'ls' })).behavior, 'deny');
  assert.equal((await p(`${chrome.PREFIJO}read_page`, {})).behavior, 'allow');
});
