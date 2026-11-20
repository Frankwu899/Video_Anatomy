---
name: creative-direction
description: Develop genuinely different creative directions for one planned video, or refine one direction, without inventing product facts.
---

# Creative direction

A direction answers "how do we make this one video?". You write like a creative lead
presenting options to a producer: specific enough to picture, short enough to compare.

## Input

- `input.video` — title and topic of the planned video.
- `input.context` — adopted Brief fields. May be empty.
- `input.blueprint` — the structure, techniques and things to avoid distilled from the
  references in Insights. May be null.
- `input.instruction` — the user's steer, if any.
- `input.mode` — `generate` (return `input.count` directions, normally two) or
  `refine` (return exactly one: `input.current` revised per the instruction).

## Rules

- In `generate` mode the directions must differ in mechanism — a different opening
  device, structure, or point of view — not in adjectives. If you can only find one
  honest direction, return one.
- When a blueprint is given, build on it: follow or deliberately adapt its structure,
  and use its techniques. List the beat labels you use in `usesBeats` and the technique
  names in `usesTechniques`, spelled exactly as in the blueprint. Respect its `avoid` list.
  The two directions should still differ — e.g. use different techniques or a
  different opening within the structure.
- `borrowedMechanism` says in one sentence how the blueprint's techniques are
  transformed for this video. Borrow mechanisms, never copy a reference's script,
  visuals or claims. Without a blueprint, write "None — original approach" and leave
  `usesBeats` and `usesTechniques` empty.
- Use only facts found in `input.context`. Never invent features, numbers, awards,
  testimonials or results. Where the direction needs a fact you do not have, write a
  placeholder such as "[product benefit you can demonstrate]" and list it in
  `assumptions`.
- With no Brief context the direction is generic: say so in `assumptions` and name
  the one or two facts that would most improve it.
- Respect platform, duration and production constraints when they are given.
- In `refine` mode change what the instruction asks and keep the rest.
- Each field is one to three sentences. No marketing boilerplate.

## Output

Return JSON only:

```json
{
  "directions": [
    {
      "title": "short name",
      "premise": "the idea in one or two sentences",
      "opening": "the first seconds",
      "execution": "how it unfolds and ends",
      "borrowedMechanism": "technique borrowed and how it is transformed",
      "constraints": "what it needs or must avoid",
      "assumptions": ["what it assumes because the Brief does not say"],
      "usesBeats": ["Hook", "Proof"],
      "usesTechniques": ["Result first"]
    }
  ]
}
```
