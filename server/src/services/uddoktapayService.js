import { env } from '../config/env.js';
import { PaymentConfig } from '../models/index.js';
import { decryptSecret, encryptSecret, maskSecret } from '../utils/crypto.js';
import { badRequest, HttpError } from '../utils/httpError.js';
import { cleanString, isHttpUrl } from '../utils/validate.js';

const CONFIG_ID = 'uddoktapay';
const TRUSTED_PAYMENT_HOSTS = ['paymently.io', 'uddoktapay.com'];
const DEFAULT_BASE_URL = 'https://smmcaptain.paymently.io';
const DEFAULT_CUSTOMER_NAME = 'SMMCaptain Customer';
const isEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const trimSlash = value => value.replace(/\/+$/, '');

async function loadDocument() {
  return PaymentConfig.findOneAndUpdate(
    { _id: CONFIG_ID },
    { $setOnInsert: { _id: CONFIG_ID } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
}

/**
 * The settings checkout uses: values saved in Admin → Uddokta, each falling back to its
 * UDDOKTAPAY_* environment variable when not saved. Server-side only (contains the API key).
 */
export async function getGatewayConfig() {
  const doc = await loadDocument();
  const savedKey = decryptSecret(doc.apiKey);
  const pick = (saved, fromEnv, fallback = '') => (saved ? [saved, 'saved'] : fromEnv ? [fromEnv, 'env'] : [fallback, fallback ? 'default' : 'none']);
  const [baseUrl, baseUrlSource] = pick(doc.baseUrl, env.uddoktapay.baseUrl, DEFAULT_BASE_URL);
  const [apiKey, apiKeySource] = pick(savedKey, env.uddoktapay.apiKey);
  const [billingEmail, billingEmailSource] = pick(doc.billingEmail, env.uddoktapay.billingEmail);
  const [customerName] = pick(doc.customerName, '', DEFAULT_CUSTOMER_NAME);
  return {
    baseUrl: trimSlash(baseUrl),
    apiKey,
    billingEmail: billingEmail.toLowerCase(),
    customerName,
    sources: { baseUrl: baseUrlSource, apiKey: apiKeySource, billingEmail: billingEmailSource },
    lastTest: doc.lastTest
  };
}

const isConfigured = config => Boolean(config.apiKey) && isEmail(config.billingEmail) && isHttpUrl(config.baseUrl, { httpsOnly: true });

export async function paymentGatewayConfigured() {
  return isConfigured(await getGatewayConfig());
}

async function requireConfig() {
  const config = await getGatewayConfig();
  if (!isConfigured(config)) throw new HttpError(503, 'Payment service is not configured yet.');
  return config;
}

async function callGateway(config, path, payload) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'RT-UDDOKTAPAY-API-KEY': config.apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

/** A payment link must be https on a known UddoktaPay host or on the configured panel's own host. */
export function isTrustedPaymentUrl(value, baseUrl = '') {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    let panelHost = '';
    try { panelHost = new URL(baseUrl).hostname.toLowerCase(); } catch { /* no base URL */ }
    return url.protocol === 'https:'
      && (TRUSTED_PAYMENT_HOSTS.some(trusted => host === trusted || host.endsWith(`.${trusted}`)) || (panelHost && host === panelHost));
  } catch {
    return false;
  }
}

/** Creates a UddoktaPay charge and returns its hosted payment URL. */
export async function createCharge({ amount, checkoutId, redirectUrl, cancelUrl }) {
  const config = await requireConfig();
  const { response, data } = await callGateway(config, '/api/checkout-v2', {
    full_name: config.customerName,
    email: config.billingEmail,
    amount: Number(amount).toFixed(2),
    metadata: { checkout_id: checkoutId, order_id: checkoutId },
    redirect_url: redirectUrl,
    return_type: 'GET',
    cancel_url: cancelUrl
  });
  const paymentUrl = typeof data.payment_url === 'string' ? data.payment_url : '';
  if (!response.ok || data.status !== true || !isTrustedPaymentUrl(paymentUrl, config.baseUrl)) {
    const gatewayMessage = typeof data.message === 'string' ? data.message.trim() : '';
    throw new HttpError(502, gatewayMessage
      ? `UddoktaPay rejected checkout: ${gatewayMessage.slice(0, 240)}`
      : `UddoktaPay did not return a valid payment link (HTTP ${response.status}).`);
  }
  return paymentUrl;
}

/** Asks UddoktaPay for the authoritative state of an invoice. */
export async function verifyInvoice(invoiceId) {
  const config = await requireConfig();
  const { response, data } = await callGateway(config, '/api/verify-payment', { invoice_id: invoiceId });
  if (!response.ok || data.invoice_id !== invoiceId) {
    throw new HttpError(502, 'UddoktaPay could not verify this payment reference.');
  }
  return data;
}

/** What Admin → Uddokta may see: the API key only as "is it set" plus a short hint. */
export async function getAdminPaymentView() {
  const doc = await loadDocument();
  const config = await getGatewayConfig();
  const site = env.publicSiteUrl;
  return {
    baseUrl: doc.baseUrl || '',
    billingEmail: doc.billingEmail || '',
    customerName: doc.customerName || '',
    apiKeySet: Boolean(decryptSecret(doc.apiKey)),
    apiKeyHint: maskSecret(decryptSecret(doc.apiKey)),
    effective: {
      baseUrl: config.baseUrl,
      billingEmail: config.billingEmail,
      customerName: config.customerName,
      apiKeySet: Boolean(config.apiKey),
      sources: config.sources
    },
    configured: isConfigured(config),
    redirectUrls: { success: `${site}/payment-result`, cancel: `${site}/payment-result?cancelled=1` },
    lastTest: doc.lastTest
  };
}

/** Saves Admin → Uddokta. An empty API key keeps the saved one; `clearApiKey: true` removes it. */
export async function savePaymentConfig(input = {}) {
  await loadDocument();
  const set = { updatedAt: new Date() };
  if (input.baseUrl !== undefined) {
    const baseUrl = trimSlash(cleanString(input.baseUrl, 200));
    if (baseUrl && !isHttpUrl(baseUrl, { httpsOnly: true })) throw badRequest('The UddoktaPay panel URL must start with https://');
    set.baseUrl = baseUrl;
  }
  if (input.billingEmail !== undefined) {
    const email = cleanString(input.billingEmail, 254).toLowerCase();
    if (email && !isEmail(email)) throw badRequest('Enter a valid billing email address.');
    set.billingEmail = email;
  }
  if (input.customerName !== undefined) set.customerName = cleanString(input.customerName, 80);
  if (input.clearApiKey === true) {
    set.apiKey = '';
  } else {
    const key = cleanString(input.apiKey, 501);
    if (key.length > 500) throw badRequest('The API key is too long.');
    if (key) set.apiKey = encryptSecret(key);
  }
  await PaymentConfig.updateOne({ _id: CONFIG_ID }, { $set: set });
  return getAdminPaymentView();
}

/**
 * Checks the panel URL and API key by asking UddoktaPay to verify a made-up invoice:
 * an authorised request gets an ordinary "not found" style answer, a bad key is refused.
 */
export async function testPaymentConfig() {
  const config = await getGatewayConfig();
  let result;
  if (!isConfigured(config)) {
    result = { ok: false, message: 'Enter the panel URL, API key and billing email first.' };
  } else {
    try {
      const { response, data } = await callGateway(config, '/api/verify-payment', { invoice_id: 'connection-test' });
      const gatewayMessage = typeof data.message === 'string' ? data.message.trim().slice(0, 200) : '';
      const refused = [401, 403].includes(response.status) || /unauthori[sz]ed|api key|forbidden/i.test(gatewayMessage);
      if (refused) result = { ok: false, message: `UddoktaPay refused the API key${gatewayMessage ? `: ${gatewayMessage}` : ''}.` };
      else if (response.status === 404) result = { ok: false, message: 'The panel URL did not answer as a UddoktaPay API (HTTP 404). Check the URL.' };
      else if (response.status >= 500) result = { ok: false, message: `UddoktaPay had an error (HTTP ${response.status}). Try again later.` };
      else result = { ok: true, message: `Connected to ${new URL(config.baseUrl).hostname}; the API key was accepted.` };
    } catch (error) {
      result = { ok: false, message: `Could not reach ${config.baseUrl}: ${error.name === 'TimeoutError' ? 'timed out' : error.message}` };
    }
  }
  await PaymentConfig.updateOne({ _id: CONFIG_ID }, { $set: { lastTest: { ...result, testedAt: new Date() } } });
  return { ...result, testedAt: new Date() };
}
