import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../shared/api.js';
import { resolveVideo } from '../../shared/video.js';
import { SiteHeader } from '../components/SiteHeader.jsx';
import { SiteNotice } from '../components/SiteNotice.jsx';
import { textSetting, useSiteSettings } from '../SettingsContext.jsx';
import {
  bdDistricts,
  countryLabel,
  countryOptions,
  goalNames,
  goalOptions,
  messageTemplates,
  orderedBdDistricts,
  phoneCountryCodes
} from '../data/formData.js';

const DEFAULT_PROFILE_URL = 'https://www.facebook.com/';
const DEFAULT_PREVIEW_COPY = 'আপনার পণ্য বা সার্ভিস সম্পর্কে জানতে এখনই মেসেজ করুন!';
const URL_GOALS = ['traffic', 'awareness', 'engagement', 'views', 'app'];
const GENDER_LABELS = { all: 'সবাই', men: 'পুরুষ', women: 'নারী' };

const money = n => `৳${Math.round(n).toLocaleString('en-US')}`;
const bn = n => Number(n).toLocaleString('bn-BD');
const clampDaily = value => Math.max(2, Math.min(1000, Number(value) || 2));

function estimateFor(goal, total) {
  const ranges = {
    messages: [2, 8, 'মেসেজ'],
    views: [500, 2000, 'ভিডিও ভিউ'],
    leads: [0.5, 2, 'লিড'],
    sales: [0.2, 1, 'সম্ভাব্য বিক্রয়'],
    engagement: [15, 60, 'এনগেজমেন্ট'],
    traffic: [5, 25, 'ক্লিক'],
    awareness: [500, 1500, 'সম্ভাব্য রিচ']
  };
  const [low, high, unit] = ranges[goal] || [10, 40, 'অ্যাকশন'];
  return `আপনার এই বুস্ট ক্যাম্পেইন থেকে আনুমানিক ${Math.round(total * low).toLocaleString('en-US')}–${Math.round(total * high).toLocaleString('en-US')} ${unit} আসতে পারে। মেসেজের সংখ্যা ও ফলাফল আপনার কনটেন্ট, প্রোডাক্ট বা সার্ভিস, অডিয়েন্স এবং বিজ্ঞাপনের পারফরম্যান্সের ওপর নির্ভর করবে। এখানে দেখানো সংখ্যাটি আনুমানিক, কোনো নিশ্চয়তা নয়।`;
}

const ctaFor = goal => ({
  cta: goal === 'messages' ? 'Send Message' : goal === 'leads' ? 'Sign Up' : goal === 'sales' ? 'Shop Now' : goal === 'views' ? 'Watch Video' : 'Learn More',
  button: goal === 'messages' ? 'মেসেজ পাঠান' : goal === 'leads' ? 'নিবন্ধন করুন' : goal === 'sales' ? 'কিনুন' : goal === 'views' ? 'ভিডিও দেখুন' : 'আরও জানুন',
  headline: goal === 'sales' ? 'আপনার পণ্য এখনই দেখুন' : goal === 'views' ? 'আমাদের ভিডিওটি দেখুন' : 'আপনার ব্যবসা আরও এগিয়ে নিন'
});

function focusAndReveal(control) {
  if (!control) return;
  const target = control.closest('.field, .card, .accessbox') || control;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  control.focus({ preventScroll: true });
}

function focusFirstInvalidRequiredField(form) {
  const invalid = [...form.querySelectorAll('[required]')].find(control =>
    !control.disabled && control.getClientRects().length > 0 && !control.checkValidity()
  );
  if (!invalid) return false;
  focusAndReveal(invalid);
  invalid.reportValidity();
  return true;
}

function formatPhoneNumber(countryCode, value) {
  let phoneNumber = value.trim().replace(/\D/g, '');
  const cleanCountryCode = countryCode.replace(/\D/g, '');
  // Keep a number that already includes the selected country code as entered.
  if (phoneNumber.startsWith(cleanCountryCode)) return phoneNumber;
  // Bangladesh mobile numbers are commonly entered with a leading trunk zero.
  if (cleanCountryCode === '880' && phoneNumber.startsWith('0')) phoneNumber = phoneNumber.substring(1);
  return cleanCountryCode + phoneNumber;
}

function InstructionVideo({ url }) {
  if (url && /^https?:\/\//i.test(url)) {
    const youtube = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/i);
    const style = { width: '100%', height: '100%', minHeight: 220, border: 0, display: 'block' };
    return youtube
      ? <iframe src={`https://www.youtube-nocookie.com/embed/${youtube[1]}`} title="নির্দেশনামূলক ভিডিও" style={style} allowFullScreen />
      : <video src={url} controls title="নির্দেশনামূলক ভিডিও" style={style} />;
  }
  return (
    <iframe src="https://www.youtube-nocookie.com/embed/O_YPBHqmFxQ" title="মডারেটর রিকোয়েস্ট পাঠানোর নিয়ম" loading="lazy" allowFullScreen
      style={{ width: '100%', aspectRatio: '16/9', border: 0, display: 'block' }} />
  );
}

