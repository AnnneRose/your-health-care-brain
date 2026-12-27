import { InferenceClient } from '@huggingface/inference';

const asrModel = process.env.HF_ASR_MODEL || 'openai/whisper-large-v3-turbo';
const summaryModel = process.env.HF_SUMMARY_MODEL || 'Qwen/Qwen2.5-7B-Instruct';

function getClient() {
  if (!process.env.HF_TOKEN) {
    throw new Error('Hugging Face is not configured. Add HF_TOKEN to your .env file.');
  }
  return new InferenceClient(process.env.HF_TOKEN);
}

export async function transcribeAudio(audio) {
  const result = await getClient().automaticSpeechRecognition({
    data: audio,
    model: asrModel
  });
  if (!result.text?.trim()) throw new Error('The speech model returned an empty transcript.');
  return result.text.trim();
}

function parseSummary(content) {
  const jsonText = content.match(/\{[\s\S]*\}/)?.[0];
  if (!jsonText) throw new Error('The summary model returned an invalid response. Please retry.');
  const result = JSON.parse(jsonText);
  if (typeof result.summary !== 'string' || !Array.isArray(result.instructions)) {
    throw new Error('The summary model returned an invalid response. Please retry.');
  }
  return {
    summary: result.summary.trim(),
    instructions: result.instructions
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 10)
  };
}

export async function summarizeMeeting(transcript) {
  const result = await getClient().chatCompletion({
    model: summaryModel,
    max_tokens: 900,
    temperature: 0.1,
    messages: [
      {
        role: 'system',
        content: 'Summarize a doctor-patient meeting faithfully. Extract only explicit patient instructions given by the clinician. Never invent diagnoses, advice, or instructions. Reply only as JSON with keys summary (string) and instructions (array of strings).'
      },
      {
        role: 'user',
        content: `Create a concise, plain-language summary and list any explicit instructions the patient was given. If none are explicit, return an empty instructions array. Transcript:\n${transcript.slice(0, 24000)}`
      }
    ]
  });
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('The summary model returned an empty response. Please retry.');
  return parseSummary(content);
}
