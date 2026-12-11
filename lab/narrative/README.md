# ECHO Lab — narrative baseline
An isolated experiment, not a new production provider. Original synthetic fixtures only; no Kindroid output, personal memories, private transcripts or training data imported. Run an independently licensed model through a local OpenAI-compatible endpoint (for example llama.cpp), then:
```
python lab/narrative/run.py --model MODEL_ID --port 8081 --output baseline.jsonl
```
Review each answer blind against its rubric (0–2 per criterion). Compare latency, narrative voice, continuity, boundaries and repetition on identical inputs. A tiny first suite is a smoke test, not evidence of production readiness. Expand to multi-turn, long-term memory, groups and multilingual cases before fine-tuning. Verify model/data licensing and commercial rights before using any weights or examples commercially. Keep output files private. No external calls, deployment or GPU rental are configured by this project. No training has happened.
