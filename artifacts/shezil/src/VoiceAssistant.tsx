import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Mic, MicOff, X } from 'lucide-react';
import { getVoiceCopy, type InterfaceLanguage } from './lib/companion';

type VoiceLog = { type: 'glucose' | 'meal' | 'mood'; value: string; unit: string; notes: string; tag: string };
type Props = {
  language: InterfaceLanguage;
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

function localized(language: InterfaceLanguage, english: string, arabic: string, bilingual = english) {
  return language === 'ar' ? arabic : language === 'bi' ? bilingual : english;
}

function friendlyError(error: string, language: InterfaceLanguage) {
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    return localized(language, 'Microphone permission was denied. You can allow it in your browser settings.', 'تم رفض إذن الميكروفون. يمكنك تفعيله من إعدادات المتصفح.', 'تم رفض microphone permission. تقدر تفعّله من browser settings.');
  }
  if (error === 'audio-capture') {
    return localized(language, 'No microphone is available.', 'لم يتم العثور على ميكروفون متاح.', 'ما في microphone متاح على هذا الجهاز.');
  }
  if (error === 'network') {
    return localized(language, 'The browser could not complete speech recognition.', 'تعذر على المتصفح إكمال التعرف على الكلام.', 'تعذر على browser إكمال speech recognition.');
  }
  return localized(language, 'Listening stopped. Please try again.', 'توقف الاستماع. جرّب مرة أخرى.', 'توقف listening. جرّب مرة ثانية.');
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
    const activeLanguage = languageRef.current;
    const parts = activeLanguage === 'bi'
      ? (message.match(/[\u0600-\u06FF\u0750-\u077F]+|[^\u0600-\u06FF\u0750-\u077F]+/g) ?? [message])
          .map((text) => ({ text, prefix: /[\u0600-\u06FF\u0750-\u077F]/.test(text) ? 'ar' : 'en' }))
      : [{ text: message, prefix: activeLanguage === 'ar' ? 'ar' : 'en' }];
    parts.forEach((part, index) => {
      const utterance = new SpeechSynthesisUtterance(part.text);
      utterance.lang = part.prefix === 'ar' ? 'ar-SA' : 'en-US';
      utterance.rate = speedRef.current;
      const preferredVoice = window.speechSynthesis.getVoices().find((voice) =>
        voice.lang.toLowerCase().startsWith(part.prefix),
      );
      if (preferredVoice) utterance.voice = preferredVoice;
      utterance.onstart = () => setSpeaking(true);
      if (index === parts.length - 1) utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    });
  }, []);

  const processCommand = useCallback((text: string) => {
    const command = parseCommand(text);
    if (!command) {
      const reply = getVoiceCopy(languageRef.current, 'not-understood');
      setStatus(reply);
      return;
    }
    saveRef.current(command);
    const confirmation = localized(
      languageRef.current,
      'Your entry was added to this device.',
      'تمت إضافة إدخالك إلى السجل على هذا الجهاز.',
      command.type === 'meal'
        ? 'تم تسجيل meal. A Postprandial glucose re-check reminder is set for two hours.'
        : command.type === 'glucose'
          ? 'تم تسجيل glucose reading. Basal dose و ICR و Correction Bolus تبقى حسب care plan تبعك.'
          : 'تم تسجيل mood check-in. We can continue with CBT reframing if you like.',
    );
    setStatus(confirmation);
    setError('');
    say(languageRef.current === 'bi' ? confirmation : getVoiceCopy(languageRef.current, 'saved'));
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
       setError(localized(languageRef.current, 'Speech recognition is not supported in this browser. You can still enter logs manually.', 'التعرف على الكلام غير مدعوم في هذا المتصفح. يمكنك استخدام الإدخال اليدوي.', 'Speech recognition غير مدعوم في هذا browser. استخدم الإدخال اليدوي.'));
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
       instance.lang = languageRef.current === 'en' ? 'en-US' : 'ar-SA';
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
             setStatus(localized(languageRef.current, 'I’m listening. Say your command.', 'أنا أستمع الآن. قل أمرك.', 'أنا أستمع الآن. Say your command.'));
             say(getVoiceCopy(languageRef.current, 'listening'));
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
         ? localized(languageRef.current, 'Optional wake listening is active while this page is visible.', 'الاستماع الاختياري نشط أثناء ظهور هذه الصفحة.', 'Wake listening شغال طالما الصفحة ظاهرة.')
         : localized(languageRef.current, 'Listening now…', 'أستمع الآن…', 'أستمع الآن… Listening.'));
      if (!ambient) setOpen(true);
    } catch {
      setListening(false);
       setError(localized(languageRef.current, 'Could not start the microphone. Check browser permission.', 'تعذر بدء الميكروفون. تحقق من إذن المتصفح.', 'تعذر تشغيل microphone. تحقق من browser permission.'));
    }
  }, [processCommand, stopRecognition]);

  useEffect(() => {
    if (!wakeEnabled) {
      if (ambientRef.current) stopRecognition();
      return;
    }
    if (!supported) {
       setError(localized(language, 'Speech recognition is not supported in this browser.', 'التعرف على الكلام غير مدعوم في هذا المتصفح.', 'Speech recognition غير مدعوم في هذا browser.'));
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
   const buttonLabel = localized(language, 'Open voice logging', 'افتح التسجيل الصوتي', 'افتح voice logging');
  const trigger = (mobile: boolean) => <button type="button" className={`voice-trigger ${mobile ? 'voice-trigger-mobile' : 'voice-trigger-desktop'}`} onClick={() => { if (open) closePanel(); else { setOpen(true); setError(''); } }} aria-label={buttonLabel} aria-expanded={open} data-testid={mobile ? 'button-voice-mobile' : 'button-voice-desktop'}>
     <Mic size={20} /><span>{localized(language, 'Voice', 'صوت', 'صوت · Voice')}</span>
  </button>;
  return <>
    {trigger(true)}
    {trigger(false)}
    {open && <section className={`voice-panel glass ${isArabic ? 'voice-panel-rtl' : ''}`} role="dialog" aria-modal="false" aria-labelledby="voice-panel-title" dir={isArabic ? 'rtl' : 'ltr'}>
      <div className="voice-panel-head">
       <div><p className="eyebrow">{localized(language, 'ON-DEVICE LOGGING', 'تسجيل على هذا الجهاز', 'تسجيل على هذا الجهاز · ON-DEVICE LOGGING')}</p><h2 id="voice-panel-title">{localized(language, 'Voice log', 'تسجيل صوتي', 'تسجيل صوتي · Voice log')}</h2></div>
        <button type="button" className="icon-button" onClick={closePanel} aria-label={isArabic ? 'إغلاق' : 'Close voice logging'}><X size={17} /></button>
      </div>
      <div className={`voice-visualizer ${listening || speaking ? 'active' : ''}`} role="img" aria-label={speaking ? (isArabic ? 'شي زيل تتحدث' : 'Shezil is speaking') : listening ? (isArabic ? 'الميكروفون يستمع' : 'Microphone is listening') : (isArabic ? 'الموجة الصوتية متوقفة' : 'Audio waveform idle')}>
        {Array.from({ length: 19 }, (_, index) => <i key={index} style={{ '--wave-index': index } as CSSProperties} />)}
      </div>
       <div className="voice-status" role="status" aria-live="polite">{error || status || localized(language, 'Say: log glucose, a meal, or my mood.', 'قل: سجّل قراءة السكر أو وجبة أو حالتي المزاجية.', 'قل: سجّل glucose reading، meal، أو mood check-in.')}</div>
       <div className="voice-transcript" aria-live="polite"><span>{localized(language, 'Transcript', 'النص', 'النص · Transcript')}</span><p>{transcript || localized(language, 'Your words will appear here.', 'سيظهر كلامك هنا.', 'سيظهر كلامك هنا · Your words will appear here.')}</p></div>
       {!supported && <div className="voice-fallback">{localized(language, 'This browser does not support speech recognition. Use the manual log form in Logbook.', 'هذا المتصفح لا يدعم التعرف على الكلام. استخدم نموذج التسجيل اليدوي من السجل.', 'Speech recognition غير مدعوم في هذا browser. استخدم نموذج التسجيل اليدوي من Logbook.')}</div>}
      {supported && <button type="button" className={`voice-listen-btn ${listening && !ambientRef.current ? 'is-listening' : ''}`} onClick={manualListen} data-testid="button-voice-listen" aria-pressed={listening && !ambientRef.current}>
        {listening && !ambientRef.current ? <MicOff size={17} /> : <Mic size={17} />}
         {listening && !ambientRef.current ? localized(language, 'Stop listening', 'إيقاف الاستماع', 'إيقاف listening') : localized(language, 'Listen once', 'ابدأ الاستماع', 'ابدأ listening')}
      </button>}
       <p className="voice-disclaimer">{localized(language, 'Your browser’s speech-recognition provider may process audio or transcripts. Detected entries are saved locally only. Listening stops when this page is hidden or closed; no treatment advice is provided.', 'قد يعالج مزود خدمة التعرف على الكلام في المتصفح الصوت أو النص. تُحفظ الإدخالات المكتشفة محليًا فقط. يتوقف الاستماع عند إخفاء الصفحة أو إغلاقها، ولا يقدم نصائح علاجية.', 'قد يعالج browser speech provider الصوت أو transcript. الإدخالات تُحفظ محليًا فقط، والاستماع يتوقف عند إخفاء الصفحة. No treatment advice.')}</p>
    </section>}
  </>;
}
