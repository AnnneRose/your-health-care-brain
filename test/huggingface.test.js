import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeMeeting, transcribeAudio } from '../src/services/huggingface.js';

test('transcription sends uploaded bytes as a Blob to the speech model', async () => {
  const audio = Buffer.from([0, 1, 2, 255]);
  let request;
  const transcript = await transcribeAudio(audio, {
    automaticSpeechRecognition: async (input) => {
      request = input;
      return { text: '  Follow up next month.  ' };
    }
  });

  assert.ok(request.data instanceof Blob);
  assert.deepEqual([...new Uint8Array(await request.data.arrayBuffer())], [...audio]);
  assert.equal(request.model, process.env.HF_ASR_MODEL || 'openai/whisper-large-v3-turbo');
  assert.equal(transcript, 'Follow up next month.');
});

test('transcription rejects an empty speech-model response', async () => {
  await assert.rejects(
    transcribeAudio(Buffer.from([1]), { automaticSpeechRecognition: async () => ({ text: '  ' }) }),
    /empty transcript/
  );
});

test('meeting summaries use a separate chat model and normalize instructions', async () => {
  let request;
  const transcript = 'Doctor advised a follow-up.';
  const result = await summarizeMeeting(transcript, {
    chatCompletion: async (input) => {
      request = input;
      return { choices: [{ message: { content: '```json\n{"summary":"Follow-up planned.","instructions":["Call the clinic", 7, "  "]}\n```' } }] };
    }
  });

  assert.equal(request.model, process.env.HF_SUMMARY_MODEL || 'meta-llama/Llama-3.1-8B-Instruct');
  assert.equal(request.messages[1].content.endsWith(`Transcript:\n${transcript}`), true);
  assert.equal(request.max_tokens, 900);
  assert.deepEqual(result, { summary: 'Follow-up planned.', instructions: ['Call the clinic'] });
});

test('meeting summaries reject malformed or empty model output', async () => {
  for (const content of ['not JSON', '{invalid}', '{"summary":"  ","instructions":[]}']) {
    await assert.rejects(
      summarizeMeeting('Visit transcript', {
        chatCompletion: async () => ({ choices: [{ message: { content } }] })
      }),
      /invalid response/
    );
  }
});

test('local Transformers mode sends audio to the configured Python service', async () => {
  const previousProvider = process.env.MEETING_AI_PROVIDER;
  const previousFetch = globalThis.fetch;
  let request;
  process.env.MEETING_AI_PROVIDER = 'transformers';
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ text: 'Local transcript.' }) };
  };
  try {
    assert.equal(await transcribeAudio(Buffer.from([1, 2, 3]), undefined, 'audio/mp4'), 'Local transcript.');
    assert.equal(request.url, `${process.env.TRANSFORMERS_SERVICE_URL || 'http://127.0.0.1:8000'}/transcribe`);
    assert.equal(request.options.headers['Content-Type'], 'application/octet-stream');
    assert.equal(request.options.headers['X-Audio-Mime-Type'], 'audio/mp4');
    assert.deepEqual([...request.options.body], [1, 2, 3]);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousProvider === undefined) delete process.env.MEETING_AI_PROVIDER;
    else process.env.MEETING_AI_PROVIDER = previousProvider;
  }
});

test('local Transformers mode is the default when no provider is configured', async () => {
  const previousProvider = process.env.MEETING_AI_PROVIDER;
  const previousFetch = globalThis.fetch;
  let requestedUrl;
  delete process.env.MEETING_AI_PROVIDER;
  globalThis.fetch = async (url) => {
    requestedUrl = url;
    return { ok: true, json: async () => ({ text: 'Local transcript.' }) };
  };
  try {
    assert.equal(await transcribeAudio(Buffer.from([1])), 'Local transcript.');
    assert.equal(requestedUrl, `${process.env.TRANSFORMERS_SERVICE_URL || 'http://127.0.0.1:8000'}/transcribe`);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousProvider === undefined) delete process.env.MEETING_AI_PROVIDER;
    else process.env.MEETING_AI_PROVIDER = previousProvider;
  }
});

test('local Transformers mode returns a parsed summary and instructions', async () => {
  const previousProvider = process.env.MEETING_AI_PROVIDER;
  const previousFetch = globalThis.fetch;
  let request;
  process.env.MEETING_AI_PROVIDER = 'transformers';
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ summary: 'Follow-up planned.', instructions: ['Call the clinic'] })
    };
  };
  try {
    assert.deepEqual(await summarizeMeeting('Synthetic transcript.'), {
      summary: 'Follow-up planned.',
      instructions: ['Call the clinic']
    });
    assert.equal(request.url, `${process.env.TRANSFORMERS_SERVICE_URL || 'http://127.0.0.1:8000'}/summarize`);
    assert.deepEqual(JSON.parse(request.options.body), { transcript: 'Synthetic transcript.' });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousProvider === undefined) delete process.env.MEETING_AI_PROVIDER;
    else process.env.MEETING_AI_PROVIDER = previousProvider;
  }
});
