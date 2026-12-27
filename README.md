# Carelog

Carelog is a local-first visit and symptom organizer. It can transcribe doctor-meeting audio with Hugging Face speech recognition, draft a separate model-generated recap, track patient-reviewed follow-up tasks, and organize dated symptoms for a future appointment.

## PROBLEM

People managing ongoing health concerns can have a hard time remembering symptom details between appointments and keeping track of what was discussed during a visit. Carelog is for people who want a simple personal record to bring into conversations with their healthcare team. Missing dates, changes, or follow-up instructions can make those conversations harder, so having notes in one place may help patients prepare and communicate more clearly.

## SOLUTION

Carelog brings symptom entries, appointment dates, and visit notes into one private, local-first app. People can record symptoms with dates and severity, review repeated patterns before an appointment, and upload or record visit audio for transcription and a draft summary. Possible follow-up instructions remain suggestions until the patient reviews and confirms them as tasks. The app is an organizer, not a medical decision-maker.

## TECHNICAL APPROACH

The app uses Node.js, Express, EJS, and SQLite. Accounts keep each person's records associated with their user ID. Audio is held in memory for processing rather than saved as an uploaded file. Speech recognition transcribes recordings, then a separate language model drafts a summary and extracts only explicitly stated clinician instructions. Models can run through Hugging Face hosted inference or a local Python Transformers service. The symptom urgency indicator is a small phrase-matching rule set, not an AI model or clinical triage system.

## HOW YOU BUILT WITH AI

The product uses Hugging Face speech-recognition and text-generation models; the local option uses Transformers with Whisper for transcription and Qwen for summarization. AI is most useful here for turning a long visit recording into a transcript and a concise draft that a person can review. One important correction to the AI-first approach is that extracted instructions are not automatically treated as care tasks: the model is instructed not to invent advice, and the patient reviews and confirms suggestions before they are saved as tasks. Summaries and transcripts can still be wrong or incomplete, so the original conversation remains the reference.

## IMPACT

The goal is to make it easier for people to arrive at appointments with useful notes and remember follow-up actions. To evaluate whether it is working, measure whether people can successfully add and find records, how often they review or correct generated summaries, how many suggested instructions they confirm or reject, and whether they report feeling better prepared for appointments. These are evaluation measures to collect; the prototype has not established clinical benefit.

## LIMITATIONS AND RISKS

Speech recognition can mishear names, medications, and clinical terms, while generated summaries can omit or invent details. Users need to check outputs against the original visit and their own understanding. The phrase-matching urgency flags can miss emergencies and can flag text out of context; they are not triage. The prototype is not a medical device or compliance-certified clinical system. Before real clinical use, it would need appropriate privacy and security review, consent and data-governance processes, secure production authentication and session storage, clinical validation, accessibility and usability testing, monitoring, and clear responsibility for reviewing AI outputs. Do not enter real patient information without assessing applicable requirements and the security of the environment.

## NEXT STEPS

With more time, I would first test the complete workflows with people who manage ongoing health concerns, then prioritize fixes from observed usability issues. I would also add stronger review and correction controls for transcripts and summaries, improve model-error handling and transparency, and document a concrete security and privacy plan before considering any clinical deployment.

I would link the various pages together better, so that any symptoms mentions/to dos are on more of the pages. I would use make more robust flagging of urgent symptoms. I would use AI to flag more negative ones instead of more rigid term based flagging. I would have a banner when an urgent condition is mentioned: telling the patient to go to urgent care/schedule an appointment. I would add greater security measures for HIPPA compliance and to protect sensitive information. I would use a cloud service database instead of locally hosting it on a SQL-Lite server.

I would make the summary editable so that corrections are possible and make better to dos. I would also use a better model if I was doing it not locally. The model that I am using is quite small (less than 1 billion parameters for summarization) and, therefore, does not perform the best.

## TIME SPENT

Roughly 2 hours, not including breaks.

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
