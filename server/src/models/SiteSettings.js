import mongoose from 'mongoose';

// A single document (_id "site") holding every admin-editable website setting.
const siteSettingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'site' },
    settings: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedAt: { type: Date, default: Date.now }
  },
  { versionKey: false, minimize: false }
);

export const SiteSettings = mongoose.model('SiteSettings', siteSettingsSchema, 'site_settings');
