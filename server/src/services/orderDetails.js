// Whitelists the campaign details a customer can submit, so only known,
// size-limited fields are ever stored on an order.
import { badRequest } from '../utils/httpError.js';
import { cleanString, isMoneyString, isPlainObject, isWholeDays } from '../utils/validate.js';

const STRING_FIELDS = {
  platform: 40,
  postLink: 2000,
  goal: 40,
  goalLabel: 80,
  adWhatsapp: 24,
  messageTemplate: 300,
  customMessage: 1000,
  countryCode: 10,
  country: 80,
  district: 80,
  upazila: 80,
  location: 200,
  gender: 20,
  interests: 1000,
  schedule: 20,
  scheduleStart: 20,
  scheduleEnd: 20,
  leadType: 40,
  leadOffer: 500,
  salesUrl: 2000,
  destinationUrl: 2000
};
const MESSAGE_CHANNELS = ['All', 'Messenger', 'WhatsApp', 'Instagram'];

const intInRange = (value, min, max) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
};

/** Validates checkout details; returns { details, dailyBudgetUsd, days }. */
export function sanitizeCheckoutDetails(input) {
  if (!isPlainObject(input)) throw badRequest('Order details are required.');
  if (JSON.stringify(input).length > 65536) throw badRequest('Order details are too large.');

  if (!isMoneyString(input.dailyBudgetUsd) || !isWholeDays(input.days)) {
    throw badRequest('A valid campaign budget and duration are required.');
  }
  const dailyBudgetUsd = Number(input.dailyBudgetUsd);
  const days = Number(input.days);
  if (dailyBudgetUsd < 2 || dailyBudgetUsd > 1000 || days < 1 || days > 365 || dailyBudgetUsd * days < 10) {
    throw badRequest('The campaign budget or duration is outside the allowed range.');
  }

  const details = {};
  for (const [key, max] of Object.entries(STRING_FIELDS)) details[key] = cleanString(input[key], max);
  details.messageChannels = Array.isArray(input.messageChannels)
    ? [...new Set(input.messageChannels.filter(channel => MESSAGE_CHANNELS.includes(channel)))]
    : [];
  details.ageMin = intInRange(input.ageMin, 13, 65) ?? 18;
  details.ageMax = intInRange(input.ageMax, 13, 65) ?? 65;
  details.accessConfirmed = input.accessConfirmed === true;
  details.termsAccepted = input.termsAccepted === true;
  details.days = days;
  details.dailyBudgetUsd = dailyBudgetUsd;
  return { details, dailyBudgetUsd, days };
}
