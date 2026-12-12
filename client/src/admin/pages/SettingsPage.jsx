import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';

const DEFAULTS = {
  brandName: 'SMMCaptain.xyz',
  topNote: 'বুস্ট করুন খুব সহজে',
  logoImage: '',
  heroTitle: 'এখন আপনার বিজনেসের জন্য বুস্ট বা অ্যাড রান করুন আপনি নিজেই।',
  heroDescription: 'পোস্ট বা ভিডিওর লিংক দিয়ে আপনি নিজেই এখন বুস্ট করতে পারবেন। আপনার পছন্দমতো কাস্টমার বেছে নিতে পারবেন। বাজেট, দিনের সংখ্যা এবং অন্যান্য সেটিংস নিজেই ঠিক করতে পারবেন। সবকিছু সেট করা হয়ে গেলে নিজেই বুস্টের অর্ডার সাবমিট করতে পারবেন।',
  orderGuideVideo: '',
  dollarRate: 150,
  invoiceMobileBankingNumber: '01648883782',
  exchangeRateNote: '— এক্সট্রা কোনো সার্ভিস চার্জ নেই।',
  profileUrl: 'https://www.facebook.com/',
  profileLabel: 'Facebook Profile — Demo Link',
  instructionVideo: 'https://youtu.be/O_YPBHqmFxQ?si=zcvCkVSxzFRAY7DM',
  supportWhatsapp: '8801300400618',
  supportWhatsappCommunityLink: 'https://chat.whatsapp.com/IdRgMpDssqZDy68i29Iq2H',
  supportCallNumber: '01300400618',
  noticeText: ''
};
/** Site settings sections, chosen from the sidebar with ?section=… Each lists the settings it edits. */
export const SETTINGS_SECTIONS = {
  notice: { title: 'Notice', keys: ['noticeText'] },
  brand: {
    title: 'Brand & Hero',
    keys: ['brandName', 'topNote', 'logoImage', 'dollarRate', 'exchangeRateNote', 'heroTitle', 'heroDescription', 'orderGuideVideo']
  },
  access: {
    title: 'Access & Support',
    keys: ['profileUrl', 'profileLabel', 'instructionVideo', 'supportWhatsapp', 'supportWhatsappCommunityLink', 'supportCallNumber']
  }
};
const sectionOf = key => Object.keys(SETTINGS_SECTIONS).find(id => SETTINGS_SECTIONS[id].keys.includes(key));

const countWords = text => (text.trim() ? text.trim().split(/\s+/u).length : 0);

function toFormValues(settings) {
  const merged = { ...DEFAULTS, ...settings };
  return { ...merged, dollarRate: String(merged.dollarRate ?? '') };
}

