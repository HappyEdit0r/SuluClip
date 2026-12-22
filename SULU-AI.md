# SULU AI Engine

SuluClip's own AI. It runs on your computer. No key, no account, no cost.

## What is downloaded

| What | Size | Licence | From |
|---|---|---|---|
| llama.cpp b13024 (runs the model) | 39 MB | MIT | github.com/ggml-org/llama.cpp |
| Fast: Qwen 3.5 2B, Q4_K_M | 1.3 GB | Apache 2.0 | huggingface.co/unsloth/Qwen3.5-2B-GGUF |
| Balanced: Qwen 3.5 4B, Q4_K_M | 2.7 GB | Apache 2.0 | huggingface.co/unsloth/Qwen3.5-4B-GGUF |
| Quality: Qwen 3.5 9B, Q4_K_M | 5.7 GB | Apache 2.0 | huggingface.co/unsloth/Qwen3.5-9B-GGUF |

Only the mode you choose is downloaded. Every file is checked against a SHA-256 fingerprint written in `studio/engine.py`, and
thrown away when it doesn't match. Speech models are separate: 188 MB each for Punjabi, Hindi and Urdu, 480 MB for English.

Qwen 2.5 3B isn't used: its licence (Qwen Research License) allows non-commercial use only. Qwen 3.5 may be used for a channel that earns money.

## The four files

- `Setup-SuluAI.bat` looks at what your computer has, downloads what is missing and tries the engine out. Safe to run again. `Setup-SuluAI.bat fast` chooses another mode.
- `Start-SuluAI.bat` opens SuluClip in the background with the engine started.
- `Stop-SuluAI.bat` stops the engine, so its memory is free. It starts by itself when a video needs it.
- `Repair-SuluAI.bat` reads every file again and downloads the broken ones anew.

## Good to know

- The score of a clip is the AI's estimate of how well it could do. It isn't a promise of views.
- The engine starts when a video needs it, and stops after 8 minutes with nothing to do (`SULUCLIP_ENGINE_IDLE_MINUTES`).
- Setup measures the graphics card against the processor and uses the faster one that answers right.
- With Local only on, SuluClip still uses the internet for what you ask of it: getting a video from a link, posting clips, and looking for updates.
- Everything is in `data/engine` inside SuluClip's folder. Deleting that folder removes the engine and nothing else.
