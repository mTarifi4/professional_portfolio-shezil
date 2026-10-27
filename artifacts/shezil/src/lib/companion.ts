export type InterfaceLanguage = "en" | "ar" | "bi";

/**
 * Prompt guidance for a future connected model. The current companion is
 * deliberately scripted and does not send this prompt to an AI service.
 */
export const SHEZIL_BILINGUAL_SYSTEM_PROMPT = `Speak naturally in conversational Arabic mixed with fluent English medical and everyday terminology. In Bilingual mode, use Arabic grammar and code-switch clinical phrases such as Basal dose, ICR, Correction Bolus, Postprandial, HbA1c, Time in Range, and CBT reframing without awkward word-for-word translation. Respect the user's chosen language and dialect, and address them as a pharmacist/medical colleague (for example, دكتورة or زميلتي الصيدلانية) when appropriate. Be warm, direct, and nonjudgmental. Never invent or recommend insulin doses, corrections, ratios, targets, or treatment changes; defer to the user's clinician-authored care plan. Do not claim to be a licensed clinician or imply that a scripted response is AI-generated medical advice. For severe symptoms or emergencies, direct the user to local emergency care.`;

const replies: Record<InterfaceLanguage, string[]> = {
  en: [
    "I’m here with you. Want to pause and notice what feels most important right now?",
    "That sounds like a lot to hold. Your care plan is the best guide for diabetes decisions; I can stay with you while you reflect.",
    "Thanks for sharing that. What is one small thing that might help you feel more grounded in this moment?",
    "You deserve support without judgment. I’m a scripted demo companion, not a clinician or source of dosing advice.",
  ],
  ar: [
    "أنا هنا معك. هل نأخذ لحظة ونلاحظ ما الأمر الأهم بالنسبة لك الآن؟",
    "يبدو أن هذا كثير لتحمّله. خطتك العلاجية هي دليلك لقرارات السكري، ويمكنني البقاء معك أثناء التفكير.",
    "شكرًا لمشاركتك. ما الشيء الصغير الذي قد يساعدك على الشعور بالهدوء الآن؟",
    "تستحقين الدعم دون أحكام. أنا رفيقة تجريبية بردود مكتوبة، ولست طبيبة ولا أقدم نصائح جرعات.",
  ],
  bi: [
    "أهلًا دكتورة، I’m here with you. نقدر نعمل quick check-in ونلاحظ إيش أهم شيء الآن.",
    "واضح إن الموضوع متعب. For diabetes decisions, اتبعي care plan تبعك؛ أقدر أبقى معك while you reflect.",
    "Thanks for sharing that. إيش خطوة صغيرة ممكن تساعدك feel more grounded الآن؟ We can try CBT reframing بدون ضغط.",
    "You deserve support بدون judgment. أنا scripted demo companion، مو clinician. Basal dose, ICR, and Correction Bolus decisions stay with your care plan.",
  ],
};

export function getScriptedCompanionReply(language: InterfaceLanguage, index: number) {
  return replies[language][index % replies[language].length];
}

export function getVoiceCopy(language: InterfaceLanguage, phrase: "saved" | "not-understood" | "listening") {
  const copy = {
    saved: {
      en: "Your entry is saved.",
      ar: "تم تسجيل إدخالك.",
      bi: "تم تسجيل entry على هذا الجهاز. Your log is saved locally.",
    },
    "not-understood": {
      en: "I didn’t catch that. Try logging glucose, a meal, or a mood.",
      ar: "لم أفهم الأمر. جرّب تسجيل قراءة السكر أو الوجبة أو الحالة المزاجية.",
      bi: "ما التقطت الأمر. Try logging glucose, a meal, أو mood check-in.",
    },
    listening: {
      en: "I’m listening.",
      ar: "أنا أستمع الآن.",
      bi: "أنا أستمع الآن. I’m ready for your command.",
    },
  };
  return copy[phrase][language];
}
