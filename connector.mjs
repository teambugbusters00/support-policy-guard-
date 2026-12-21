// Support Policy Guard demo connector. Run on your server (Node.js 24), not in the browser.
export function createSupportGuard({
  baseUrl = process.env.SUPPORT_GUARD_URL || 'https://support-policy-guard.onrender.com',
  token = process.env.SUPPORT_GUARD_TOKEN,
  timeoutMs = 10000
} = {}) {
  if (!token) throw new Error('Set SUPPORT_GUARD_TOKEN in your server environment.');
  const url = new URL('/api/integration/cases', baseUrl);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) {
    throw new Error('Use HTTPS except for local development.');
  }
  return {
    async evaluate({orderId, question}) {
      const response = await fetch(url, {
        method:'POST', redirect:'error',
        headers:{'content-type':'application/json',authorization:'Bearer '+token},
        body:JSON.stringify({orderId,question}), signal:AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) throw new Error('Support Guard request failed: HTTP '+response.status);
      return response.json();
    }
  };
}
