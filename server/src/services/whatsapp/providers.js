// WhatsApp provider clients. Each returns { providerMessageId, response } on success and
// throws a ProviderError on failure. `retryable` is true only when the message certainly was
// not sent (connection refused, HTTP 429/5xx), so a retry can never create a duplicate.
import crypto from 'node:crypto';

const TIMEOUT_MS = 20000;
const GRAPH_URL = 'https://graph.facebook.com';

export class ProviderError extends Error {
  constructor(message, { retryable = false, response = null, status = null } = {}) {
    super(message);
    this.retryable = retryable;
    this.response = response;
    this.status = status;
  }
}

const trimResponse = value => {
  const text = JSON.stringify(value ?? null);
  return text.length > 4000 ? { truncated: text.slice(0, 4000) } : value;
};

async function request(url, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      // The provider may have accepted the message; retrying could send it twice.
      throw new ProviderError('The WhatsApp provider did not answer in time. The message may or may not have been sent, so it was not retried.');
    }
    throw new ProviderError(`Could not reach the WhatsApp provider: ${error.cause?.code || error.message}`, { retryable: true });
  }
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 2000) }; }
  return { ok: response.ok, status: response.status, data: trimResponse(data) };
}

const failureFor = (provider, { status, data }) => {
  const detail = data?.error?.message || data?.message || data?.raw || `HTTP ${status}`;
  return new ProviderError(`${provider} rejected the request: ${String(detail).slice(0, 300)}`, {
    retryable: status === 429 || status >= 500,
    response: data,
    status
  });
};

// ---------- Green API (https://green-api.com) ----------

const greenBase = config => `${config.apiUrl.replace(/\/+$/, '')}/waInstance${encodeURIComponent(config.idInstance)}`;

export const greenApi = {
  name: 'Green API',
  isConfigured: config => Boolean(config.idInstance && config.apiTokenInstance && config.apiUrl),

  async send(config, { phone, body }) {
    const result = await request(`${greenBase(config)}/sendMessage/${encodeURIComponent(config.apiTokenInstance)}`, {
      method: 'POST',
      body: { chatId: `${phone}@c.us`, message: body }
    });
    if (!result.ok || !result.data?.idMessage) throw failureFor('Green API', result);
    return { providerMessageId: result.data.idMessage, response: result.data };
  },

  async test(config) {
    const result = await request(`${greenBase(config)}/getStateInstance/${encodeURIComponent(config.apiTokenInstance)}`);
    if (!result.ok) throw failureFor('Green API', result);
    const state = result.data?.stateInstance;
    if (state !== 'authorized') {
      throw new ProviderError(`Green API instance is "${state || 'unknown'}". Scan the QR code in the Green API console so it becomes "authorized".`, { response: result.data });
    }
    return 'Green API instance is authorized and ready to send.';
  }
};

// ---------- Meta WhatsApp Cloud API ----------

const metaHeaders = config => ({ Authorization: `Bearer ${config.accessToken}` });
// appsecret_proof proves the token is used by our server when "Require App Secret" is on.
const metaProof = config => (config.appSecret
  ? `appsecret_proof=${crypto.createHmac('sha256', config.appSecret).update(config.accessToken).digest('hex')}`
  : '');

export const metaCloud = {
  name: 'Meta WhatsApp Cloud API',
  isConfigured: config => Boolean(config.phoneNumberId && config.accessToken),

  async send(config, { phone, body }) {
    const proof = metaProof(config);
    const result = await request(`${GRAPH_URL}/${config.apiVersion}/${encodeURIComponent(config.phoneNumberId)}/messages${proof ? `?${proof}` : ''}`, {
      method: 'POST',
      headers: metaHeaders(config),
      body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: phone, type: 'text', text: { preview_url: true, body } }
    });
    const id = result.data?.messages?.[0]?.id;
    if (!result.ok || !id) throw failureFor('Meta Cloud API', result);
    return { providerMessageId: id, response: result.data };
  },

  async test(config) {
    const proof = metaProof(config);
    const result = await request(
      `${GRAPH_URL}/${config.apiVersion}/${encodeURIComponent(config.phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating${proof ? `&${proof}` : ''}`,
      { headers: metaHeaders(config) }
    );
    if (!result.ok) throw failureFor('Meta Cloud API', result);
    const { display_phone_number: number, verified_name: name, quality_rating: quality } = result.data || {};
    return `Connected to ${name || 'WhatsApp Business'} (${number || 'number hidden'})${quality ? `, quality ${quality}` : ''}.`;
  }
};

export const PROVIDERS = { green_api: greenApi, meta_cloud: metaCloud };