export default function SettingsPage() {
  const { request } = useAuth();
  const [params] = useSearchParams();
  const section = params.get('section') in SETTINGS_SECTIONS ? params.get('section') : 'notice';
  const formRef = useRef(null);
  const [values, setValues] = useState(() => toFormValues({}));
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState({ text: '', error: false });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.title = `${SETTINGS_SECTIONS[section].title} | SMMCaptain Admin`;
    setStatus({ text: '', error: false });
  }, [section]);

  useEffect(() => {
    request('/admin/settings')
      .then(({ settings }) => { setValues(toFormValues(settings)); setLoaded(true); })
      .catch(error => setStatus({ text: `Could not load settings: ${error.message}`, error: true }));
  }, [request]);

  const wordCount = countWords(values.noticeText || '');
  const set = event => setValues(current => ({ ...current, [event.target.name]: event.target.value }));

  // Shows a browser validation bubble on one field, or a message when the field is in another section.
  function reject(name, message) {
    const field = formRef.current.elements.namedItem(name);
    if (!field) {
      const other = SETTINGS_SECTIONS[sectionOf(name)]?.title || 'another section';
      setStatus({ text: `${message} (Fix it in ${other}.)`, error: true });
      return;
    }
    field.setCustomValidity(message);
    field.reportValidity();
    field.setCustomValidity('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (wordCount > 500) return reject('noticeText', 'Notice text can contain at most 500 words.');

    const supportWhatsapp = (values.supportWhatsapp || '').replace(/\D/g, '');
    if (supportWhatsapp && (supportWhatsapp.length < 8 || supportWhatsapp.length > 15)) {
      return reject('supportWhatsapp', 'Enter an international WhatsApp number with 8 to 15 digits.');
    }
    const supportCallNumber = (values.supportCallNumber || '').trim().replace(/[^\d+]/g, '');
    if (supportCallNumber && !/^\+?\d{8,15}$/.test(supportCallNumber)) {
      return reject('supportCallNumber', 'Enter a valid local or international phone number with 8 to 15 digits.');
    }
    if (values.supportWhatsappCommunityLink) {
      let valid = false;
      try {
        const url = new URL(values.supportWhatsappCommunityLink);
        valid = url.protocol === 'https:' && (url.hostname === 'chat.whatsapp.com' || url.hostname.endsWith('.chat.whatsapp.com'));
      } catch { /* invalid URL */ }
      if (!valid) return reject('supportWhatsappCommunityLink', 'Enter a valid https://chat.whatsapp.com invitation link.');
    }
    for (const key of ['profileUrl', 'logoImage', 'instructionVideo', 'orderGuideVideo']) {
      if (values[key] && !/^https?:\/\//i.test(values[key])) return reject(key, 'Enter a valid URL starting with http:// or https://');
    }
    if (values.orderGuideVideo && !/^https:\/\//i.test(values.orderGuideVideo)) {
      return reject('orderGuideVideo', 'Use a secure video link starting with https://');
    }

    setSaving(true);
    setStatus({ text: 'Saving…', error: false });
    try {
      const { settings } = await request('/admin/settings', {
        method: 'PUT',
        body: {
          settings: {
            ...values,
            dollarRate: Number(values.dollarRate),
            supportWhatsapp,
            supportCallNumber
          }
        }
      });
      setValues(toFormValues(settings));
      setStatus({ text: 'Saved. Reload the main page to see changes.', error: false });
    } catch (error) {
      setStatus({ text: `Save failed: ${error.message}`, error: true });
    } finally {
      setSaving(false);
    }
  }

  // Resets only the settings shown in the current section.
  function resetDefaults() {
    const defaults = toFormValues(DEFAULTS);
    setValues(current => ({
      ...current,
      ...Object.fromEntries(SETTINGS_SECTIONS[section].keys.map(key => [key, defaults[key]]))
    }));
    setStatus({ text: 'Defaults loaded. Click Save changes to publish them.', error: false });
  }

  const input = (name, props = {}) => <input id={name} name={name} value={values[name] ?? ''} onChange={set} {...props} />;

  return (
    <>
      <section className="dashboard">
        <div className="page-heading">
          <div><h1>{SETTINGS_SECTIONS[section].title}</h1></div>
        </div>
        <form ref={formRef} onSubmit={handleSubmit}>
          <fieldset disabled={!loaded} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            {section === 'notice' && (
              <>
              <section className="panel">
                <div className="panel-heading"><div><h2>Website notice bar</h2></div></div>
                <div className="fields">
                  <div className="field">
                    <label htmlFor="noticeText">Notice text <span className="optional">optional</span></label>
                    <textarea id="noticeText" name="noticeText" rows={4} placeholder="যেমন: নতুন অর্ডার দেওয়ার আগে মূল্য তালিকা দেখে নিন" value={values.noticeText} onChange={set} />
                    <small>The notice appears above the public page content and updates after saving. Maximum 500 words. <span aria-live="polite">{wordCount} / 500 words</span></small>
                  </div>
                </div>
              </section>
                </>
            )}
            {section === 'brand' && (
              <>
              <section className="panel">
                <div className="panel-heading"><div><h2>Brand &amp; header</h2></div></div>
                <div className="fields two-col">
                  <div className="field"><label htmlFor="brandName">Brand name</label>{input('brandName', { maxLength: 80, placeholder: 'SMMCaptain.xyz' })}</div>
                  <div className="field"><label htmlFor="topNote">Header message</label>{input('topNote', { maxLength: 140, placeholder: 'বুস্ট করুন খুব সহজে' })}</div>
                  <div className="field full"><label htmlFor="logoImage">Logo image URL <span className="optional">optional</span></label>{input('logoImage', { type: 'url', placeholder: 'https://example.com/logo.png' })}</div>
                </div>
              </section>
                <section className="panel">
                <div className="panel-heading"><div><h2>Homepage hero</h2></div></div>
                <div className="fields two-col">
                  <div className="field"><label htmlFor="dollarRate">Exchange rate (৳ per $1)</label>{input('dollarRate', { type: 'number', min: 1, max: 100000, step: 0.01, required: true, placeholder: '150' })}</div>
                  <div className="field full"><label htmlFor="exchangeRateNote">Exchange rate note</label>{input('exchangeRateNote', { maxLength: 140, placeholder: '— এক্সট্রা কোনো সার্ভিস চার্জ নেই।' })}</div>
                  <div className="field full"><label htmlFor="heroTitle">Main heading</label>{input('heroTitle', { maxLength: 180 })}</div>
                  <div className="field full"><label htmlFor="heroDescription">Description</label><textarea id="heroDescription" name="heroDescription" rows={3} maxLength={400} value={values.heroDescription} onChange={set} /></div>
                  <div className="field full"><label htmlFor="orderGuideVideo">How to order video URL <span className="optional">optional</span></label>{input('orderGuideVideo', { type: 'url', placeholder: 'YouTube URL or direct MP4 URL' })}</div>
                </div>
              </section>
                </>
            )}
            {section === 'access' && (
              <>
              <section className="panel">
                <div className="panel-heading"><div><h2>Facebook access &amp; help video</h2></div></div>
                <div className="fields two-col">
                  <div className="field full"><label htmlFor="profileUrl">Facebook profile URL</label>{input('profileUrl', { type: 'url', placeholder: 'https://www.facebook.com/your-profile' })}</div>
                  <div className="field full"><label htmlFor="profileLabel">Link text</label>{input('profileLabel', { maxLength: 120, placeholder: 'Facebook Profile' })}</div>
                  <div className="field full"><label htmlFor="instructionVideo">Instruction video URL <span className="optional">optional</span></label>{input('instructionVideo', { type: 'url', placeholder: 'YouTube URL or direct MP4 URL' })}</div>
                </div>
              </section>
                <section className="panel">
                <div className="panel-heading"><div><h2>Customer support links</h2></div></div>
                <div className="fields two-col">
                  <div className="field full"><label htmlFor="supportWhatsapp">WhatsApp support number</label>{input('supportWhatsapp', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 24, placeholder: '8801300400618' })}</div>
                  <div className="field full"><label htmlFor="supportWhatsappCommunityLink">WhatsApp announcement group link</label>{input('supportWhatsappCommunityLink', { type: 'url', placeholder: 'https://chat.whatsapp.com/...' })}</div>
                  <div className="field full"><label htmlFor="supportCallNumber">Direct SIM call number</label>{input('supportCallNumber', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 24, placeholder: '01300400618' })}</div>
                </div>
              </section>
                </>
            )}
            <div className="form-actions">
              <span className="save-status" aria-live="polite" style={status.error ? { color: '#c83d37' } : undefined}>{status.text}</span>
              <button className="button ghost" type="button" onClick={resetDefaults}>Reset defaults</button>
              <button className="button primary save" type="submit" disabled={saving}>Save changes <span>→</span></button>
            </div>
          </fieldset>
        </form>
        <footer>Changes apply to the public website after saving.</footer>
      </section>
    </>
  );
}
