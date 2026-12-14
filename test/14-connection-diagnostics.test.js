const test = require('node:test');
const assert = require('node:assert/strict');

test('connection diagnostics call both APIs and expose safe identity and request IDs, never tokens', async () => {
  const auth = require('../src/services/authService');
  const axios = require('axios');
  const originalPbi = auth.getAccessTokenForSP;
  const originalFabric = auth.getFabricTokenForSP;
  const originalGet = axios.get;
  const servicePath = require.resolve('../src/services/powerbiService');
  const previousModule = require.cache[servicePath];
  const audiences = ['https://api.fabric.microsoft.com', 'https://analysis.windows.net/powerbi/api'];
  const tokens = audiences.map(aud => `header.${Buffer.from(JSON.stringify({ tid: 'tenant', appid: 'client', aud })).toString('base64url')}.private-signature`);
  const calls = [];
  try {
    auth.getFabricTokenForSP = async (sp, options) => {
      assert.equal(options.forceRefresh, true);
      return tokens[0];
    };
    auth.getAccessTokenForSP = async () => tokens[1];
    axios.get = async url => {
      calls.push(url);
      const error = new Error('401');
      error.response = { status: 401, data: { message: 'Authorization Context Requested but not available', requestId: 'request-123' } };
      throw error;
    };
    delete require.cache[servicePath];
    const service = require(servicePath).createPowerBIService({ tenant_id: 'tenant', client_id: 'client' });
    const result = await service.testConnection();
    assert.equal(result.success, false);
    assert.equal(calls.length, 2);
    assert.match(calls[0], /fabric.*admin\/workspaces/);
    assert.match(calls[1], /powerbi.*admin\/groups/);
    assert.match(result.message, /request-123/);
    assert.match(result.message, /tenant=tenant, application=client/);
    assert.ok(tokens.every(token => !result.message.includes(token)));
    assert.ok(!result.message.includes('private-signature'));
    axios.get = async () => ({ data: { value: [] } });
    assert.equal((await service.testConnection()).success, true);
    auth.getFabricTokenForSP = async () => tokens[0];
    // The service captured the token functions at load time.
    const mismatched = require(servicePath).createPowerBIService({ tenant_id: 'wrong', client_id: 'client' });
    calls.length = 0;
    axios.get = async url => { calls.push(url); return { data: {} }; };
    assert.equal((await mismatched.testConnection()).success, false);
    assert.equal(calls.length, 0);
  } finally {
    auth.getAccessTokenForSP = originalPbi;
    auth.getFabricTokenForSP = originalFabric;
    axios.get = originalGet;
    delete require.cache[servicePath];
    if (previousModule) require.cache[servicePath] = previousModule;
  }
});
