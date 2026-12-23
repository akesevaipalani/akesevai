import React, { useState, useEffect } from 'react';
import { Calendar, Clock, CheckCircle, AlertCircle, ChevronRight, Printer } from 'lucide-react';
import { saveApplicationRecord } from '../utils/statusStore';
import { subscribeTokens, saveTokenBookingCloud } from '../utils/dataService';
import { APPOINTMENT_TIME_SLOTS } from '../config/businessHours';
import { printElement } from '../utils/printHelper';

const TIME_SLOTS = APPOINTMENT_TIME_SLOTS;

const SERVICES_LIST = [
  'வருமானச் சான்றிதழ் (Income Certificate)',
  'சாதிச் சான்றிதழ் (Community Certificate)',
  'இருப்பிடச் சான்றிதழ் (Nativity Certificate)',
  'ஆதார் மொபைல் / முகவரி மாற்றம்',
  'புதிய ரேஷன் கார்டு / திருத்தம்',
  'பாஸ்போர்ட் அப்பாயிண்ட்மெண்ட்',
  'TNPSC / போட்டித்தேர்வு விண்ணப்பம்'
];

export default function AppointmentSlotBooking({ notify, onBooked }) {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [selectedService, setSelectedService] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [bookedSlots, setBookedSlots] = useState([]);
  const [bookedSuccess, setBookedSuccess] = useState(null);

  // Load booked slots for selected date from Firebase Cloud
  useEffect(() => {
    const unsubscribe = subscribeTokens((allBookings) => {
      if (Array.isArray(allBookings)) {
        const dateBookings = allBookings
          .filter(b => b.date === selectedDate)
          .map(b => b.slot);
        setBookedSlots(dateBookings);
      }
    });
    return () => unsubscribe();
  }, [selectedDate]);

  const handleBooking = (e) => {
    e.preventDefault();
    if (!name.trim() || phone.replace(/\D/g, '').length !== 10 || !selectedSlot || !selectedService) {
      if (typeof notify === 'function') notify('⚠️ தயவுசெய்து அனைத்து விவரங்களையும் சரியாக உள்ளிடவும்.');
      return;
    }

    const tokenNo = `SLOT-${Math.floor(100 + Math.random() * 900)}`;
    const newBooking = {
      tokenNo,
      customerName: name,
      phone,
      service: selectedService,
      date: selectedDate,
      slot: selectedSlot,
      createdAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      status: 'Confirmed'
    };

    saveTokenBookingCloud(newBooking);

    // Save record to central store as well
    saveApplicationRecord({
      id: tokenNo,
      applicantName: name,
      phone,
      service: selectedService,
      statusLabel: `அப்பாயிண்ட்மெண்ட் முன்பதிவு (${selectedSlot})`,
      currentStage: 1,
      remarks: `${selectedDate} அன்று ${selectedSlot} நேரத்தில் முன்பதிவு செய்யப்பட்டது.`
    });

    setBookedSuccess(newBooking);
    if (typeof notify === 'function') notify('🎉 அப்பாயிண்ட்மெண்ட் வெற்றி பெற முன்பதிவு செய்யப்பட்டது!');
    if (typeof onBooked === 'function') onBooked(newBooking);
  };

  return (
    <div style={{
      background: 'white',
      border: '1.5px solid #e2e8f0',
      borderRadius: '18px',
      overflow: 'hidden',
      marginTop: '28px',
      boxShadow: '0 8px 32px rgba(0,0,0,0.06)'
    }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', padding: '20px 28px', display: 'flex', alignItems: 'center', gap: '14px' }}>
        <div style={{ fontSize: '28px' }}>📅</div>
        <div>
          <div style={{ color: '#38bdf8', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em' }}>WALK-IN SLOT BOOKING</div>
          <div style={{ color: 'white', fontSize: '20px', fontWeight: 800, fontFamily: 'Manrope, sans-serif' }}>நேரடி அப்பாயிண்ட்மெண்ட் முன்பதிவு</div>
          <div style={{ color: '#94a3b8', fontSize: '12px', marginTop: '2px' }}>மையத்தில் வரிசையில் நிற்பதைத் தவிர்க்க உங்கள் நேரத்தைத் தேர்ந்தெடுக்கவும்.</div>
        </div>
      </div>

      <div style={{ padding: '24px 28px' }}>
        {bookedSuccess ? (
          <div id="appointment-booking-confirmation-card" data-print-id="appointment-booking-confirmation-card" className="official-pass-card printable-card" style={{ background: '#ffffff', border: '2px solid #16a34a', borderRadius: '16px', padding: '24px', textAlign: 'center', boxShadow: '0 8px 24px rgba(22,163,74,0.12)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1.5px solid #16a34a', paddingBottom: '12px', marginBottom: '16px', textAlign: 'left' }}>
              <div>
                <strong style={{ fontSize: '16px', color: '#022c7a', display: 'block' }}>AkEsevai Digital Service Centre</strong>
                <small style={{ fontSize: '10px', color: '#16a34a', fontWeight: 900 }}>PRIVATE SERVICE CENTRE • WALK-IN APPOINTMENT PASS</small>
                <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>Mill Road, Sanmugapuram, Palani - 624601 • 📞 93423 18844</div>
              </div>
              <div style={{ background: '#16a34a', color: 'white', padding: '6px 14px', borderRadius: '12px', fontSize: '15px', fontWeight: 900, textAlign: 'center' }}>
                <small style={{ display: 'block', fontSize: '8px', letterSpacing: '0.5px' }}>SLOT PASS</small>
                {bookedSuccess.tokenNo}
              </div>
            </div>

            <CheckCircle size={40} color="#16a34a" style={{ margin: '0 auto 8px' }} />
            <h3 style={{ font: '800 20px Manrope', color: '#15803d', margin: '0 0 4px' }}>முன்பதிவு உறுதி செய்யப்பட்டது!</h3>
            <p style={{ fontSize: '12.5px', color: '#475569', margin: '0 0 16px' }}>
              உங்கள் நேரடி மைய வருகைக்கான நேரம் வெற்றிகரமாக பதிவு செய்யப்பட்டுள்ளது.
            </p>

            <div style={{ background: '#f8fafc', borderRadius: '12px', border: '1px solid #cbd5e1', padding: '14px', textAlign: 'left', marginBottom: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '12.5px' }}>
                <div><small style={{ color: '#64748b' }}>விண்ணப்பதாரர் பெயர்:</small><br /><strong>{bookedSuccess.name || name}</strong></div>
                <div><small style={{ color: '#64748b' }}>மொபைல் எண்:</small><br /><strong>+91 {bookedSuccess.phone || phone}</strong></div>
                <div style={{ gridColumn: '1 / -1' }}><small style={{ color: '#64748b' }}>தேர்ந்தெடுக்கப்பட்ட சேவை:</small><br /><strong style={{ color: '#022c7a' }}>{bookedSuccess.service}</strong></div>
                <div><small style={{ color: '#64748b' }}>வருகை நாள்:</small><br /><strong>{bookedSuccess.date}</strong></div>
                <div><small style={{ color: '#64748b' }}>முன்பதிவு நேரம்:</small><br /><strong style={{ color: '#d97706' }}>{bookedSuccess.slot}</strong></div>
              </div>
            </div>

            <div style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '10px', marginBottom: '16px', fontSize: '11px', color: '#64748b', textAlign: 'left', lineHeight: 1.5 }}>
              📌 <strong>குறிப்பு:</strong> குறிப்பிட்ட நேரத்திற்கு 10 நிமிடங்களுக்கு முன்னதாக அசல் ஆவணங்களுடன் வரவும். இந்த அப்பாயிண்ட்மெண்ட் சீட்டை கவுண்டரில் காண்பிக்கவும்.
            </div>

            <div data-no-print="true" className="no-print print-hide" style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => printElement('appointment-booking-confirmation-card', { title: `AkEsevai_Appointment_${bookedSuccess.tokenNo}`, pageSize: 'a4' })}
                style={{ background: '#022c7a', color: 'white', border: 'none', padding: '10px 18px', borderRadius: '10px', fontWeight: 800, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Printer size={16} /> 🖨️ அப்பாயிண்ட்மெண்ட் சீட்டு அச்சிடு (Print Pass)
              </button>
              <button
                type="button"
                onClick={() => { setBookedSuccess(null); setSelectedSlot(''); }}
                style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', padding: '10px 18px', borderRadius: '10px', fontWeight: 800, fontSize: '13px', cursor: 'pointer' }}
              >
                மற்றொரு முன்பதிவு செய்ய
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBooking} style={{ display: 'grid', gap: '20px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div>
                <label htmlFor="appointment-booking-date" style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'block', marginBottom: '6px' }}>📅 தேதியைத் தேர்ந்தெடுக்கவும்:</label>
                <input
                  id="appointment-booking-date"
                  name="booking_date"
                  type="date"
                  min={new Date().toISOString().split('T')[0]}
                  value={selectedDate}
                  onChange={e => setSelectedDate(e.target.value)}
                  style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #cbd5e1', borderRadius: '10px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label htmlFor="appointment-booking-service" style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'block', marginBottom: '6px' }}>📋 சேவையைத் தேர்ந்தெடுக்கவும்:</label>
                <select
                  id="appointment-booking-service"
                  name="booking_service"
                  value={selectedService}
                  onChange={e => setSelectedService(e.target.value)}
                  style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #cbd5e1', borderRadius: '10px', fontSize: '13px', outline: 'none', background: 'white', boxSizing: 'border-box' }}
                >
                  <option value="">-- சேவையைத் தேர்ந்தெடுக்கவும் --</option>
                  {SERVICES_LIST.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'block', marginBottom: '8px' }}>⏰ நேரத்தைத் தேர்ந்தெடுக்கவும் (Time Slot):</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
                {TIME_SLOTS.map(slot => {
                  const isBooked = bookedSlots.includes(slot);
                  const isSelected = selectedSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={isBooked}
                      onClick={() => setSelectedSlot(slot)}
                      style={{
                        padding: '10px',
                        borderRadius: '10px',
                        border: isSelected ? '2px solid #022c7a' : '1px solid #cbd5e1',
                        background: isBooked ? '#f1f5f9' : isSelected ? '#eff6ff' : 'white',
                        color: isBooked ? '#94a3b8' : isSelected ? '#022c7a' : '#334155',
                        fontWeight: isSelected ? 800 : 600,
                        fontSize: '12px',
                        cursor: isBooked ? 'not-allowed' : 'pointer',
                        textAlign: 'center',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {slot} {isBooked ? '(Full)' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div>
                <label htmlFor="appointment-applicant-name" style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'block', marginBottom: '6px' }}>👤 பெயர் (Applicant Name):</label>
                <input
                  id="appointment-applicant-name"
                  name="applicant_name"
                  autoComplete="name"
                  type="text"
                  placeholder="உங்கள் பெயர்"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #cbd5e1', borderRadius: '10px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label htmlFor="appointment-applicant-phone" style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'block', marginBottom: '6px' }}>📞 கைபேசி எண் (Mobile Number):</label>
                <input
                  id="appointment-applicant-phone"
                  name="applicant_phone"
                  autoComplete="tel"
                  type="tel"
                  placeholder="10 இலக்க எண்"
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #cbd5e1', borderRadius: '10px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!name.trim() || phone.replace(/\D/g, '').length !== 10 || !selectedSlot || !selectedService}
              style={{
                width: '100%',
                padding: '14px',
                background: 'linear-gradient(135deg, #022c7a 0%, #15803d 100%)',
                color: 'white',
                border: 'none',
                borderRadius: '12px',
                fontSize: '14px',
                fontWeight: 800,
                cursor: (!name.trim() || phone.replace(/\D/g, '').length !== 10 || !selectedSlot || !selectedService) ? 'not-allowed' : 'pointer',
                opacity: (!name.trim() || phone.replace(/\D/g, '').length !== 10 || !selectedSlot || !selectedService) ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              📅 அப்பாயிண்ட்மெண்ட் முன்பதிவு செய்க <ChevronRight size={16} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