export default function HomePage() {
  const { settings } = useSiteSettings();
  const formRef = useRef(null);
  const toastTimer = useRef(null);

  const [toastMessage, setToastMessage] = useState('');
  const [modal, setModal] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState(null);

  // 1. Post and page access
  const [postLink, setPostLink] = useState('');
  const [alreadyHasAccess, setAlreadyHasAccess] = useState(false);
  const [accessConfirm, setAccessConfirm] = useState(false);
  // 2. Goal
  const [goal, setGoal] = useState('');
  const [goalOpen, setGoalOpen] = useState(false);
  const [channels, setChannels] = useState(['All']);
  const [adWhatsapp, setAdWhatsapp] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [leadType, setLeadType] = useState('Instant Form');
  const [leadOffer, setLeadOffer] = useState('');
  const [salesUrl, setSalesUrl] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('');
  // 3. Audience
  const [country, setCountry] = useState('BD');
  const [district, setDistrict] = useState('');
  const [upazila, setUpazila] = useState('');
  const [location, setLocation] = useState('');
  const [gender, setGender] = useState('all');
  const [ageMin, setAgeMin] = useState(18);
  const [ageMax, setAgeMax] = useState(65);
  const [interests, setInterests] = useState('');
  // 4. Time and budget
  const [customDays, setCustomDays] = useState('10');
  const [schedule, setSchedule] = useState('all');
  const [dailyBudget, setDailyBudget] = useState(5);
  const [dailyCustom, setDailyCustom] = useState('5');
  // 5. Contact
  const [phoneCountryCode, setPhoneCountryCode] = useState('+880');
  const [phone, setPhone] = useState('');
  const [terms, setTerms] = useState(false);

  useEffect(() => {
    document.body.classList.add('home-page');
    return () => {
      document.body.classList.remove('home-page');
      clearTimeout(toastTimer.current);
    };
  }, []);

  const rate = Number(settings.dollarRate) >= 1 ? Number(settings.dollarRate) : 150;
  const daily = clampDaily(dailyBudget);
  const days = Math.max(1, Number(customDays) || 1);
  const total = daily * days;
  const totalTaka = total * rate;
  const isBangladesh = country === 'BD';
  const whatsappSelected = channels.includes('WhatsApp') || channels.includes('All');
  const profileUrl = /^https?:\/\//i.test(settings.profileUrl || '') ? settings.profileUrl : DEFAULT_PROFILE_URL;
  const orderGuide = useMemo(() => resolveVideo(settings.orderGuideVideo, { httpsOnly: true }), [settings.orderGuideVideo]);
  const selectedGoal = goalOptions.find(option => option.value === goal);
  const preview = ctaFor(goal);
  const exchangeRateNote = typeof settings.exchangeRateNote === 'string' ? settings.exchangeRateNote : '— এক্সট্রা কোনো সার্ভিস চার্জ নেই।';

  const upazilaOptions = !district ? [] : district === 'সকল জেলা' ? [] : bdDistricts[district] || [];

  function toast(message) {
    setToastMessage(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(''), 3200);
  }

  function chooseGoal(value) {
    setGoal(value);
    setGoalOpen(false);
  }

  function toggleChannel(value, checked) {
    setChannels(current => {
      if (value === 'All') return checked ? ['All'] : current.filter(channel => channel !== 'All');
      let next = current.filter(channel => channel !== 'All' && channel !== value);
      if (checked) next.push(value);
      if (next.length === 3) next = ['All'];
      return next;
    });
  }

  function changeAge(which, value) {
    let min = which === 'min' ? Number(value) : ageMin;
    let max = which === 'max' ? Number(value) : ageMax;
    if (min >= max) {
      if (which === 'min') min = max - 1;
      else max = min + 1;
    }
    setAgeMin(min);
    setAgeMax(max);
  }

  function buildOrderDetails() {
    return {
      platform: 'Facebook',
      postLink: postLink.trim(),
      goal,
      goalLabel: goalNames[goal],
      messageChannels: channels,
      adWhatsapp: adWhatsapp.trim(),
      messageTemplate,
      customMessage: customMessage.trim(),
      countryCode: country,
      country: countryLabel(country),
      district,
      upazila,
      location: location.trim(),
      gender: GENDER_LABELS[gender],
      ageMin,
      ageMax,
      interests: interests.trim(),
      days,
      dailyBudgetUsd: daily,
      totalBudgetUsd: total,
      dollarRate: rate,
      totalBudgetBdt: totalTaka,
      schedule,
      scheduleStart: '',
      scheduleEnd: '',
      leadType,
      leadOffer: leadOffer.trim(),
      salesUrl: salesUrl.trim(),
      destinationUrl: destinationUrl.trim(),
      accessConfirmed: alreadyHasAccess || accessConfirm,
      termsAccepted: terms
    };
  }

  async function startPayment(checkout) {
    const data = await apiRequest('/checkout/payment-link', {
      method: 'POST',
      body: { checkoutId: checkout.checkoutId, checkoutToken: checkout.checkoutToken }
    });
    if (!data?.paymentUrl) throw new Error('UddoktaPay পেমেন্ট লিংক দেয়নি।');
    const paymentUrl = new URL(data.paymentUrl);
    if (paymentUrl.protocol !== 'https:') throw new Error('UddoktaPay নিরাপদ পেমেন্ট লিংক দেয়নি।');
    window.location.assign(paymentUrl.href);
  }

  function showPaymentRetry(error) {
    setModal({
      title: 'পেমেন্ট সম্পন্ন হয়নি',
      description: `পেমেন্ট লিংক তৈরি করা যায়নি: ${error.message || 'কিছুক্ষণ পর আবার চেষ্টা করুন।'} পেমেন্ট সম্পন্ন না হওয়া পর্যন্ত অর্ডার জমা হবে না।`,
      retry: true
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const form = formRef.current;
    if (focusFirstInvalidRequiredField(form)) return;
    if (!goal) {
      setGoalOpen(true);
      toast('অর্ডার করার আগে একটি ক্যাম্পেইন লক্ষ্য নির্বাচন করুন।');
      focusAndReveal(document.getElementById('goalToggle'));
      return;
    }
    if (ageMin > ageMax) { toast('বয়সের রেঞ্জ ঠিক করুন।'); focusAndReveal(document.getElementById('ageMinSlider')); return; }
    if (total < 10) { toast('মোট বিজ্ঞাপন বাজেট কমপক্ষে $১০ হতে হবে।'); focusAndReveal(document.getElementById('dailyBudget')); return; }
    if (!/^https?:\/\//i.test(postLink)) { toast('সঠিক পোস্ট/ভিডিও লিংক দিন।'); focusAndReveal(document.getElementById('postLink')); return; }
    if (!alreadyHasAccess && !accessConfirm) { toast('অ্যাক্সেস দেওয়ার নির্দেশনা অনুসরণ করে নিশ্চিত করুন।'); focusAndReveal(document.getElementById('accessConfirm')); return; }
    if (!channels.length && goal === 'messages') { toast('অন্তত একটি মেসেজ চ্যানেল নির্বাচন করুন।'); focusAndReveal(form.querySelector('input[name="channel"]')); return; }

    const formattedPhone = formatPhoneNumber(phoneCountryCode, phone);
    if (formattedPhone.length < 8 || formattedPhone.length > 15) {
      toast('সঠিক WhatsApp নম্বর দিন।');
      focusAndReveal(document.getElementById('phone'));
      return;
    }

    setSubmitting(true);
    let checkout = null;
    try {
      checkout = await apiRequest('/checkout/intents', {
        method: 'POST',
        body: { customerPhone: formattedPhone, adWhatsapp: adWhatsapp.trim(), details: buildOrderDetails() }
      });
      if (!checkout?.checkoutId || !checkout?.checkoutToken) throw new Error('নিরাপদ পেমেন্ট রেফারেন্স তৈরি হয়নি।');
      setPendingCheckout(checkout);
      await startPayment(checkout);
    } catch (error) {
      console.error('Order or payment setup failed.', error);
      if (checkout) showPaymentRetry(error);
      else toast(`অর্ডার জমা হয়নি: ${error.message || 'আবার চেষ্টা করুন।'}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function retryPayment() {
    if (!pendingCheckout) return;
    setRetrying(true);
    try {
      await startPayment(pendingCheckout);
    } catch (error) {
      console.error('Could not retry UddoktaPay checkout.', error);
      showPaymentRetry(error);
    } finally {
      setRetrying(false);
    }
  }

  async function copyProfileLink() {
    try {
      await navigator.clipboard.writeText(profileUrl);
      toast('Facebook আইডি লিংক কপি হয়েছে।');
    } catch {
      toast(`Facebook ID: ${profileUrl}`);
    }
  }

  return (
    <>
      <SiteHeader variant="home" />
      <SiteNotice />
      <section className="hero">
        <div className={`hero-inner${orderGuide ? ' has-order-guide' : ''}`}>
          <div className="hero-copy">
            <h1>{textSetting(settings, 'heroTitle', 'এখন আপনার বিজনেসের জন্য বুস্ট বা অ্যাড রান করুন আপনি নিজেই।')}</h1>
            <div className="hero-pill">
              <strong id="heroExchangeRate">{`৳${rate.toLocaleString('bn-BD')} / $১`}</strong>
              <span id="heroExchangeRateNote" hidden={!exchangeRateNote.trim()}>{exchangeRateNote}</span>
            </div>
            <p>{textSetting(settings, 'heroDescription', 'পোস্ট বা ভিডিওর লিংক দিয়ে আপনি নিজেই এখন বুস্ট করতে পারবেন। আপনার পছন্দমতো কাস্টমার বেছে নিতে পারবেন। বাজেট, দিনের সংখ্যা এবং অন্যান্য সেটিংস নিজেই ঠিক করতে পারবেন। সবকিছু সেট করা হয়ে গেলে নিজেই বুস্টের অর্ডার সাবমিট করতে পারবেন।')}</p>
            <Link className="hero-track-link" to="/track">অর্ডার স্টেটাস দেখুন<span aria-hidden="true">↗</span></Link>
          </div>
          <div className="hero-guide-column">
            <section className="hero-order-guide" id="heroOrderGuide" aria-labelledby="heroOrderGuideTitle" hidden={!orderGuide}>
              <h2 id="heroOrderGuideTitle">অর্ডার করার নিয়ম দেখুন</h2>
              <div className="hero-order-guide-media" id="heroOrderGuideMedia">
                {orderGuide?.kind === 'youtube' && (
                  <iframe src={orderGuide.src} title="অর্ডার করার নিয়ম" loading="lazy" allowFullScreen
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" />
                )}
                {orderGuide?.kind === 'video' && <video src={orderGuide.src} title="অর্ডার করার নিয়ম" controls playsInline preload="metadata" />}
              </div>
            </section>
          </div>
        </div>
      </section>

      <main className="container">
        <div className="maincol">
          <form id="campaignForm" ref={formRef} noValidate onSubmit={handleSubmit}>
            <section className="card">
              <div className="cardhead">
                <div className="num">১</div>
                <div><h2>বুস্ট বা অ্যাড রান করার জন্য নিচের তথ্যগুলো পূরণ করুন।</h2></div>
              </div>
              <div className="platform selected">
                <div className="fbicon">f</div>
                <div><strong>Facebook</strong><small>Facebook বিজ্ঞাপন</small></div>
                <span style={{ marginLeft: 'auto', color: '#1877f2', fontWeight: 900 }}>✓</span>
              </div>
              <div className="field">
                <label htmlFor="postLink">আপনার পোস্ট বা ভিডিওর লিংক দিন <span style={{ color: '#d94841' }}>*</span></label>
                <input className="input" id="postLink" type="url" placeholder="https://www.facebook.com/..." required value={postLink} onChange={e => setPostLink(e.target.value)} />
                <div className="hint">যে পোস্ট বা ভিডিওটিতে বুস্ট বা অ্যাড রান দিতে চান, তার লিংক দিন।</div>
              </div>
              <div className="accessbox">
                <label className="existing-access-choice" htmlFor="alreadyHasPageAccess">
                  <input type="checkbox" id="alreadyHasPageAccess" aria-controls="accessInstructions" aria-expanded={!alreadyHasAccess}
                    checked={alreadyHasAccess} onChange={e => setAlreadyHasAccess(e.target.checked)} />
                  <span><strong>আপনি কি ইতোমধ্যে Page Access দিয়েছেন?</strong><small>আগে থেকেই আমাদের Page Moderator / Access দিয়ে থাকলে টিক দিন। নতুন করে অ্যাক্সেস দেওয়ার দরকার নেই।</small></span>
                </label>
                <div id="accessInstructions" hidden={alreadyHasAccess}>
                  <strong>যদি এখনো Facebook Page Access দেওয়া না থাকে, তাহলে প্রথমে এই Facebook আইডিতে Friend Request পাঠান।</strong>
                  <div className="sub">নিচের বাটনে ক্লিক করলে Facebook প্রোফাইল খুলবে। সেখানে Friend Request পাঠিয়ে দিন।</div>
                  <a className="primary" style={{ display: 'block', textAlign: 'center', textDecoration: 'none', padding: 11, marginTop: 10 }}
                    id="friendRequestBtn" href={profileUrl} target="_blank" rel="noopener noreferrer">Facebook প্রোফাইল খুলুন ও Friend Request পাঠান ↗</a>
                  <div className="profile-copy"><button className="mini-btn" type="button" id="copyId" onClick={copyProfileLink}>Facebook ID লিংক কপি করুন</button></div>
                  <div className="access-divider" />
                  <strong>Friend Request গ্রহণ করার পরে আপনার Facebook Page থেকে Moderator / Page Access Request পাঠান।</strong>
                  <div style={{ marginTop: 13 }}>
                    <strong style={{ fontSize: 13 }}>কীভাবে মডারেটর রিকোয়েস্ট পাঠাবেন, ভিডিও দেখুন।</strong>
                    <div id="videoPreview" style={{ marginTop: 8, borderRadius: 12, overflow: 'hidden', background: '#101827', minHeight: 150, display: 'grid', placeItems: 'center', color: 'white', textAlign: 'center', padding: 18 }}>
                      <InstructionVideo url={settings.instructionVideo} />
                    </div>
                  </div>
                  <label className="inline access-confirm" style={{ marginTop: 13 }}>
                    <input type="checkbox" id="accessConfirm" checked={accessConfirm} onChange={e => setAccessConfirm(e.target.checked)} /> ✅ আমি Facebook পেজের মডারেটর রিকোয়েস্ট পাঠিয়েছি।
                  </label>
                  <div className="hint">পাসওয়ার্ড বা লগইন কোড কখনো শেয়ার করবেন না।</div>
                </div>
              </div>
            </section>

            <section className="card">
              <div className="cardhead">
                <div className="num">২</div>
                <div>
                  <h2>আপনি বুস্টের মাধ্যমে কী পেতে চান?</h2>
                  <p className="sub">আপনার ব্যবসার লক্ষ্য অনুযায়ী একটি অপশন বেছে নিন।</p>
                </div>
              </div>
              <div className="field goal-field">
                <span className="field-label">বুস্টের লক্ষ্য নির্বাচন করুন।</span>
                <button className="goal-toggle" id="goalToggle" type="button" aria-expanded={goalOpen} aria-controls="goalOptions" onClick={() => setGoalOpen(open => !open)}>
                  <span id="goalCurrentIcon" className={selectedGoal ? `goal-icon ${selectedGoal.iconClass}` : 'goal-icon'} aria-hidden="true">{selectedGoal ? selectedGoal.icon : '◎'}</span>
                  <span className="goal-copy">
                    <strong id="goalCurrentTitle">{selectedGoal ? selectedGoal.title : 'বুস্টের লক্ষ্য নির্বাচন করুন।'}</strong>
                    <small id="goalCurrentDescription">{selectedGoal ? selectedGoal.description : 'আপনার বুস্ট দিয়ে কী রেজাল্ট চান বা কী পেতে চান, তা বেছে নিন।'}</small>
                  </span>
                  <span className="goal-toggle-label" id="goalToggleLabel">{selectedGoal ? 'লক্ষ্য পরিবর্তন করুন⌄' : 'লক্ষ্য বেছে নিন⌄'}</span>
                </button>
                <div className="goal-options" id="goalOptions" role="radiogroup" aria-label="বুস্টের লক্ষ্য নির্বাচন" hidden={!goalOpen}>
                  {goalOptions.map(option => (
                    <label className="goal-option" key={option.value}>
                      <span className={`goal-icon ${option.iconClass}`} aria-hidden="true">{option.icon}</span>
                      <span className="goal-copy"><strong>{option.title}</strong><small>{option.description}</small><span className="goal-good">{option.good}</span></span>
                      <input type="radio" name="goalChoice" value={option.value} aria-label={option.title} checked={goal === option.value} onChange={() => chooseGoal(option.value)} />
                    </label>
                  ))}
                </div>
              </div>

              <div id="messagingFields" className={goal === 'messages' ? '' : 'hidden'}>
                <div className="field">
                  <label>আপনার বুস্টের মেসেজ কোথায় নিতে চান?</label>
                  <div className="pillgrid">
                    {[['All', '✓ সব জায়গায়'], ['Messenger', '🔵 Messenger'], ['WhatsApp', '🟢 WhatsApp'], ['Instagram', '📸 Instagram']].map(([value, label]) => (
                      <label className="choice" key={value}>
                        <input type="checkbox" name="channel" value={value} checked={channels.includes(value)} onChange={e => toggleChannel(value, e.target.checked)} />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="hint">আপনি চাইলে সব জায়গায় মেসেজ নিতে পারেন। এছাড়াও আলাদাভাবে শুধু Messenger, শুধু WhatsApp অথবা শুধু Instagram-এ কাস্টমারের মেসেজ নিতে পারবেন।<br /><br />নোট: WhatsApp বা Instagram-এ মেসেজ নিতে চাইলে আপনার Facebook Page-এর সঙ্গে সংশ্লিষ্ট WhatsApp নম্বর বা Instagram অ্যাকাউন্ট কানেক্ট করা থাকতে হবে।</div>
                  <div id="whatsappNumberField" className={`field${whatsappSelected ? '' : ' hidden'}`}>
                    <label htmlFor="adWhatsappNumber">কাস্টমারের মেসেজ যে WhatsApp নম্বরে নিতে চান, সেটি লিখুন।</label>
                    <input className="input" id="adWhatsappNumber" type="tel" placeholder="যেমন: +8801XXXXXXXXX" autoComplete="tel" required={whatsappSelected}
                      value={adWhatsapp} onChange={e => setAdWhatsapp(e.target.value)} />
                    <div className="hint">এই নম্বরে বুস্ট থেকে আসা কাস্টমারের WhatsApp মেসেজ যাবে।</div>
                  </div>
                </div>
                <div className="field">
                  <label>কাস্টমারকে কি কোনো মেসেজ বা Greeting Text দিতে চান?</label>
                  <select id="messageTemplate" value={messageTemplate} onChange={e => setMessageTemplate(e.target.value)}>
                    <option value="">নিজের মেসেজ লিখব</option>
                    {messageTemplates.map(template => <option key={template}>{template}</option>)}
                  </select>
                  <div id="customMessageArea" hidden={messageTemplate !== ''}>
                    <textarea id="customMessage" placeholder="আপনার Greeting Text বা কাস্টমারের জন্য প্রশ্ন লিখুন" value={customMessage} onChange={e => setCustomMessage(e.target.value)} />
                    <div className="hint">এটি দেওয়া বাধ্যতামূলক নয়। Greeting Text না দিলেও অর্ডার করা যাবে।</div>
                  </div>
                </div>
              </div>

              <div id="leadFields" className={goal === 'leads' ? '' : 'hidden'}>
                <div className="field">
                  <label>লিড সংগ্রহের পদ্ধতি</label>
                  <div className="pillgrid">
                    <label className="choice"><input type="radio" name="leadType" value="Instant Form" checked={leadType === 'Instant Form'} onChange={() => setLeadType('Instant Form')} /><span>Instant Form</span></label>
                    <label className="choice"><input type="radio" name="leadType" value="Website" checked={leadType === 'Website'} onChange={() => setLeadType('Website')} /><span>ওয়েবসাইট</span></label>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="leadOffer">কী তথ্য সংগ্রহ করবেন?</label>
                  <input className="input" id="leadOffer" placeholder="যেমন: নাম, ফোন নম্বর, আগ্রহ" value={leadOffer} onChange={e => setLeadOffer(e.target.value)} />
                </div>
              </div>

              <div id="salesFields" className={goal === 'sales' ? '' : 'hidden'}>
                <div className="field">
                  <label htmlFor="salesUrl">ওয়েবসাইট / পণ্যের লিংক</label>
                  <input className="input" id="salesUrl" type="url" placeholder="https://example.com/product" value={salesUrl} onChange={e => setSalesUrl(e.target.value)} />
                </div>
                <div className="hint">Sales ক্যাম্পেইনের জন্য Pixel/Conversions API ও ইভেন্ট সেটআপ লাগতে পারে।</div>
              </div>

              <div id="urlGoalFields" className={URL_GOALS.includes(goal) ? '' : 'hidden'}>
                <div className="field">
                  <label htmlFor="destinationUrl">গন্তব্য লিংক</label>
                  <input className="input" id="destinationUrl" type="url" placeholder="https://example.com" value={destinationUrl} onChange={e => setDestinationUrl(e.target.value)} />
                </div>
              </div>
            </section>

            <section className="card">
              <div className="cardhead">
                <div className="num">৩</div>
                <div>
                  <h2>অডিয়েন্স ডিটেইলস</h2>
                  <p className="sub">আপনি কোন ধরনের মানুষের কাছে আপনার বুস্ট বা অ্যাড রান পৌঁছাতে চান? লোকেশন এবং বাকি তথ্য দিন।</p>
                </div>
              </div>
              <div className="field">
                <label htmlFor="country">দেশ নির্বাচন করুন</label>
                <select id="country" value={country} onChange={e => { setCountry(e.target.value); setDistrict(''); setUpazila(''); }}>
                  {countryOptions.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
                </select>
              </div>
              <div id="bangladeshLocationFields" className={isBangladesh ? '' : 'hidden'}>
                <div className="grid2">
                  <div className="field">
                    <label htmlFor="district">জেলা নির্বাচন করুন</label>
                    <select id="district" value={district} onChange={e => { setDistrict(e.target.value); setUpazila(e.target.value ? 'সকল উপজেলা' : ''); }}>
                      <option value="">জেলা নির্বাচন করুন</option>
                      {orderedBdDistricts.map(name => <option key={name}>{name}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="upazila">উপজেলা নির্বাচন করুন</label>
                    <select id="upazila" value={upazila} onChange={e => setUpazila(e.target.value)}>
                      {district
                        ? <option value="সকল উপজেলা">সকল উপজেলা</option>
                        : <option value="">আগে জেলা নির্বাচন করুন</option>}
                      {upazilaOptions.map(name => <option key={name}>{name}</option>)}
                    </select>
                  </div>
                </div>
              </div>
              <div className="field">
                <label htmlFor="location">এলাকা বা শহরের নাম (ঐচ্ছিক)</label>
                <input className="input" id="location" placeholder={isBangladesh ? 'যেমন: সাভার, আমিনবাজার, আশুলিয়া' : 'আপনার শহর বা এলাকার নাম লিখুন'}
                  value={location} onChange={e => setLocation(e.target.value)} />
              </div>
              <div className="field audience-field">
                <label className="field-label">লিঙ্গ <span className="info-mark" title="যাদের কাছে বিজ্ঞাপন পৌঁছাবে">ⓘ</span></label>
                <div className="gender-options" role="radiogroup" aria-label="লিঙ্গ নির্বাচন">
                  {Object.entries(GENDER_LABELS).map(([value, label]) => (
                    <label className="gender-option" key={value}>
                      <span>{label}</span>
                      <input type="radio" name="genderChoice" value={value} aria-label={label} checked={gender === value} onChange={() => setGender(value)} />
                    </label>
                  ))}
                </div>
              </div>
              <div className="field audience-field age-field">
                <label className="field-label" htmlFor="ageMinSlider">বয়স <span className="info-mark" title="সর্বনিম্ন ও সর্বোচ্চ বয়স নির্বাচন করুন">ⓘ</span></label>
                <div className="age-range-row">
                  <span id="ageMinDisplay">{ageMin.toLocaleString('bn-BD')}</span>
                  <div className="dual-age-slider" id="ageSliderTrack"
                    style={{ '--age-start': `${((ageMin - 18) / 47) * 100}%`, '--age-end': `${((ageMax - 18) / 47) * 100}%` }}>
                    <div className="dual-age-track" /><div className="dual-age-fill" id="ageSliderFill" />
                    <input className="dual-age-input" type="range" id="ageMinSlider" min="18" max="65" value={ageMin} aria-label="সর্বনিম্ন বয়স" onChange={e => changeAge('min', e.target.value)} />
                    <input className="dual-age-input" type="range" id="ageMaxSlider" min="18" max="65" value={ageMax} aria-label="সর্বোচ্চ বয়স" onChange={e => changeAge('max', e.target.value)} />
                  </div>
                  <span id="ageMaxDisplay">{ageMax === 65 ? '৬৫+' : ageMax.toLocaleString('bn-BD')}</span>
                </div>
              </div>
              <div className="field">
                <label htmlFor="interests">আপনি কী ধরনের কাস্টমার চান, সেটা লিখুন।</label>
                <input className="input" id="interests" placeholder="যেমন: যারা অনলাইনে শপিং করেন, অনলাইনে কেনাকাটা করতে পছন্দ করেন অথবা ট্রাভেলিং ভালোবাসেন।"
                  value={interests} onChange={e => setInterests(e.target.value)} />
                <div className="hint">আপনি কী ধরনের কাস্টমার চান, শুধু আমাদের সেটা জানান। আপনার ব্যবসার ধরন ও চাহিদা অনুযায়ী আমাদের ডিজিটাল মার্কেটার ও অ্যাড এক্সপার্টরা আপনার বিজ্ঞাপনের জন্য উপযুক্ত টার্গেটিং সেটআপ করে দেবেন, যাতে ভালো রেজাল্ট পাওয়ার সম্ভাবনা বাড়ে।</div>
              </div>
            </section>

            <section className="card">
              <div className="cardhead">
                <div className="num">৪</div>
                <div><h2>সময় ও বাজেট</h2><p className="sub">দিন ও ডলারের পরিমাণ সেট করুন।</p></div>
              </div>
              <div className="grid2">
                <div className="field duration-field">
                  <label htmlFor="customDays">কত দিনের বিজ্ঞাপন চালাতে চান?</label>
                  <input className="input" id="customDays" type="number" min="1" max="365" placeholder="দিনের সংখ্যা লিখুন" value={customDays} onChange={e => setCustomDays(e.target.value)} />
                  <div className="hint">দ্রুত বেছে নিতে চাইলে:{' '}
                    {[['5', '৫ দিন'], ['7', '১ সপ্তাহ'], ['10', '১০ দিন'], ['30', '১ মাস']].map(([value, label]) => (
                      <span key={value}><button type="button" className="mini-btn quickday" onClick={() => setCustomDays(value)}>{label}</button>{' '}</span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="field">
                <label>বিজ্ঞাপন কোন সময় চালাতে চান?</label>
                <div className="pillgrid">
                  <label className="choice"><input type="radio" name="schedule" value="all" checked={schedule === 'all'} onChange={() => setSchedule('all')} /><span>🌞 ২৪ ঘণ্টা</span></label>
                  <label className="choice"><input type="radio" name="schedule" value="business" checked={schedule === 'business'} onChange={() => setSchedule('business')} /><span>🕗 বিজনেস আওয়ার (সকাল ৮টা–রাত ১০টা)</span></label>
                </div>
              </div>
              <div className="budgetbox">
                <div className="rangehead">
                  <div>
                    <label htmlFor="dailyBudget" style={{ fontWeight: 800, fontSize: 14 }}>প্রতিদিন কত ডলার খরচ করবেন?</label>
                    <div className="hint">সর্বনিম্ন $২ · সর্বোচ্চ $১,০০০</div>
                  </div>
                </div>
                <input className="range" type="range" id="dailyBudget" min="2" max="1000" step="1" value={dailyBudget}
                  onChange={e => { setDailyBudget(Number(e.target.value)); setDailyCustom(e.target.value); }} />
                <div className="grid2">
                  <div className="field" style={{ marginBottom: 5 }}>
                    <label htmlFor="dailyCustom">অথবা ডলার লিখুন ($)</label>
                    <input className="input" id="dailyCustom" type="number" min="2" max="1000" step="1" value={dailyCustom}
                      onChange={e => { setDailyCustom(e.target.value); setDailyBudget(clampDaily(e.target.value)); }} />
                  </div>
                  <div className="field" style={{ marginBottom: 5 }}>
                    <label htmlFor="dollarRate">প্রতি ডলারের মূল্য (৳)</label>
                    <input className="input rate-display" id="dollarRate" type="number" min="1" value={rate} readOnly aria-readonly="true" />
                  </div>
                </div>
                <div className="moneyline"><span>দৈনিক বাজেট</span><strong id="dailyTaka">{money(daily * rate)}</strong></div>
                <div className="moneyline"><span>মোট বিজ্ঞাপন বাজেট</span><strong id="totalUsd">{`$${total.toLocaleString('en-US')}`}</strong></div>
                <div className="moneyline"><span>মোট টাকা</span><strong id="totalTaka">{money(totalTaka)}</strong></div>
                <div className="moneyline"><span>এক্সট্রা কোনো সার্ভিস চার্জ নেই।</span></div>
                <div className="estimate" id="estimate">{estimateFor(goal, total)}</div>
                <div className="notice">ন্যূনতম মোট বাজেট $১০। দৈনিক বাজেট × দিনের সংখ্যা অনুযায়ী মোট বিজ্ঞাপন বাজেট হিসাব করা হয়।</div>
              </div>
            </section>

            <section className="card">
              <div className="cardhead">
                <div className="num">৫</div>
                <div><h2>যোগাযোগের তথ্য</h2><p className="sub">অর্ডার সম্পর্কে আপনার সঙ্গে যোগাযোগ করার জন্য আপনার WhatsApp নম্বর দিন।</p></div>
              </div>
              <div className="field">
                <label htmlFor="phone">আপনার WhatsApp নম্বর দিন *</label>
                <div className="phone-input-group">
                  <select id="phoneCountryCode" aria-label="দেশের কান্ট্রি কোড" autoComplete="tel-country-code" value={phoneCountryCode} onChange={e => setPhoneCountryCode(e.target.value)}>
                    {phoneCountryCodes.map(code => <option key={code} value={code}>{code}</option>)}
                  </select>
                  <input className="input" id="phone" required type="tel" inputMode="tel" autoComplete="tel-national" maxLength={24} placeholder="1XXXXXXXXX"
                    value={phone} onChange={e => setPhone(e.target.value)} />
                </div>
                <div className="hint">এই নম্বরে অর্ডার সম্পর্কে যোগাযোগ করা হবে।</div>
              </div>
              <label className="inline" style={{ fontSize: 12 }}>
                <input id="terms" type="checkbox" required checked={terms} onChange={e => setTerms(e.target.checked)} /> আমি তথ্যগুলো যাচাই করেছি এবং বুঝেছি।
              </label>
            </section>

            <section className="card payment-choice-card" hidden>
              <div className="cardhead">
                <div className="num">৬</div>
                <div><h2>পেমেন্ট পদ্ধতি</h2><p className="sub">অর্ডার নিশ্চিত করতে UddoktaPay-এর মাধ্যমে পেমেন্ট করুন।</p></div>
              </div>
              <label className="payment-choice" htmlFor="paymentMethodUddokta">
                <input id="paymentMethodUddokta" type="radio" name="paymentMethod" value="uddoktapay" defaultChecked />
                <span className="payment-choice-mark" aria-hidden="true">৳</span>
                <span className="payment-choice-copy"><strong>UddoktaPay</strong><small>bKash, Nagad, Rocket ও অন্যান্য উপলভ্য পেমেন্ট মাধ্যম</small></span>
                <span className="payment-choice-check" aria-hidden="true">✓</span>
              </label>
              <p className="payment-summary">পরিশোধযোগ্য: <strong id="paymentAmount">{money(totalTaka)}</strong></p>
            </section>

            <button className="primary" type="submit" id="submitOrderBtn" disabled={submitting}>
              {submitting ? 'প্রক্রিয়াধীন…' : `৳${Math.round(totalTaka).toLocaleString('bn-BD')} পরিশোধ করে অর্ডার করুন →`}
            </button>
          </form>
        </div>

        <aside className="summary">
          <section className="card">
            <div className="summary-title"><h2 style={{ fontSize: 17, margin: 0 }}>আপনার বিজ্ঞাপনের প্রিভিউ</h2></div>
            <div className="adpreview">
              <div className="adhead">
                <div className="avatar">f</div>
                <div><strong>আপনার Facebook পেজ</strong><small>Sponsored · এখনই</small></div>
              </div>
              <div className="adcopy" id="previewCopy">{customMessage.trim() || messageTemplate || DEFAULT_PREVIEW_COPY}</div>
              <div className="advisual" id="adPreviewMedia">
                <div id="adPreviewFallback">
                  <div className="adlabel">SMMCAPTAIN CAMPAIGN</div>
                  <strong id="previewHeadline">{preview.headline}</strong>
                  <small>আপনার ব্র্যান্ডের জন্য বিজ্ঞাপন</small>
                </div>
              </div>
              <div className="adcta">
                <span id="previewCta">{preview.cta}</span>
                <button type="button" id="previewButton" onClick={() => toast('এটি শুধু বিজ্ঞাপনের প্রিভিউ—কোনো বিজ্ঞাপন প্রকাশ হয়নি।')}>{preview.button}</button>
              </div>
            </div>
            <div className="summaryrows">
              <div className="sumrow"><span>ক্যাম্পেইন লক্ষ্য</span><strong id="sumGoal">{goalNames[goal] || 'নির্বাচন করা হয়নি'}</strong></div>
              <div className="sumrow"><span>সময়কাল</span><strong id="sumDays">{`${bn(days)} দিন`}</strong></div>
              <div className="sumrow"><span>দৈনিক বাজেট</span><strong id="sumDaily">{`$${daily.toLocaleString('en-US')}`}</strong></div>
              <div className="sumrow"><span>মোট বাজেট</span><strong id="sumTotalUsd">{`$${total.toLocaleString('en-US')}`}</strong></div>
              <div className="sumrow"><span>দেশ</span><strong id="sumCountry">{countryLabel(country)}</strong></div>
            </div>
            <div className="total"><small>মোট টাকা</small><strong id="sumTotalTaka">{money(totalTaka)}</strong><small>এক্সট্রা কোনো সার্ভিস চার্জ নেই।</small></div>
            <button type="button" className="secondary" style={{ width: '100%' }} id="scrollBudget"
              onClick={() => document.getElementById('dailyBudget')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>বাজেট পরিবর্তন করুন</button>
          </section>
        </aside>
      </main>

      <footer className="footnote">
        © {new Date().getFullYear()} SMMCaptain.xyz · Facebook ও Meta তাদের নিজস্ব ট্রেডমার্কের মালিক।
        <div className="footerlinks"><span>গোপনীয়তা নীতি</span><span>·</span><span>শর্তাবলি</span><span>·</span><span>সাপোর্ট</span></div>
      </footer>

      <div id="toast" className={`toast${toastMessage ? '' : ' hidden'}`} role="status">{toastMessage}</div>

      {modal && (
        <div id="modalBack" className="modalback" role="dialog" aria-modal="true" aria-labelledby="modalTitle"
          onClick={event => { if (event.target === event.currentTarget) setModal(null); }}>
          <div className="modal">
            <h2 id="modalTitle">{modal.title}</h2>
            <p className="sub" id="modalDescription">{modal.description}</p>
            {modal.retry && (
              <button className="primary" type="button" id="retryPaymentBtn" style={{ width: '100%', marginTop: 12 }} disabled={retrying} onClick={retryPayment}>
                {retrying ? 'প্রক্রিয়াধীন…' : 'পেমেন্ট আবার চেষ্টা করুন'}
              </button>
            )}
            <button className="primary" type="button" id="closeModal" style={{ width: '100%', marginTop: 12 }} onClick={() => setModal(null)}>ঠিক আছে</button>
          </div>
        </div>
      )}
    </>
  );
}
