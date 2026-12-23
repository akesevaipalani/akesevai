import React, { useState } from 'react';
import {
  MapPin,
  Phone,
  Clock,
  Printer,
  FileText,
  BookOpen,
  CreditCard,
  Camera,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  ArrowRight
} from 'lucide-react';
import SpaLink from '../components/SpaLink';
import GoogleMapEmbed from '../components/GoogleMapEmbed';

export const pageMeta = {
  id: 'palani-esevai-services',
  title: 'Palani e-Sevai Centre | Walk-In Digital Services & Tools | AK E-SEVAI Mill Road'
};

export default function PalaniEsevaiServicesPage({ navigate, lang = 'ta' }) {
  const isTa = lang === 'ta';
  const [openFaq, setOpenFaq] = useState(null);

  const services = [
    {
      icon: Printer,
      titleTa: 'ஜெராக்ஸ் & லேசர் கலர் பிரிண்டிங்',
      titleEn: 'Xerox & Laser Colour Printing',
      descTa: 'A4 / Legal கருப்பு-வெள்ளை ஜெராக்ஸ், உயர்தர லேசர் கலர் பிரிண்டிங், மற்றும் வாட்ஸ்அப் மூலம் ஆவணங்களை அனுப்பி உடனே பிரிண்ட் எடுக்கும் வசதி.',
      descEn: 'B/W Xerox, high-clarity laser colour printing, A4/Legal scanning, and instant WhatsApp document printing.',
      link: '/xerox-printing'
    },
    {
      icon: FileText,
      titleTa: 'தமிழ் & ஆங்கிலம் தட்டச்சு (Typing)',
      titleEn: 'Tamil & English Document Typing',
      descTa: 'தமிழ் யூனிகோட் / பாமினி தட்டச்சு, விண்ணப்பங்கள், மனுக்கள், ஒப்பந்தப் பத்திரங்கள் மற்றும் பயோடேட்டா தயாரிப்பு.',
      descEn: 'Professional Tamil (Unicode/Bamini) and English typing for petitions, agreements, resumes, and project documentation.',
      link: '/typing-services'
    },
    {
      icon: BookOpen,
      titleTa: 'ஸ்பைரல் பைண்டிங் & லேமினேஷன்',
      titleEn: 'Spiral Binding & Lamination',
      descTa: 'கல்லூரி ப்ராஜெக்ட் அறிக்கைகள், புத்தகங்கள் ஸ்பைரல் பைண்டிங் மற்றும் சான்றிதழ், ஆதார், பட்டா லேமினேஷன்.',
      descEn: 'Coil spiral binding for project reports, soft binding, and durable thermal lamination for certificates.',
      link: '/spiral-binding'
    },
    {
      icon: CreditCard,
      titleTa: 'பான் கார்டு & அரசு சான்றிதழ் உதவி',
      titleEn: 'PAN Card & Certificate Guidance',
      descTa: 'புதிய பான் கார்டு, பான் பெயர்/பிறந்த தேதி திருத்தம், வருமானம், சாதி, இருப்பிடச் சான்றிதழ் விண்ணப்ப வழிகாட்டல்.',
      descEn: 'New PAN (Form 49A), correction guidance, Income, Community, Legal Heir, and Nativity certificate preparation.',
      link: '/certificate-services'
    },
    {
      icon: Camera,
      titleTa: 'பாஸ்போர்ட் போட்டோ & அச்சுத் தாள்கள்',
      titleEn: 'Instant Passport Photos & Prints',
      descTa: '3.5x4.5 செ.மீ அரசு பாஸ்போர்ட் போட்டோக்கள், 4x6 / A4 போட்டோ தாள்கள் மற்றும் 200+ GSM பளபளப்பான ஸ்டுடியோ அச்சு.',
      descEn: 'Official 3.5x4.5 cm passport photos, 4x6 print sheets, and instant glossy studio prints on 200+ GSM paper.',
      link: '/tools/passport-size-photo'
    },
    {
      icon: Clock,
      titleTa: 'நேரடி டோக்கன் முன்பதிவு முறை',
      titleEn: 'Live Queue Token System',
      descTa: 'மையத்திற்கு வரும் முன் ஆன்லைனில் டோக்கன் எடுத்து வரிசையில் காத்திருப்பதைத் தவிர்க்கும் பிரத்யேக வசதி.',
      descEn: 'Generate your walk-in token online before reaching the counter to avoid waiting in physical queues.',
      link: '/token-generator'
    }
  ];

  const faqs = [
    {
      qTa: 'பழனியில் AK E-SEVAI நேரடி மையம் எங்குள்ளது?',
      qEn: 'Where is the AK E-SEVAI walk-in service centre located in Palani?',
      aTa: 'எங்கள் மையம் பழனி மத்திய பேருந்து நிலையம் எதிரில், மில் ரோடு, சண்முகபுரம், அண்ணா நகர், பழனி - 624601 முகவரியில் அமைந்துள்ளது. கூகுள் மேப் அல்லது +91 93423 18844 மூலம் எங்களை எளிதில் தொடர்பு கொள்ளலாம்.',
      aEn: 'Our physical centre is on Mill Road, Sanmugapuram, Anna Nagar, Palani (624601), directly opposite the Palani Bus Stand. Phone: +91 93423 18844.'
    },
    {
      qTa: 'பழனி மையத்தின் வேலை நேரம் என்ன?',
      qEn: 'What are the business hours of the Palani centre?',
      aTa: 'திங்கள் முதல் சனிக்கிழமை வரை காலை 10:00 மணி முதல் இரவு 08:00 மணி வரை செயல்படுகிறது. ஞாயிற்றுக்கிழமை விடுமுறை.',
      aEn: 'We operate Monday through Saturday from 10:00 AM to 8:00 PM. Sunday is our weekly holiday.'
    },
    {
      qTa: 'வாட்ஸ்அப் மூலம் ஆவணங்களை அனுப்பி பழனியில் பிரிண்ட் எடுக்க முடியுமா?',
      qEn: 'Can I send documents via WhatsApp and collect printouts in Palani?',
      aTa: 'ஆம்! உங்கள் ஆவணங்களை +91 93423 18844 என்ற எண்ணிற்கு வாட்ஸ்அப்பில் அனுப்பி, மையத்திற்கு வந்தவுடன் வரிசையின்றி உடனே பிரிண்ட் அவுட் பெற்றுக்கொள்ளலாம்.',
      aEn: 'Yes! Send your documents to +91 93423 18844 on WhatsApp, and collect your prints upon arrival without waiting.'
    },
    {
      qTa: 'AK E-SEVAI அரசுக்கு சொந்தமான அலுவலகமா?',
      qEn: 'Is AK E-SEVAI an official government office?',
      aTa: 'இல்லை. AK E-SEVAI என்பது தனியார் டிஜிட்டல் சேவை & ஆவண உதவி மையம். அனைத்து அரசு சான்றிதழ்களும் தமிழ்நாடு அரசின் அதிகாரப்பூர்வ துறைகளால் மட்டுமே ஆய்வு செய்யப்பட்டு வழங்கப்படும்.',
      aEn: 'No. AK E-SEVAI is an independent private digital service assistance centre. Official government certificates are approved and issued solely by the competent authorities.'
    }
  ];

  return (
    <div className="inner-page-shell" style={{ maxWidth: '1180px', margin: '0 auto', padding: '24px 16px 64px' }}>
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" style={{ display: 'flex', gap: '8px', fontSize: '13px', color: '#64748b', marginBottom: '20px', flexWrap: 'wrap', alignItems: 'center' }}>
        <SpaLink to="/" navigate={navigate} scrollToTop style={{ color: '#0052cc', textDecoration: 'none', fontWeight: 700 }}>
          {isTa ? 'முகப்பு' : 'Home'}
        </SpaLink>
        <span>/</span>
        <SpaLink to="/esevai-services" navigate={navigate} scrollToTop style={{ color: '#0052cc', textDecoration: 'none', fontWeight: 700 }}>
          {isTa ? 'இ-சேவை சேவைகள்' : 'e-Sevai Services'}
        </SpaLink>
        <span>/</span>
        <span style={{ color: '#0f172a', fontWeight: 600 }}>
          {isTa ? 'பழனி இ-சேவை மையம்' : 'Palani e-Sevai Services'}
        </span>
      </nav>

      {/* Header Banner */}
      <header
        style={{
          background: 'linear-gradient(135deg, #022c7a 0%, #0052cc 60%, #1e40af 100%)',
          borderRadius: '24px',
          padding: '38px 28px',
          color: 'white',
          marginBottom: '28px',
          boxShadow: '0 16px 36px rgba(2,44,122,0.18)'
        }}
      >
        <span
          style={{
            background: '#22c55e',
            color: '#064e3b',
            fontSize: '11.5px',
            fontWeight: 900,
            padding: '6px 14px',
            borderRadius: '20px',
            textTransform: 'uppercase',
            display: 'inline-block',
            marginBottom: '12px'
          }}
        >
          📍 {isTa ? 'பழனி நேரடி சேவை மையம்' : 'Palani Walk-In Service HQ'}
        </span>
        <h1 style={{ fontSize: '30px', fontWeight: 900, margin: '0 0 14px', lineHeight: 1.3 }}>
          {isTa
            ? 'பழனி இ-சேவை மையம் & நேரடி டிஜிட்டல் சேவைகள் (Mill Road, Palani 624601)'
            : 'Palani e-Sevai Centre & Walk-In Digital Services (Mill Road, 624601)'}
        </h1>
        <p style={{ fontSize: '15.5px', opacity: 0.96, margin: '0 0 24px', maxWidth: '860px', lineHeight: 1.65 }}>
          {isTa
            ? 'பழனி மத்திய பேருந்து நிலையம் எதிரில் அமைந்துள்ள AK E-SEVAI டிஜிட்டல் மையத்தில் ஜெராக்ஸ், கலர் பிரிண்டிங், தமிழ் தட்டச்சு, ஸ்பைரல் பைண்டிங், லேமினேஷன், பான் கார்டு மற்றும் ஆன்லைன் விண்ணப்ப வழிகாட்டல் உடனே கிடைக்கும்.'
            : 'Serving Palani residents, temple pilgrims, students, and businesses with walk-in Xerox, laser printing, typing, binding, lamination, PAN assistance, and live token management on Mill Road.'}
        </p>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <SpaLink
            to="/token-generator"
            navigate={navigate}
            scrollToTop
            style={{
              background: '#fef08a',
              color: '#854d0e',
              padding: '12px 22px',
              borderRadius: '10px',
              fontWeight: 800,
              fontSize: '14px',
              textDecoration: 'none'
            }}
          >
            🎟️ {isTa ? 'நேரடி டோக்கன் எடுங்கள்' : 'Get Walk-In Token'}
          </SpaLink>
          <a
            href="tel:+919342318844"
            style={{
              background: 'white',
              color: '#022c7a',
              padding: '12px 20px',
              borderRadius: '10px',
              fontWeight: 800,
              fontSize: '14px',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Phone size={16} /> +91 93423 18844
          </a>
          <a
            href="https://wa.me/919342318844?text=Hello%20AK%20E-SEVAI%20Palani%2C%20I%20need%20assistance."
            target="_blank"
            rel="noopener noreferrer"
            style={{
              background: 'rgba(255,255,255,0.18)',
              color: 'white',
              border: '1px solid rgba(255,255,255,0.4)',
              padding: '12px 20px',
              borderRadius: '10px',
              fontWeight: 700,
              fontSize: '14px',
              textDecoration: 'none'
            }}
          >
            💬 WhatsApp Chat
          </a>
        </div>
      </header>

      {/* Centre Address & Hours Card */}
      <div
        style={{
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
          borderRadius: '16px',
          padding: '20px 24px',
          marginBottom: '32px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '20px',
          alignItems: 'center'
        }}
      >
        <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
          <MapPin size={22} color="#0052cc" style={{ flexShrink: 0, marginTop: '3px' }} />
          <div>
            <strong style={{ display: 'block', fontSize: '14px', color: '#0f172a', marginBottom: '4px' }}>
              {isTa ? 'நேரடி மைய முகவரி' : 'Physical Centre Address'}
            </strong>
            <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              AK E-SEVAI Digital Service Centre,<br />
              Mill Road, Sanmugapuram, Anna Nagar,<br />
              Palani, Tamil Nadu 624601
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
          <Clock size={22} color="#0052cc" style={{ flexShrink: 0, marginTop: '3px' }} />
          <div>
            <strong style={{ display: 'block', fontSize: '14px', color: '#0f172a', marginBottom: '4px' }}>
              {isTa ? 'செயல்படும் நேரம்' : 'Working Hours'}
            </strong>
            <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              {isTa ? 'திங்கள் – சனி: காலை 10:00 – இரவு 08:00' : 'Monday – Saturday: 10:00 AM – 8:00 PM'}<br />
              {isTa ? 'ஞாயிறு: விடுமுறை' : 'Sunday: Closed'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
          <ShieldCheck size={22} color="#16a34a" style={{ flexShrink: 0, marginTop: '3px' }} />
          <div>
            <strong style={{ display: 'block', fontSize: '14px', color: '#0f172a', marginBottom: '4px' }}>
              {isTa ? 'வெளிப்படையான தனியார் உதவி மையம்' : 'Transparent Private Desk'}
            </strong>
            <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              {isTa ? 'வெளிப்படையான ஆவண உதவி & டிஜிட்டல் சேவைகள்' : 'Document prep, Xerox & typing support without false promises.'}
            </p>
          </div>
        </div>
      </div>

      {/* Services Grid */}
      <section style={{ marginBottom: '44px' }}>
        <h2 style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginBottom: '20px' }}>
          {isTa ? 'பழனி மையத்தில் கிடைக்கும் முக்கிய நேரடிச் சேவைகள்' : 'Walk-In Services Available at Palani Centre'}
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '20px' }}>
          {services.map((svc, idx) => {
            const Icon = svc.icon;
            return (
              <div
                key={idx}
                style={{
                  background: 'white',
                  border: '1px solid #e2e8f0',
                  borderRadius: '16px',
                  padding: '22px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.03)'
                }}
              >
                <div>
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      background: '#eff6ff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#0052cc',
                      marginBottom: '14px'
                    }}
                  >
                    <Icon size={22} />
                  </div>
                  <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: '0 0 8px' }}>
                    {isTa ? svc.titleTa : svc.titleEn}
                  </h3>
                  <p style={{ fontSize: '13.5px', color: '#475569', lineHeight: 1.6, margin: '0 0 16px' }}>
                    {isTa ? svc.descTa : svc.descEn}
                  </p>
                </div>
                <SpaLink
                  to={svc.link}
                  navigate={navigate}
                  scrollToTop
                  style={{
                    color: '#0052cc',
                    fontWeight: 700,
                    fontSize: '13px',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  {isTa ? 'மேலும் விபரம்' : 'Learn More'} <ArrowRight size={14} />
                </SpaLink>
              </div>
            );
          })}
        </div>
      </section>

      {/* Map Embed Section */}
      <section style={{ marginBottom: '44px' }}>
        <h2 style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a', marginBottom: '16px' }}>
          {isTa ? 'பழனி மையத்தை அடைவதற்கான வரைபடம் (Google Maps)' : 'Locate Palani Centre on Google Maps'}
        </h2>
        <div style={{ borderRadius: '16px', overflow: 'hidden', border: '1px solid #cbd5e1' }}>
          <GoogleMapEmbed />
        </div>
      </section>

      {/* FAQs Section */}
      <section style={{ marginBottom: '32px' }}>
        <h2 style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a', marginBottom: '18px' }}>
          {isTa ? 'அடிக்கடி கேட்கப்படும் கேள்விகள் (FAQs)' : 'Frequently Asked Questions — Palani Centre'}
        </h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {faqs.map((faq, i) => (
            <div
              key={i}
              style={{
                background: 'white',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                overflow: 'hidden'
              }}
            >
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  padding: '16px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: '14.5px',
                  color: '#0f172a'
                }}
              >
                <span>{isTa ? faq.qTa : faq.qEn}</span>
                {openFaq === i ? <ChevronUp size={18} color="#64748b" /> : <ChevronDown size={18} color="#64748b" />}
              </button>
              {openFaq === i && (
                <div style={{ padding: '0 20px 18px', fontSize: '13.5px', color: '#475569', lineHeight: 1.6 }}>
                  {isTa ? faq.aTa : faq.aEn}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
