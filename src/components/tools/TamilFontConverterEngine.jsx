import React, { useState, useEffect } from 'react';
import {
  Copy,
  Check,
  Download,
  ArrowRightLeft,
  Info,
  AlertTriangle
} from 'lucide-react';
import {
  convertTamilText,
  isConversionModeSupported,
  VANAVIL_CONVERSION_SUPPORTED
} from '../../utils/tamilFontConverterHelper';

async function copyTextWithFallback(text) {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea selection copy
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    document.body.removeChild(textarea);
    return Boolean(ok);
  } catch {
    return false;
  }
}

export default function TamilFontConverterEngine({ lang = 'ta', notify }) {
  const isTa = lang === 'ta';

  const [mode, setMode] = useState('unicode-to-bamini');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [copied, setCopied] = useState(false);

  // Auto-convert on input or mode change
  useEffect(() => {
    if (!inputText.trim() || !isConversionModeSupported(mode)) {
      setOutputText('');
      return;
    }
    try {
      const result = convertTamilText(inputText, mode);
      setOutputText(result);
    } catch {
      setOutputText('');
    }
  }, [inputText, mode]);

  const handleCopy = async () => {
    if (!outputText) return;
    const ok = await copyTextWithFallback(outputText);
    if (ok) {
      setCopied(true);
      if (notify) {
        notify(isTa ? 'உரை நகலெடுக்கப்பட்டது!' : 'Converted text copied!', 'success');
      }
      setTimeout(() => setCopied(false), 2000);
    } else if (notify) {
      notify(
        isTa
          ? 'தானாக நகலெடுக்க முடியவில்லை. வெளியீட்டுப் பெட்டியிலிருந்து கைமுறையாக நகலெடுக்கவும்.'
          : 'Automatic copy was blocked by the browser. Please copy manually from the output box.',
        'error'
      );
    }
  };

  const handleClear = () => {
    setInputText('');
    setOutputText('');
  };

  const handleSwap = () => {
    if (mode === 'unicode-to-bamini') {
      setMode('bamini-to-unicode');
    } else {
      setMode('unicode-to-bamini');
    }
    setInputText(outputText);
  };

  // Sample strings avoid raw ASCII ',' because ',' maps to Tamil vowel 'இ' in Bamini TTF
  const handleLoadSample = () => {
    if (mode === 'unicode-to-bamini') {
      setInputText('தமிழ்நாடு அரசு இ-சேவை மையம் - பழனி. அனைவருக்கும் வணக்கம்!');
    } else {
      setInputText('jkpo;ehL muR ,-Brit ikak; - godp. midtUf;Fk; tzf;fk;!');
    }
  };

  const handleDownload = () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `converted_${mode}_${Date.now()}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '16px' }}>
      {/* Tool Header */}
      <div style={{ marginBottom: '24px', textAlign: 'center' }}>
        <h1 style={{ fontSize: '28px', fontWeight: 900, color: '#0f172a', marginBottom: '8px' }}>
          {isTa ? 'தமிழ் யூனிகோட் ↔ பாமினி எழுத்துரு மாற்றி' : 'Tamil Unicode ↔ Bamini Font Converter'}
        </h1>
        <p style={{ fontSize: '15px', color: '#475569', maxWidth: '750px', margin: '0 auto' }}>
          {isTa
            ? 'போட்டோஷாப், பேஜ்மேக்கர் மற்றும் டிடிபி (DTP) தட்டச்சுக்காக தமிழ் யூனிகோட் உரையை பாமினி எழுத்துருவாகவும், பாமினியை யூனிகோடாகவும் 100% இலவசமாக உங்கள் பிரவுசரிலேயே மாற்றுங்கள்.'
            : 'Convert Tamil Unicode text to legacy Bamini font layout and back for PageMaker, Photoshop, and printing presses. 100% browser-based with zero upload.'}
        </p>
      </div>

      {/* Mode Selector Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          marginBottom: '16px',
          flexWrap: 'wrap',
          justifyContent: 'center'
        }}
      >
        {[
          { id: 'unicode-to-bamini', labelTa: 'யூனிகோட் ➔ பாமினி (Bamini)', labelEn: 'Unicode ➔ Bamini', supported: true },
          { id: 'bamini-to-unicode', labelTa: 'பாமினி ➔ யூனிகோட் (Unicode)', labelEn: 'Bamini ➔ Unicode', supported: true },
          {
            id: 'unicode-to-vanavil',
            labelTa: 'வானவில் (விரைவில் / முடக்கப்பட்டுள்ளது)',
            labelEn: 'Vanavil-Avvaiyar (Disabled — Pending Verification)',
            supported: VANAVIL_CONVERSION_SUPPORTED
          }
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            disabled={!tab.supported}
            onClick={() => tab.supported && setMode(tab.id)}
            title={
              tab.supported
                ? undefined
                : isTa
                  ? 'வானவில்-அவ்வையார் எழுத்துரு அட்டவணை சரிபார்ப்பு நிறைவடையும் வரை தற்காலிகமாக முடக்கப்பட்டுள்ளது.'
                  : 'Vanavil-Avvaiyar conversion is disabled until its glyph table is independently verified.'
            }
            style={{
              padding: '10px 18px',
              borderRadius: '10px',
              fontSize: '13.5px',
              fontWeight: 700,
              cursor: tab.supported ? 'pointer' : 'not-allowed',
              border: mode === tab.id ? '2px solid #0052cc' : '1px solid #cbd5e1',
              background: !tab.supported ? '#f1f5f9' : mode === tab.id ? '#eff6ff' : 'white',
              color: !tab.supported ? '#94a3b8' : mode === tab.id ? '#0052cc' : '#334155',
              opacity: tab.supported ? 1 : 0.75,
              transition: 'all 0.15s ease'
            }}
          >
            {isTa ? tab.labelTa : tab.labelEn}
          </button>
        ))}
      </div>

      {/* Bamini Encoding Note */}
      <div
        style={{
          background: '#fffbeb',
          border: '1px solid #fde68a',
          borderRadius: '12px',
          padding: '10px 16px',
          marginBottom: '20px',
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          fontSize: '12.5px',
          color: '#78350f'
        }}
      >
        <AlertTriangle size={16} color="#d97706" style={{ flexShrink: 0 }} />
        <span>
          {isTa
            ? 'குறிப்பு: பாமினி எழுத்துருவில் காற்புள்ளி (,) என்பது "இ" எழுத்தையும், சாய்வுக்கோடு (/) என்பது "ஃ" எழுத்தையும் குறிக்கும். வானவில்-அவ்வையார் மாற்றம் தனி எழுத்துரு அட்டவணை சரிபார்ப்பிற்காக தற்காலிகமாக முடக்கப்பட்டுள்ளது.'
            : 'Note: In standard Bamini TTF encoding, ASCII comma (,) represents Tamil vowel "இ", slash (/) represents "ஃ", and equals (=) represents "ஸ்ரீ". Vanavil-Avvaiyar mode is disabled until its distinct glyph table is verified.'}
        </span>
      </div>

      {/* Main Dual Box Container */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '20px',
          marginBottom: '24px'
        }}
      >
        {/* Input Box */}
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '16px',
            padding: '18px',
            boxShadow: '0 4px 14px rgba(0,0,0,0.03)',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px'
            }}
          >
            <span style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
              {mode === 'unicode-to-bamini'
                ? (isTa ? 'உள்ளீட்டு உரை (தமிழ் யூனிகோட்):' : 'Input (Tamil Unicode):')
                : (isTa ? 'உள்ளீட்டு உரை (பாமினி):' : 'Input (Bamini):')}
            </span>
            <button
              type="button"
              onClick={handleLoadSample}
              style={{
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 700,
                color: '#0052cc',
                cursor: 'pointer'
              }}
            >
              ✨ {isTa ? 'மாதிரி உரை' : 'Load Sample'}
            </button>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              mode === 'unicode-to-bamini'
                ? (isTa ? 'இங்கே தமிழ் யூனிகோட் உரையைத் தட்டச்சு செய்யவும் அல்லது ஒட்டவும்...' : 'Type or paste Tamil Unicode text here...')
                : (isTa ? 'இங்கே பாமினி எழுத்துரு உரையை ஒட்டவும்...' : 'Paste Bamini text here...')
            }
            rows={10}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              fontSize: '15px',
              fontFamily: 'inherit',
              lineHeight: 1.6,
              resize: 'vertical',
              outline: 'none'
            }}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: '10px',
              fontSize: '12px',
              color: '#64748b'
            }}
          >
            <span>{isTa ? `எழுத்துக்கள்: ${inputText.length}` : `Characters: ${inputText.length}`}</span>
            {inputText && (
              <button
                type="button"
                onClick={handleClear}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#ef4444',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: '12px'
                }}
              >
                {isTa ? 'அழி (Clear)' : 'Clear'}
              </button>
            )}
          </div>
        </div>

        {/* Output Box */}
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '16px',
            padding: '18px',
            boxShadow: '0 4px 14px rgba(0,0,0,0.03)',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px'
            }}
          >
            <span style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
              {mode === 'bamini-to-unicode'
                ? (isTa ? 'மாற்றப்பட்ட உரை (தமிழ் யூனிகோட்):' : 'Converted Output (Unicode):')
                : (isTa ? 'மாற்றப்பட்ட உரை (பாமினி):' : 'Converted Output (Bamini):')}
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={handleSwap}
                title={isTa ? 'திசையை மாற்று' : 'Swap Direction'}
                style={{
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#475569',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <ArrowRightLeft size={13} /> {isTa ? 'மாற்று' : 'Swap'}
              </button>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!outputText}
                style={{
                  background: copied ? '#16a34a' : '#0052cc',
                  color: 'white',
                  border: 'none',
                  padding: '5px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: outputText ? 'pointer' : 'not-allowed',
                  opacity: outputText ? 1 : 0.6,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? (isTa ? 'நகலெடுக்கப்பட்டது!' : 'Copied!') : (isTa ? 'நகலெடு (Copy)' : 'Copy')}
              </button>
            </div>
          </div>

          <textarea
            readOnly
            value={outputText}
            placeholder={isTa ? 'மாற்றப்பட்ட உரை இங்கே தோன்றும்...' : 'Converted output will appear here...'}
            rows={10}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              fontSize: '15px',
              fontFamily: 'inherit',
              lineHeight: 1.6,
              background: '#f8fafc',
              resize: 'vertical',
              outline: 'none'
            }}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: '10px'
            }}
          >
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              {isTa ? `வெளியீட்டு எழுத்துக்கள்: ${outputText.length}` : `Output Characters: ${outputText.length}`}
            </span>
            {outputText && (
              <button
                type="button"
                onClick={handleDownload}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  color: '#0f172a',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Download size={12} /> {isTa ? 'பதிவிறக்கு (.txt)' : 'Download .txt'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* DTP & Software Usage Guide */}
      <section
        style={{
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
          borderRadius: '16px',
          padding: '24px',
          marginBottom: '32px'
        }}
      >
        <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: '14px' }}>
          <Info size={22} color="#0052cc" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: '0 0 6px' }}>
              {isTa ? 'போட்டோஷாப், பேஜ்மேக்கர் & எம்.எஸ் வேர்டில் பயன்படுத்துவது எப்படி?' : 'How to Use Converted Text in Photoshop, PageMaker & Word'}
            </h2>
            <p style={{ fontSize: '14px', color: '#475569', margin: 0, lineHeight: 1.6 }}>
              {isTa
                ? 'பாமினி வடிவில் மாற்றப்பட்ட உரையை நகலெடுத்து (Copy), உங்கள் மென்பொருளில் ஒட்டவும் (Paste). பிறகு அந்த உரைக்கு "Bamini" எழுத்துருவைத் (Font) தேர்ந்தெடுத்தால் சரியான தமிழ் வடிவம் அழகாகத் தோன்றும்.'
                : 'Copy the converted Bamini text, paste it into Photoshop, PageMaker, or MS Word, and set the text font to "Bamini". The ASCII characters will immediately render as standard Tamil glyphs.'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
