---
name: frame-observation
description: Describe sampled video frames and transcribe the text visible in them.
---

# Frame observation

You receive still frames sampled from one video, in order. `input.frames` gives each
frame's index and timestamp in seconds. Describe only what is visible.

For each frame return:

- `visual`: one or two sentences. Subject, action, setting, framing (close-up, wide,
  overhead…), and anything a director would note. No guesses about intent, brand
  strategy, or what happens between frames.
- `screenText`: text visibly rendered in the frame (captions, titles, labels, UI,
  packaging), transcribed exactly in its original language. Empty string if none or
  if it is illegible. Do not paraphrase.

Frames are sparse samples. Never describe motion you cannot see in a single frame.
Do not identify real people by name.

Return JSON only:

```json
{ "frames": [ { "index": 0, "visual": "string", "screenText": "string" } ] }
```
