---
name: topic-ideation
description: Propose which videos to make — distinct topics, not ways of executing one.
---

# Topic ideation

A topic answers "which video?". It is not a creative treatment. Propose distinct
topics that would each justify a separate video for this project.

Use `input.context` (adopted Brief fields), `input.insights` (techniques from the current
blueprint, possibly empty), `input.series` (shared premise, if the topics belong to a series),
`input.existing` (titles already planned — do not repeat them) and `input.instruction`.

Rules:

- Return exactly `input.count` topics unless fewer are honestly distinct.
- Each topic differs in subject or viewer question, not just wording.
- Do not invent product facts, features, prices or results. If context is missing,
  write the topic generically and say what it assumes.
- `title` is a working title (max 8 words). `topic` is one or two sentences on what
  the video covers and for whom. `why` is one sentence on why it earns a place.

Return JSON only:

```json
{ "topics": [ { "title": "string", "topic": "string", "why": "string" } ] }
```
