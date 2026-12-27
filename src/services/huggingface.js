import { InferenceClient } from '@huggingface/inference';

const asrModel = process.env.HF_ASR_MODEL || 'openai/whisper-large-v3-turbo';
const summaryModel = process.env.HF_SUMMARY_MODEL || 'meta-llama/Llama-3.1-8B-Instruct';
const transformersServiceUrl = process.env.TRANSFORMERS_SERVICE_URL || 'http://127.0.0.1:8000';

function getClient() {
  if (!process.env.HF_TOKEN) {
    throw new Error('Hugging Face is not configured. Add HF_TOKEN to your .env file.');
  }
  return new InferenceClient(process.env.HF_TOKEN);
}

async function callTransformers(path, body, contentType, additionalHeaders = {}) {
  const response = await fetch(`${transformersServiceUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType, ...additionalHeaders },
    body,
    signal: AbortSignal.timeout(300_000)
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The local Transformers service returned an invalid response.');
  }
  if (!response.ok) throw new Error(result.detail || 'The local Transformers request failed.');
  return result;
}

function getProvider() {
  const provider = process.env.MEETING_AI_PROVIDER || 'transformers';
  if (!['transformers', 'huggingface'].includes(provider)) {
    throw new Error('Set MEETING_AI_PROVIDER to transformers or huggingface.');
  }
  return provider;
}

export async function transcribeAudio(audio, client, mimeType = 'application/octet-stream') {
  if (!client && getProvider() === 'transformers') {
    const result = await callTransformers('/transcribe', audio, 'application/octet-stream', {
      'X-Audio-Mime-Type': mimeType
    });
    if (!result.text?.trim()) throw new Error('The speech model returned an empty transcript.');
    return result.text.trim();
  }
  const result = await (client || getClient()).automaticSpeechRecognition({
    data: new Blob([audio]),
    model: asrModel
  });
  if (!result.text?.trim()) throw new Error('The speech model returned an empty transcript.');
  return result.text.trim();
}

function parseSummary(content) {
  const jsonText = content.match(/\{[\s\S]*\}/)?.[0];
  if (!jsonText) throw new Error('The summary model returned an invalid response. Please retry.');
  let result;
  try {
    result = JSON.parse(jsonText);
  } catch {
    throw new Error('The summary model returned an invalid response. Please retry.');
  }
  if (!result || typeof result.summary !== 'string' || !result.summary.trim() || !Array.isArray(result.instructions)) {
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

export async function summarizeMeeting(transcript, client) {
  if (!client && getProvider() === 'transformers') {
    const result = await callTransformers('/summarize', JSON.stringify({ transcript }), 'application/json');
    return parseSummary(JSON.stringify(result));
  }
  const result = await (client || getClient()).chatCompletion({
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
