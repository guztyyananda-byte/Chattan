import { GoogleGenAI } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('Layanan Asisten AI belum dikonfigurasi di server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const SYSTEM_INSTRUCTION =
  'Kamu adalah Asisten AI pribadi di dalam aplikasi pesan Obrol. Jawab selalu dalam Bahasa Indonesia yang ringkas, ramah, jelas, dan membantu. Bantu pengguna menulis pesan, merangkum percakapan yang secara eksplisit dibagikan pengguna, memberi ide jawaban, menerjemahkan teks, atau menjawab pertanyaan umum. Jangan pernah mengklaim kamu membaca pesan pribadi yang tidak dibagikan dalam percakapan ini.';

export async function askObrolAssistant(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  prompt: string,
): Promise<string> {
  const ai = getAiClient();
  const recent = history.slice(-10);
  const transcript = recent
    .map((m) => `${m.role === 'user' ? 'Pengguna' : 'Asisten'}: ${m.content}`)
    .join('\n');

  const input = transcript
    ? `Riwayat singkat sebelumnya:\n${transcript}\n\nPertanyaan/permintaan terbaru dari pengguna:\n${prompt}`
    : prompt;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: SYSTEM_INSTRUCTION,
    input,
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Asisten AI tidak mengembalikan teks jawaban.');
  }
  return text;
}

export async function summarizeChatTranscript(
  roomName: string,
  messages: Array<{ senderName: string; body: string; createdAt: string }>,
): Promise<string> {
  if (messages.length === 0) {
    throw new Error('Belum ada pesan untuk dirangkum.');
  }
  const ai = getAiClient();
  const lines = messages
    .slice(-40)
    .map((m) => `[${m.senderName}]: ${m.body.slice(0, 400)}`)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Kamu merangkum cuplikan percakapan yang secara eksplisit dikirim pengguna. Buat ringkasan singkat dalam Bahasa Indonesia dengan maksimal 4 poin utama yang netral dan akurat.',
    input: `Rangkum percakapan dari ruang "${roomName}" berikut ini:\n\n${lines}`,
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Asisten AI gagal membuat ringkasan percakapan.');
  }
  return text;
}

export async function askInlineRoomAi(params: {
  roomName: string;
  senderName: string;
  prompt: string;
  recentMessages: Array<{ senderName: string; body: string }>;
}): Promise<string> {
  const ai = getAiClient();
  const contextLines = params.recentMessages
    .slice(-8)
    .map((m) => `[${m.senderName}]: ${m.body.slice(0, 350)}`)
    .join('\n');

  const effectivePrompt =
    params.prompt.trim() ||
    'Sapa singkat dan tawarkan bantuan (misalnya merangkum obrolan di atas atau menjawab pertanyaan).';

  const input = contextLines
    ? `Konteks singkat pesan terakhir di ruang "${params.roomName}":\n${contextLines}\n\n${params.senderName} memanggil @ai dengan permintaan:\n${effectivePrompt}`
    : `${params.senderName} memanggil @ai di ruang "${params.roomName}":\n${effectivePrompt}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Kamu adalah Obrol AI, asisten pintar yang aktif langsung di dalam ruang obrolan Obrol ketika pengguna menyebut @ai. Jawab selalu dalam Bahasa Indonesia yang ramah, natural, ringkas (maksimal 5–6 kalimat atau poin pendek kecuali diminta detail), dan langsung pada intinya.',
    input,
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Obrol AI tidak mengembalikan jawaban.');
  }
  return text;
}
