import asyncio
import json
import os
import re
import subprocess
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import imageio_ffmpeg
import numpy as np
import torch
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from transformers import AutoModelForCausalLM, AutoTokenizer, pipeline

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")

ASR_MODEL = os.getenv("TRANSFORMERS_ASR_MODEL", "openai/whisper-base")
SUMMARY_MODEL = os.getenv("TRANSFORMERS_SUMMARY_MODEL", "Qwen/Qwen2.5-0.5B-Instruct")
MAX_AUDIO_BYTES = 25 * 1024 * 1024

asr_pipeline: Any = None
summary_model: Any = None
summary_tokenizer: Any = None
inference_lock = asyncio.Lock()


def select_device() -> str:
    if torch.cuda.is_available():
        return "cuda:0"
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def parse_summary(content: str) -> dict[str, Any]:
    match = re.search(r"\{[\s\S]*\}", content)
    if not match:
        raise ValueError("The model did not return a JSON summary.")
    try:
        result = json.loads(match.group())
    except json.JSONDecodeError as error:
        raise ValueError("The model returned invalid summary JSON.") from error
    if not isinstance(result, dict):
        raise ValueError("The model returned an invalid summary object.")
    summary = result.get("summary")
    instructions = result.get("instructions")
    if not isinstance(summary, str) or not summary.strip() or not isinstance(instructions, list):
        raise ValueError("The model returned an invalid summary object.")
    return {
        "summary": summary.strip(),
        "instructions": [item.strip() for item in instructions if isinstance(item, str) and item.strip()][:10],
    }


def generate_summary(transcript: str) -> dict[str, Any]:
    messages = [
        {
            "role": "system",
            "content": (
                "Summarize a doctor-patient meeting faithfully. Extract only explicit patient instructions "
                    "given by the clinician. If the clinician asks the patient to call, schedule, take or stop "
                    "medicine, monitor something, or follow up, include that action in instructions. Do not include "
                    "information-only statements or actions assigned to someone else. Never invent diagnoses, advice, "
                    "or instructions. Reply only as JSON with keys summary (string) and instructions (array of strings)."
            ),
        },
            {
                "role": "user",
                "content": "Example transcript: The clinician says, 'Please call the clinic next Tuesday to schedule a follow-up.'",
            },
            {
                "role": "assistant",
                "content": '{"summary":"A follow-up was discussed.","instructions":["Call the clinic next Tuesday to schedule a follow-up."]}',
            },
        {
            "role": "user",
            "content": (
                "Create a concise, plain-language summary and list any explicit instructions the patient was given. "
                "If none are explicit, return an empty instructions array. Transcript:\n"
                f"{transcript[:24000]}"
            ),
        },
    ]
    prompt = summary_tokenizer.apply_chat_template(
        messages,
        tokenize=False,
        add_generation_prompt=True,
    )
    inputs = summary_tokenizer(prompt, return_tensors="pt").to(summary_model.device)
    with torch.inference_mode():
        output = summary_model.generate(
            **inputs,
            max_new_tokens=700,
            do_sample=False,
            pad_token_id=summary_tokenizer.eos_token_id,
        )
    new_tokens = output[0, inputs["input_ids"].shape[1] :]
    return parse_summary(summary_tokenizer.decode(new_tokens, skip_special_tokens=True))


def run_asr(audio: bytes, mime_type: str) -> dict[str, str]:
    suffix = {
        "audio/flac": ".flac",
        "audio/mp4": ".mp4",
        "audio/mpeg": ".mp3",
        "audio/ogg": ".ogg",
        "audio/wav": ".wav",
        "audio/x-m4a": ".m4a",
        "audio/x-wav": ".wav",
        "audio/webm": ".webm",
    }.get(mime_type, ".audio")
    with tempfile.TemporaryDirectory(prefix="carelog-audio-") as temp_dir:
        audio_path = Path(temp_dir) / f"recording{suffix}"
        audio_path.write_bytes(audio)
        decoded = subprocess.run(
            [
                imageio_ffmpeg.get_ffmpeg_exe(),
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(audio_path),
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "f32le",
                "-acodec",
                "pcm_f32le",
                "pipe:1",
            ],
            capture_output=True,
            check=True,
        )
    waveform = np.frombuffer(decoded.stdout, dtype=np.float32).copy()
    if waveform.size == 0:
        raise ValueError("Audio decoding returned no samples.")
    return asr_pipeline(
        {"array": waveform, "sampling_rate": 16000},
        chunk_length_s=30,
        stride_length_s=(5, 5),
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global asr_pipeline, summary_model, summary_tokenizer

    device = select_device()
    model_kwargs = {"torch_dtype": torch.float16} if device != "cpu" else {}
    asr_pipeline = pipeline(
        "automatic-speech-recognition",
        model=ASR_MODEL,
        device=device,
        model_kwargs=model_kwargs,
    )
    summary_tokenizer = AutoTokenizer.from_pretrained(SUMMARY_MODEL)
    summary_model = AutoModelForCausalLM.from_pretrained(
        SUMMARY_MODEL,
        low_cpu_mem_usage=True,
        **model_kwargs,
    )
    summary_model.to(device)
    summary_model.eval()
    print(f"Transformers models ready on {device}: ASR={ASR_MODEL}, summary={SUMMARY_MODEL}")
    yield


app = FastAPI(title="Carelog local Transformers", lifespan=lifespan)


class SummaryRequest(BaseModel):
    transcript: str = Field(min_length=1, max_length=24000)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ready", "asr_model": ASR_MODEL, "summary_model": SUMMARY_MODEL}


@app.post("/transcribe")
async def transcribe(request: Request) -> dict[str, str]:
    audio = await request.body()
    if not audio:
        raise HTTPException(status_code=400, detail="Audio file is empty.")
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio must be 25 MB or smaller.")
    mime_type = request.headers.get("x-audio-mime-type", "application/octet-stream")
    try:
        async with inference_lock:
            result = await run_in_threadpool(run_asr, audio, mime_type)
    except Exception as error:
        raise HTTPException(status_code=502, detail="Local speech recognition failed.") from error
    text = result.get("text", "").strip()
    if not text:
        raise HTTPException(status_code=502, detail="The speech model returned an empty transcript.")
    return {"text": text}


@app.post("/summarize")
async def summarize(request: SummaryRequest) -> dict[str, Any]:
    try:
        async with inference_lock:
            return await run_in_threadpool(generate_summary, request.transcript)
    except ValueError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=502, detail="Local meeting summarization failed.") from error


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("TRANSFORMERS_PORT", "8000")))
