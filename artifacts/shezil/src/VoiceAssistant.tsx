import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Mic, MicOff, X } from 'lucide-react';

type VoiceLog = { type: 'glucose' | 'meal' | 'mood'; value: string; unit: string; notes: string; tag: string };
type Props = {
  language: 'en' | 'ar';
  voiceEnabled: boolean;
  speechSpeed: number;
  wakeEnabled: boolean;
  onSaveLog: (log: VoiceLog) => void;
  notify: (message: string) => void;
};
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionError = { error: string };
type RecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean; onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionError) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void;
};
type RecognitionConstructor = new () => RecognitionLike;
declare global {
  interface Window { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
}

const numberMap: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const cleanDigits = (text: string) => text.replace(/[٠-٩۰-۹]/g, (digit) => numberMap[digit]);
const wakePattern = /(?:hey\s+shezil|هاي\s*شيزيل|يا\s*شيزيل|هي\s*شيزيل)/i;

function parseCommand(raw: string): VoiceLog | null {
  const text = cleanDigits(raw).trim().toLocaleLowerCase();
  const number = text.match(/(?:^|\s)(\d{1,4}(?:[.,]\d+)?)\b/);
  const glucose = /\b(glucose|blood sugar|reading)\b|سكر الدم|السكر|سكر|قياس السكر|جلوكوز/.test(text);
  if (glucose && number) return { type: 'glucose', value: number[1].replace(',', '.'), unit: 'mg/dL', notes: 'Added by voice', tag: 'voice' };

  const mood = /\b(mood|feeling|feel|i feel)\b|مزاج|أشعر|اشعر|حاسس|حاسة/.test(text);
  if (mood) {
    const value = text
      .replace(/^(?:please\s+)?(?:log|record|add)\s+|^(?:سجّل|سجل|أضف|اضف)\s*/i, '')
      .replace(/\b(my\s+)?(mood|feeling|feel)\b/i, '')
      .replace(/مزاجي|المزاج|مزاج|أشعر|اشعر|حاسس|حاسة/g, ' ')
      .replace(/^(?:is|:)\s*/i, '').replace(/[.!?،؛]+$/g, '').trim();
    if (value && value !== text) return { type: 'mood', value: value.replace(/[.!?،؛]+$/g, '').trim(), unit: '', notes: 'Added by voice', tag: 'voice' };
  }

  const meal = /\b(meal|ate|eaten|food|carbs?|carbohydrates?)\b|وجبة|أكلت|اكلت|طعام|كربوهيدرات|كارب/.test(text);
  if (meal) {
    const description = text
      .replace(/^(?:please\s+)?(?:log|record|add)\s+/i, '')
      .replace(/\b(log|record|add|meal|ate|eaten|food|carbs?|carbohydrates?|grams?|gram|g)\b/g, ' ')
      .replace(/سجّل|سجل|أضف|اضف|كربوهيدرات|كارب|غرام|غ/g, ' ')
      .replace(/\d{1,4}(?:[.,]\d+)?/g, ' ').replace(/[،,:؛.!?]/g, ' ').replace(/\s+/g, ' ').trim();
    if (number && (/\bcarbs?\b|carbohydrates?|كربوهيدرات|كارب/.test(text) || !description)) {
      return { type: 'meal', value: number[1].replace(',', '.'), unit: 'g carbs', notes: description || 'Carbohydrates entered by voice', tag: 'voice' };
    }
    if (description) return { type: 'meal', value: description, unit: number ? 'g carbs' : '', notes: number ? `${number[1]} g carbohydrates` : 'Added by voice', tag: 'voice' };
  }
  return null;
}

function friendlyError(error: string, language: 'en' | 'ar') {
  if (error === 'not-allowed' || error === 'service-not-allowed') return language === 'ar' ? 'تم رفض إذن الميكروفون. يمكنك تفعيله من إعدادات المتصفح.' : 'Microphone permission was denied. You can allow it in your browser settings.';
  if (error === 'audio-capture') return language === 'ar' ? 'لم يتم العثور على ميكروفون متاح.' : 'No microphone is available.';
  if (error === 'network') return language === 'ar' ? 'تعذر على المتصفح إكمال التعرف على الكلام.' : 'The browser could not complete speech recognition.';
  return language === 'ar' ? 'توقف الاستماع. جرّب مرة أخرى.' : 'Listening stopped. Please try again.';
}

export function VoiceAssistant({ language, voiceEnabled, speechSpeed, wakeEnabled, onSaveLog, notify }: Props) {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const recognition = useRef<RecognitionLike | null>(null);
  const ambientRef = useRef(false);
  const armedRef = useRef(false);
  const restartingRef = useRef(false);
  const languageRef = useRef(language);
  const voiceRef = useRef(voiceEnabled);
  const speedRef = useRef(speechSpeed);
  const saveRef = useRef(onSaveLog);
  const notifyRef = useRef(notify);
  languageRef.current = language;
  voiceRef.current = voiceEnabled;
  speedRef.current = speechSpeed;
  saveRef.current = onSaveLog;
  notifyRef.current = notify;

  const supported = typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  const say = useCallback((message: string) => {
    if (!voiceRef.current || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = languageRef.current === 'ar' ? 'ar' : 'en-US';
    utterance.rate = speedRef.current;
    const languagePrefix = languageRef.current === 'ar' ? 'ar' : 'en';
    const preferredVoice = window.speechSynthesis.getVoices().find((voice) =>
      voice.lang.toLowerCase().startsWith(languagePrefix),
    );
    if (preferredVoice) utterance.voice = preferredVoice;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, []);

  const processCommand = useCallback((text: string) => {
    const command = parseCommand(text);
    if (!command) {
      const reply = languageRef.current === 'ar' ? 'لم أفهم الأمر. جرّب تسجيل قراءة السكر أو الوجبة أو الحالة المزاجية.' : 'I didn’t catch that. Try logging glucose, a meal, or a mood.';
      setStatus(reply);
      return;
    }
    saveRef.current(command);
    const confirmation = languageRef.current === 'ar' ? 'تمت إضافة إدخالك إلى السجل على هذا الجهاز.' : 'Your entry was added to this device.';
    setStatus(confirmation);
    setError('');
    say(languageRef.current === 'ar' ? 'تم تسجيل إدخالك.' : 'Your entry is saved.');
  }, [say]);

  const stopRecognition = useCallback((abort = false) => {
    ambientRef.current = false;
    restartingRef.current = false;
    const current = recognition.current;
    recognition.current = null;
    setListening(false);
    try { abort ? current?.abort() : current?.stop(); } catch { /* already stopped */ }
  }, []);

  const startRecognition = useCallback((ambient: boolean) => {
    const Constructor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Constructor) {
      setError(languageRef.current === 'ar' ? 'التعرف على الكلام غير مدعوم في هذا المتصفح. يمكنك استخدام الإدخال اليدوي.' : 'Speech recognition is not supported in this browser. You can still enter logs manually.');
      setStatus('');
      return;
    }
    if (document.visibilityState !== 'visible') return;
    try {
      recognition.current?.abort();
      ambientRef.current = ambient;
      restartingRef.current = false;
      armedRef.current = false;
      const instance = new Constructor();
      instance.lang = languageRef.current === 'ar' ? 'ar-SA' : 'en-US';
      instance.continuous = ambient;
      instance.interimResults = true;
      instance.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result.isFinal) finalText += `${result[0].transcript} `;
          else interimText += result[0].transcript;
        }
        if (finalText.trim() || interimText.trim()) setTranscript((finalText || interimText).trim());
        if (!finalText.trim()) return;
        if (ambientRef.current) {
          const phraseMatch = finalText.match(wakePattern);
          if (phraseMatch) {
            setOpen(true);
            setError('');
            setStatus(languageRef.current === 'ar' ? 'أنا أستمع الآن. قل أمرك.' : 'I’m listening. Say your command.');
            say(languageRef.current === 'ar' ? 'أنا أستمع الآن.' : 'I’m listening.');
            const commandPart = finalText.replace(wakePattern, '').trim();
            if (commandPart) processCommand(commandPart);
            else armedRef.current = true;
          } else if (armedRef.current) {
            armedRef.current = false;
            processCommand(finalText);
          }
        } else {
          processCommand(finalText);
          stopRecognition();
        }
      };
      instance.onerror = (event) => {
        const message = friendlyError(event.error, languageRef.current);
        setError(message);
        setStatus('');
        setListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          ambientRef.current = false;
          notifyRef.current(message);
        }
      };
      instance.onend = () => {
        setListening(false);
        recognition.current = null;
        if (ambientRef.current && document.visibilityState === 'visible' && !restartingRef.current) {
          restartingRef.current = true;
          window.setTimeout(() => {
            restartingRef.current = false;
            if (ambientRef.current && document.visibilityState === 'visible') startRecognition(true);
          }, 300);
        }
      };
      recognition.current = instance;
      instance.start();
      setListening(true);
      setError('');
      setStatus(ambient
        ? (languageRef.current === 'ar' ? 'الاستماع الاختياري نشط أثناء ظهور هذه الصفحة.' : 'Optional wake listening is active while this page is visible.')
        : (languageRef.current === 'ar' ? 'أستمع الآن…' : 'Listening now…'));
      if (!ambient) setOpen(true);
    } catch {
      setListening(false);
      setError(languageRef.current === 'ar' ? 'تعذر بدء الميكروفون. تحقق من إذن المتصفح.' : 'Could not start the microphone. Check browser permission.');
    }
  }, [processCommand, stopRecognition]);

  useEffect(() => {
    if (!wakeEnabled) {
      if (ambientRef.current) stopRecognition();
      return;
    }
    if (!supported) {
      setError(language === 'ar' ? 'التعرف على الكلام غير مدعوم في هذا المتصفح.' : 'Speech recognition is not supported in this browser.');
      return;
    }
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        if (recognition.current) stopRecognition();
      } else if (wakeEnabled && !recognition.current) {
        ambientRef.current = true;
        startRecognition(true);
      }
    };
    ambientRef.current = true;
    startRecognition(true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (ambientRef.current) stopRecognition(true);
    };
  }, [wakeEnabled, language, supported, startRecognition, stopRecognition]);

  useEffect(() => () => {
    ambientRef.current = false;
    try { recognition.current?.abort(); } catch { /* already stopped */ }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const manualListen = () => {
    if (listening && !ambientRef.current) { stopRecognition(); return; }
    setTranscript('');
    setError('');
    startRecognition(false);
  };
  const closePanel = () => {
    setOpen(false);
    setTranscript('');
    if (!wakeEnabled) stopRecognition();
  };
  const isArabic = language === 'ar';
  const buttonLabel = isArabic ? 'افتح التسجيل الصوتي' : 'Open voice logging';
  const trigger = (mobile: boolean) => <button type="button" className={`voice-trigger ${mobile ? 'voice-trigger-mobile' : 'voice-trigger-desktop'}`} onClick={() => { if (open) closePanel(); else { setOpen(true); setError(''); } }} aria-label={buttonLabel} aria-expanded={open} data-testid={mobile ? 'button-voice-mobile' : 'button-voice-desktop'}>
    <Mic size={20} /><span>{isArabic ? 'صوت' : 'Voice'}</span>
  </button>;
  return <>
    {trigger(true)}
    {trigger(false)}
    {open && <section className={`voice-panel glass ${isArabic ? 'voice-panel-rtl' : ''}`} role="dialog" aria-modal="false" aria-labelledby="voice-panel-title" dir={isArabic ? 'rtl' : 'ltr'}>
      <div className="voice-panel-head">
        <div><p className="eyebrow">{isArabic ? 'تسجيل على هذا الجهاز' : 'ON-DEVICE LOGGING'}</p><h2 id="voice-panel-title">{isArabic ? 'تسجيل صوتي' : 'Voice log'}</h2></div>
        <button type="button" className="icon-button" onClick={closePanel} aria-label={isArabic ? 'إغلاق' : 'Close voice logging'}><X size={17} /></button>
      </div>
      <div className={`voice-visualizer ${listening || speaking ? 'active' : ''}`} role="img" aria-label={speaking ? (isArabic ? 'شي زيل تتحدث' : 'Shezil is speaking') : listening ? (isArabic ? 'الميكروفون يستمع' : 'Microphone is listening') : (isArabic ? 'الموجة الصوتية متوقفة' : 'Audio waveform idle')}>
        {Array.from({ length: 19 }, (_, index) => <i key={index} style={{ '--wave-index': index } as CSSProperties} />)}
      </div>
      <div className="voice-status" role="status" aria-live="polite">{error || status || (isArabic ? 'قل: سجّل قراءة السكر، وجبة، أو حالتي المزاجية.' : 'Say: log glucose, a meal, or my mood.')}</div>
      <div className="voice-transcript" aria-live="polite"><span>{isArabic ? 'النص' : 'Transcript'}</span><p>{transcript || (isArabic ? 'سيظهر كلامك هنا.' : 'Your words will appear here.')}</p></div>
      {!supported && <div className="voice-fallback">{isArabic ? 'هذا المتصفح لا يدعم التعرف على الكلام. استخدم نموذج التسجيل اليدوي من السجل.' : 'This browser does not support speech recognition. Use the manual log form in Logbook.'}</div>}
      {supported && <button type="button" className={`voice-listen-btn ${listening && !ambientRef.current ? 'is-listening' : ''}`} onClick={manualListen} data-testid="button-voice-listen" aria-pressed={listening && !ambientRef.current}>
        {listening && !ambientRef.current ? <MicOff size={17} /> : <Mic size={17} />}
        {listening && !ambientRef.current ? (isArabic ? 'إيقاف الاستماع' : 'Stop listening') : (isArabic ? 'ابدأ الاستماع' : 'Listen once')}
      </button>}
      <p className="voice-disclaimer">{isArabic ? 'قد يعالج مزود خدمة التعرف على الكلام في المتصفح الصوت أو النص. تُحفظ الإدخالات المكتشفة محليًا فقط. يتوقف الاستماع عند إخفاء الصفحة أو إغلاقها، ولا يقدم نصائح علاجية.' : 'Your browser’s speech-recognition provider may process audio or transcripts. Detected entries are saved locally only. Listening stops when this page is hidden or closed; no treatment advice is provided.'}</p>
    </section>}
  </>;
}
