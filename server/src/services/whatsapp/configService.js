import { env } from '../../config/env.js';
import { WhatsAppConfig, WHATSAPP_PROVIDERS } from '../../models/index.js';
import { decryptSecret, encryptSecret, maskSecret } from '../../utils/crypto.js';
import { badRequest } from '../../utils/httpError.js';
import { cleanString, isHttpUrl } from '../../utils/validate.js';
import { PROVIDERS, ProviderError } from './providers.js';

const CONFIG_ID = 'whatsapp';
const SECRETS = {
  greenApi: ['apiTokenInstance', 'webhookToken'],
  metaCloud: ['accessToken', 'appSecret', 'webhookVerifyToken']
};
const PROVIDER_SECTION = { green_api: 'greenApi', meta_cloud: 'metaCloud' };

async function loadDocument() {
  return WhatsAppConfig.findOneAndUpdate(
    { _id: CONFIG_ID },
    { $setOnInsert: { _id: CONFIG_ID } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
}

/** Settings with secrets decrypted. Server-side use only. */
export async function getDecryptedConfig() {
  const doc = await loadDocument();
  const decrypt = section => {
    const out = { ...(doc[section] || {}) };
    for (const key of SECRETS[section]) out[key] = decryptSecret(out[key]);
    return out;
  };
  return { activeProvider: doc.activeProvider, greenApi: decrypt('greenApi'), metaCloud: decrypt('metaCloud'), lastTest: doc.lastTest };
}

/** The provider that sends messages right now, or null with a reason. */
export async function getActiveProvider() {
  const config = await getDecryptedConfig();
  if (!config.activeProvider) return { provider: null, reason: 'No WhatsApp provider is selected in WhatsApp → API settings.' };
  const client = PROVIDERS[config.activeProvider];
  const settings = config[PROVIDER_SECTION[config.activeProvider]];
  if (!client.isConfigured(settings)) return { provider: null, reason: `${client.name} is selected but its credentials are incomplete.` };
  return { provider: config.activeProvider, client, settings };
}

/** What the admin dashboard may see: secrets are replaced by "is it set" flags and a short hint. */
export async function getAdminConfigView() {
  const config = await getDecryptedConfig();
  const view = section => {
    const out = { ...config[section] };
    for (const key of SECRETS[section]) {
      out[`${key}Set`] = Boolean(out[key]);
      out[`${key}Hint`] = maskSecret(out[key]);
      delete out[key];
    }
    return out;
  };
  return {
    activeProvider: config.activeProvider,
    greenApi: { ...view('greenApi'), configured: PROVIDERS.green_api.isConfigured(config.greenApi) },
    metaCloud: { ...view('metaCloud'), configured: PROVIDERS.meta_cloud.isConfigured(config.metaCloud) },
    lastTest: config.lastTest,
    webhookUrls: {
      greenApi: `${env.publicSiteUrl}/api/webhooks/green-api`,
      metaCloud: `${env.publicSiteUrl}/api/webhooks/meta`
    }
  };
}

const idField = (value, label, max = 64) => {
  const text = cleanString(value, max + 1);
  if (text.length > max || (text && !/^[\w.-]+$/.test(text))) throw badRequest(`${label} may only contain letters, digits, dots, dashes and underscores.`);
  return text;
};

/**
 * Saves provider settings. A secret field left empty keeps its saved value;
 * send `clear: ['meta_cloud.appSecret', …]` to remove one.
 */
export async function saveConfig(input = {}) {
  const current = await loadDocument();
  const set = { updatedAt: new Date() };
  const clear = new Set(Array.isArray(input.clear) ? input.clear : []);

  if (input.activeProvider !== undefined) {
    if (input.activeProvider !== null && !WHATSAPP_PROVIDERS.includes(input.activeProvider)) throw badRequest('Choose Green API or Meta Cloud API.');
    set.activeProvider = input.activeProvider;
  }

  const green = input.greenApi;
  if (green && typeof green === 'object') {
    if (green.apiUrl !== undefined) {
      const apiUrl = cleanString(green.apiUrl, 200).replace(/\/+$/, '') || 'https://api.green-api.com';
      if (!isHttpUrl(apiUrl, { httpsOnly: true })) throw badRequest('Green API URL must start with https://');
      set['greenApi.apiUrl'] = apiUrl;
    }
    if (green.idInstance !== undefined) set['greenApi.idInstance'] = idField(green.idInstance, 'Green API Instance ID');
  }
  const meta = input.metaCloud;
  if (meta && typeof meta === 'object') {
    if (meta.apiVersion !== undefined) {
      const version = cleanString(meta.apiVersion, 10) || 'v21.0';
      if (!/^v\d{1,3}\.\d$/.test(version)) throw badRequest('Graph API version must look like v21.0.');
      set['metaCloud.apiVersion'] = version;
    }
    if (meta.businessAccountId !== undefined) set['metaCloud.businessAccountId'] = idField(meta.businessAccountId, 'WhatsApp Business Account ID');
    if (meta.phoneNumberId !== undefined) set['metaCloud.phoneNumberId'] = idField(meta.phoneNumberId, 'Phone Number ID');
  }

  for (const [section, keys] of Object.entries(SECRETS)) {
    const provider = section === 'greenApi' ? 'green_api' : 'meta_cloud';
    for (const key of keys) {
      if (clear.has(`${provider}.${key}`)) {
        set[`${section}.${key}`] = '';
        continue;
      }
      const value = cleanString(input[section]?.[key], 2001);
      if (!value) continue; // keep the saved secret
      if (value.length > 2000) throw badRequest('A credential is too long.');
      set[`${section}.${key}`] = encryptSecret(value);
    }
  }

  await WhatsAppConfig.updateOne({ _id: current._id }, { $set: set });
  return getAdminConfigView();
}

/** Calls the provider's status endpoint with the saved credentials and records the result. */
export async function testProvider(provider) {
  if (!WHATSAPP_PROVIDERS.includes(provider)) throw badRequest('Choose Green API or Meta Cloud API.');
  const config = await getDecryptedConfig();
  const client = PROVIDERS[provider];
  const settings = config[PROVIDER_SECTION[provider]];
  let result;
  if (!client.isConfigured(settings)) {
    result = { ok: false, message: `Fill in and save the ${client.name} credentials first.` };
  } else {
    try {
      result = { ok: true, message: await client.test(settings) };
    } catch (error) {
      result = { ok: false, message: error instanceof ProviderError ? error.message : `Connection test failed: ${error.message}` };
    }
  }
  await WhatsAppConfig.updateOne({ _id: CONFIG_ID }, { $set: { lastTest: { provider, ...result, testedAt: new Date() } } });
  return result;
}
