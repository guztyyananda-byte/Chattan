export const OBROL_AI_BOT_UID = 'bot:obrol-ai';
export const OBROL_AI_DISPLAY_NAME = 'Obrol AI';

export interface ParsedAiMention {
  hasMention: boolean;
  prompt: string;
}

export interface AiQuickPrompt {
  id: string;
  label: string;
  prompt: string;
}

export const AI_QUICK_PROMPTS: AiQuickPrompt[] = [
  {
    id: 'summary',
    label: 'Rangkum obrolan',
    prompt: 'Rangkum poin penting dari obrolan terakhir di ruang ini',
  },
  {
    id: 'reply',
    label: 'Bantu balas sopan',
    prompt: 'Buatkan 2 ide balasan yang ramah dan sopan untuk pesan terakhir',
  },
  {
    id: 'movie',
    label: 'Rekomendasi film',
    prompt: 'Rekomendasikan 3 film seru untuk ditonton malam ini beserta alasan singkat',
  },
  {
    id: 'explain',
    label: 'Tanya bebas',
    prompt: 'Jelaskan secara singkat apa yang sedang dibahas atau bantu aku menulis pesan rapi',
  },
];

// Matches @ai as a standalone token (not preceded by word/dot/email chars like foo@airmail.com)
const AI_MENTION_REGEX = /(^|[\s([{"'])@ai(?=$|[\s.,!?;:)\]}'"-])/i;

/**
 * Detects whether a chat message mentions @ai and extracts the clean prompt text.
 */
export function parseAiMention(text: string): ParsedAiMention {
  if (!text || typeof text !== 'string') {
    return { hasMention: false, prompt: '' };
  }
  const match = AI_MENTION_REGEX.exec(text);
  if (!match) {
    return { hasMention: false, prompt: '' };
  }
  const cleanedPrompt = text
    .replace(/(^|[\s([{"'])@ai(?=$|[\s.,!?;:)\]}'"-])/gi, '$1')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/^[\s,:;-]+/, '')
    .trim();

  return {
    hasMention: true,
    prompt: cleanedPrompt.slice(0, 1500),
  };
}

/**
 * Returns true when the trailing token in the composer is "@", "@a", or "@ai"
 * so we can display the instant @ai autocomplete popup.
 */
export function shouldShowAiAutocomplete(text: string): boolean {
  if (!text) return false;
  return /(^|\s)@a?i?$/i.test(text);
}

/**
 * Replaces the trailing "@..." token with "@ai " so the user can keep typing seamlessly.
 */
export function insertAiMention(text: string): string {
  if (!text.trim()) return '@ai ';
  if (/(^|\s)@a?i?$/i.test(text)) {
    return text.replace(/(^|\s)@a?i?$/i, '$1@ai ');
  }
  return `${text.trimEnd()} @ai `;
}

export function isAiBotMessage(msg: { messageType?: string | null; sender?: { uid?: string | null } }): boolean {
  return msg.messageType === 'ai' || msg.sender?.uid === OBROL_AI_BOT_UID;
}
