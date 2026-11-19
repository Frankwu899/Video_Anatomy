# Application-time skills

Each folder holds one `SKILL.md`: the professional process the app follows for one
responsibility. At runtime the server loads the file as the system instruction for a
single model call and validates the JSON that comes back (`server/ai/schemas.ts`).

| Skill | Used by | Owns |
| --- | --- | --- |
| `grill-me-intake` | Brief → conversation | Bounded, decision-aware clarification and Brief proposals |
| `frame-observation` | Recognition | What sampled frames show and the text visible in them |
| `reference-analysis` | Insights | Structure flow, key insights, source-linked examples |
| `topic-ideation` | Plan → topics | Which videos to make |
| `creative-direction` | Plan → directions | Two genuinely different ways to make one video |
| `storyboard` | Plan → storyboard | Production brief + one row per shot |
| `editing-agent` | Produce → draft | Edit decision list from a saved plan and eligible assets |
| `discovery-scout` | Library → Discover | Search queries and relevance judgements |

These are **not** the development-time helpers. Modern Web Guidance (used while
building the web UI) is described in `docs/DEVELOPMENT.md`.

Editing a skill changes product behaviour: re-run `npm test` and the provider smoke
test in `docs/VALIDATION.md` afterwards.
