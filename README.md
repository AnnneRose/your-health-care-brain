# Carelog

Carelog is a local-first visit and symptom organizer. It can transcribe doctor-meeting audio with Hugging Face speech recognition, draft a separate model-generated recap, track patient-reviewed follow-up tasks, and organize dated symptoms for a future appointment.

## Requirements

- Node.js 22.5 or later (uses the built-in `node:sqlite` module)
- Python 3.11 or later for local Transformers inference
- A Hugging Face access token only when using hosted inference
- `ffmpeg` for decoding uploaded audio in local Transformers mode

## Run the Node app

```sh
npm install
cp .env.example .env
```

For hosted inference, add your Hugging Face token to `HF_TOKEN` in `.env`. Start the app:

```sh
npm run dev
```

Open `http://localhost:3000` and create an account. Hosted inference uses separate ASR and summary models configured with `HF_ASR_MODEL` and `HF_SUMMARY_MODEL`; it requires network access and may incur provider charges.

## Local Transformers

Install the Python dependencies and `ffmpeg` (on macOS, `brew install ffmpeg`):

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r python/requirements.txt
```

Set `MEETING_AI_PROVIDER=transformers` in `.env`. In one terminal, start the local model service; in another, start the Node app:

```sh
python python/service.py
npm run dev
```

The service binds to `127.0.0.1` and loads each model once. The first run downloads the model weights from Hugging Face; later inference runs locally without an HF token. Defaults are `openai/whisper-small` and `Qwen/Qwen2.5-1.5B-Instruct`. Override them with `TRANSFORMERS_ASR_MODEL` and `TRANSFORMERS_SUMMARY_MODEL`. Apple Silicon uses MPS when available; otherwise the service uses CUDA or CPU. CPU inference can be slow.

The first service start downloads pretrained model weights into the local Hugging Face cache. Later inference runs on this machine and does not call Hugging Face's hosted inference API. Once the weights are cached, set `HF_HUB_OFFLINE=1` to prevent Hub network requests. To load weights already saved in a local directory, set `TRANSFORMERS_ASR_MODEL` or `TRANSFORMERS_SUMMARY_MODEL` to that directory path. This workspace's Mac has 8 GB RAM and runs CPU-only, so the sample defaults use Whisper base and Qwen 0.5B; larger models require more memory and may be slow on this hardware. Set `MEETING_AI_PROVIDER=huggingface` only if you want hosted inference instead.

## Imported files

Put local audio and training files in `imports/`. That folder and `.venv/` are ignored by Git. Audio uploaded through Carelog is processed in memory and is not retained as an imported file.

## Data and privacy

SQLite data is stored in `data/health.sqlite` by default. In hosted mode, meeting audio is sent to Hugging Face for speech recognition and the transcript is sent to the configured summary provider. In local Transformers mode, audio and transcripts stay on this machine after model weights are downloaded. Transcripts, summaries, symptoms, and tasks are stored locally in SQLite. Do not use real patient information unless you have reviewed applicable privacy requirements and the security of this machine. This local prototype is not a compliance-certified medical system. The default Express session store is memory-only and intended for local development, not production deployment.

## Health and safety

Generated meeting summaries and extracted instructions can be incomplete or incorrect. Review them against the original conversation; confirm suggested instructions before they become tasks. Urgent symptom flags use a small, explicit phrase-matching list and can miss emergencies or flag a phrase that is not an emergency. They are not clinical triage, diagnosis, or a substitute for professional care. If you think you may be experiencing an emergency, contact your local emergency number. For concerning symptoms, contact a healthcare professional promptly.

## Checks

```sh
npm test
```
