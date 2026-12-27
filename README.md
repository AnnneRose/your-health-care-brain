# Carelog

Carelog is a local-first visit and symptom organizer. It can transcribe doctor-meeting audio with Hugging Face speech recognition, draft a separate model-generated recap, track patient-reviewed follow-up tasks, and organize dated symptoms for a future appointment.

## Requirements

- Node.js 22.5 or later (uses the built-in `node:sqlite` module)
- Python 3 for the optional local Python environment
- A Hugging Face access token for meeting transcription and summarization

## Run the Node app

```sh
npm install
cp .env.example .env
```

Add your Hugging Face token to `HF_TOKEN` in `.env`, then start the app:

```sh
npm run dev
```

Open `http://localhost:3000` and create an account. The ASR model and the separate instruction-tuned summarization model can be changed with `HF_ASR_MODEL` and `HF_SUMMARY_MODEL`. Hosted inference requires network access and may be subject to Hugging Face availability, model access, and usage limits.

## Python environment and imported files

Create a separate Python virtual environment and install optional helper dependencies:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r python/requirements.txt
```

Put local files you want to work with in `imports/`. That folder and `.venv/` are ignored by Git. Audio uploaded through Carelog is processed in memory and is not retained as an imported file.

## Data and privacy

SQLite data is stored in `data/health.sqlite` by default. The database and `imports/` folder may contain sensitive information and are excluded from Git. Meeting audio is uploaded to Hugging Face for speech recognition; the transcript is then sent to the configured summarization model. Transcripts, summaries, symptoms, and tasks are stored locally in SQLite. Do not use real patient information unless you have reviewed the model provider's data practices, applicable privacy requirements, and the security of this machine. This local prototype is not a compliance-certified medical system. The default Express session store is memory-only and intended for local development, not production deployment.

## Health and safety

Generated meeting summaries and extracted instructions can be incomplete or incorrect. Review them against the original conversation; confirm suggested instructions before they become tasks. Urgent symptom flags use a small, explicit phrase-matching list and can miss emergencies or flag a phrase that is not an emergency. They are not clinical triage, diagnosis, or a substitute for professional care. If you think you may be experiencing an emergency, contact your local emergency number. For concerning symptoms, contact a healthcare professional promptly.

## Checks

```sh
npm test
```
