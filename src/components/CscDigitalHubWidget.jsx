import React, { useState, useEffect } from 'react';
import { Landmark, Users, Clock, QrCode, Smartphone, Sparkles, CheckCircle2, ShieldCheck, ArrowRight, Zap, Building2, Eye, X, Copy, Check } from 'lucide-react';
import { subscribeLiveQueue } from '../utils/dataService';
import { getOperationalStatus } from '../config/businessHours';
import {
  STAGING_PAYMENT_WARNING_EN,
  STAGING_PAYMENT_WARNING_TA,
  STAGING_PAYMENT_SUBTEXT_TA,
  PAYMENT_DISABLED_NOTICE_TA,
  PAYMENT_DISABLED_NOTICE_EN,
  resolvePaymentEnvironmentState
} from '../utils/paymentSafety';

export default function CscDigitalHubWidget({ navigate }) {
  const [queueStatus, setQueueStatus] = useState(() => {
    const op = getOperationalStatus('ta');
    return {
      queueCount: '0 நபர்கள் (In Queue)',
      waitTime: '~ 0 நிமிடங்கள்',
      statusText: op.statusText
    };
  });

  useEffect(() => {
    const unsubscribe = subscribeLiveQueue((cloudStatus) => {
      if (cloudStatus && Object.keys(cloudStatus).length > 0) {
        setQueueStatus(prev => ({ ...prev, ...cloudStatus }));
      }
    });
    return () => unsubscribe();
  }, []);

  const paymentEnv = resolvePaymentEnvironmentState({ liveQueueSettings: queueStatus });

  return (
    <div className="csc-hub-card-container">
      {/* HEADER SECTION */}
      <div className="csc-hub-header">
        <div className="csc-badge-pill">
          <Building2 size={15} /> DIGITAL INDIA • CSC & TNeGA DIGITAL HUB
        </div>
        <h3 className="csc-hub-title">
          டிஜிட்டல் இ-சேவை <span>மற்றும் CSC ஸ்மார்ட் மையம்</span>
        </h3>
        <p className="csc-hub-sub">
          நவீனத் தொழில்நுட்பத்துடன் இயங்கும் AkEsevai டிஜிட்டல் மையத்தின் நேரலை வசதிகள் மற்றும் பொதுமக்கள் சேவைகள்.
        </p>
      </div>

      {/* 3 HIGH-TECH CSC METRIC CARDS */}
      <div className="csc-metrics-grid">
        {/* CARD 1: LIVE QUEUE & TIME CLOCK (ADMIN CONTROLLABLE) */}
        <div className="csc-metric-card glow-border-blue">
          <div className="metric-header-row">
            <span className="live-status-dot" />
            <small>நேரலை மையம் கண்காணிப்பு / LIVE COUNTER</small>
          </div>
          <h4 className="metric-main-title">{queueStatus.statusText}</h4>
          <div className="live-clock-box">
            <div>
              <small>வரிசையில் உள்ளவர்கள்:</small>
              <strong>{queueStatus.queueCount}</strong>
            </div>
            <div>
              <small>காத்திருக்கும் நேரம்:</small>
              <strong style={{ color: '#16a34a' }}>{queueStatus.waitTime}</strong>
            </div>
          </div>
          <p className="metric-note">நேரில் வந்து காத்திருப்பதைத் தவிர்க்க இப்போதே டோக்கன் பதிவு செய்யுங்கள்.</p>
        </div>

        {/* CARD 2: WHATSAPP SELF-SERVICE */}
        <div className="csc-metric-card glow-border-green">
          <div className="metric-header-row">
            <Smartphone size={16} color="#25D366" />
            <small>வாட்ஸ்அப் சுய-சேவை / WHATSAPP BOT</small>
          </div>
          <h4 className="metric-main-title">WhatsApp 24x7 இ-சேவை</h4>
          <div className="whatsapp-cmd-list">
            <span className="cmd-chip">📲 <strong>"DOCS"</strong> -&gt; ஆவணம் அனுப்ப</span>
            <span className="cmd-chip">🎫 <strong>"TOKEN"</strong> -&gt; டோக்கன் பெற</span>
            <span className="cmd-chip">🔍 <strong>"STATUS"</strong> -&gt; சான்றிதழ் நிலை</span>
          </div>
          <a
            href="https://wa.me/919342318844?text=TOKEN"
            target="_blank"
            rel="noopener noreferrer"
            className="csc-wa-link-btn"
          >
            WhatsApp-ல் மெசேஜ் அனுப்ப (9342318844) <ArrowRight size={14} />
          </a>
        </div>

        {/* CARD 3: ONLINE PAYMENT UNAVAILABLE / STAGING ISOLATION CARD (OPTION A) */}
        <div className="csc-metric-card glow-border-gold">
          <div className="metric-header-row">
            <QrCode size={16} color={paymentEnv.isStaging ? '#dc2626' : '#d97706'} />
            <small>{paymentEnv.isStaging ? 'STAGING / TEST MODE' : 'ஆன்லைன் கட்டணம் / ONLINE PAYMENT'}</small>
          </div>
          <h4 className="metric-main-title">
            {paymentEnv.isStaging ? 'Payments Disabled (Staging)' : 'Online Payment Unavailable'}
          </h4>

          {paymentEnv.isStaging ? (
            <div
              id="csc-staging-payment-warning"
              role="alert"
              style={{
                background: '#fef2f2',
                border: '1.5px solid #dc2626',
                borderRadius: '10px',
                padding: '10px',
                margin: '6px 0 8px',
                color: '#991b1b',
                fontSize: '11px',
                lineHeight: 1.45
              }}
            >
              <strong style={{ display: 'block', marginBottom: '4px' }}>⚠️ {STAGING_PAYMENT_WARNING_EN}</strong>
              <strong style={{ display: 'block', marginBottom: '4px' }}>{STAGING_PAYMENT_WARNING_TA}</strong>
              <span>{STAGING_PAYMENT_SUBTEXT_TA}</span>
            </div>
          ) : (
            <div
              id="csc-payment-disabled-notice"
              role="status"
              style={{
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '10px',
                padding: '10px',
                margin: '6px 0 8px',
                color: '#92400e',
                fontSize: '11.5px',
                lineHeight: 1.45,
                fontWeight: 600
              }}
            >
              <strong style={{ display: 'block', marginBottom: '4px' }}>🔒 Online Payment Currently Unavailable</strong>
              <span>{PAYMENT_DISABLED_NOTICE_TA} ({PAYMENT_DISABLED_NOTICE_EN})</span>
            </div>
          )}
        </div>
      </div>

      {/* CSC KEY SERVICES MATRIX */}
      <div className="csc-services-matrix">
        <h4 className="matrix-title">🌐 மையத்தில் கிடைக்கும் முதன்மை டிஜிட்டல் சேவைகள்:</h4>
        <div className="matrix-grid">
          <div className="matrix-item">
            <CheckCircle2 size={16} color="#16a34a" />
            <span>TNeGA அரசு சான்றிதழ்கள் ( வருமானம், சாதி, இருப்பிடம்)</span>
          </div>
          <div className="matrix-item">
            <CheckCircle2 size={16} color="#16a34a" />
            <span>ஆதார் முகவரி & பயோமெட்ரிக் புதுப்பித்தல்</span>
          </div>
          <div className="matrix-item">
            <CheckCircle2 size={16} color="#16a34a" />
            <span>ஸ்மார்ட் ரேஷன் கார்டு அச்சிடுதல் & பெயர் திருத்தம்</span>
          </div>
          <div className="matrix-item">
            <CheckCircle2 size={16} color="#16a34a" />
            <span>PM-Kisan & ஆயுஷ்மான் பாரத் மருத்துவ அட்டை</span>
          </div>
          <div className="matrix-item">
            <CheckCircle2 size={16} color="#16a34a" />
            <span>பாஸ்போர்ட் அப்பாயிண்ட்மெண்ட் & உடனடி e-PAN</span>
          </div>
          <div className="matrix-item">
            <CheckCircle2 size={16} color="#16a34a" />
            <span>TNPSC, காவலர் & போட்டித் தேர்வு விண்ணப்பங்கள்</span>
          </div>
        </div>
      </div>

    </div>
  );
}
