const replies = [
  "I’m here with you. Want to pause and notice what feels most important right now?",
  "That sounds like a lot to hold. Your care plan is the best guide for diabetes decisions; I can stay with you while you reflect.",
  "Thanks for sharing that. What is one small thing that might help you feel more grounded in this moment?",
  "You deserve support without judgment. I’m a scripted demo companion, not a clinician or source of dosing advice.",
];

export function getScriptedCompanionReply(index: number) {
  return replies[index % replies.length];
}
