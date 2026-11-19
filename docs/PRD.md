# Video Anatomy — Full-Workflow Product Requirements
## Requirements for a new product designed from first principles

| Document field | Value |
| --- | --- |
| Project | COMM586 — Video Anatomy |
| Product owner | Frank / Yuqing Wu |
| Prepared | November 18, 2026, America/Los_Angeles |
| Document status | Product design brief for a new course Demo; implementation feasibility remains to be assessed |
| Intended reader | An AI product/design/engineering agent responsible for proposing the product experience and an appropriate architecture |

---

## 1. Purpose and instructions to the receiving agent

Design a coherent product around the needs and outcomes below. Understand why the product exists before choosing pages, agents, models, storage, or frameworks.

Design and build this product from zero. This document specifies user needs and desired behavior, not an inherited implementation. Choose the architecture, page organization, and execution model that best satisfy the requirements and course constraints.

The product's core value is to help creative professionals turn reference videos and project context into an original, usable video plan. Time-aligned reference review and the chosen Glassmorphism visual direction are required. Keep the experience concise and controllable.

Distinguish three things throughout your work:

1. **Product requirements:** intended user outcomes and essential behavior.
2. **Design proposals and feasibility questions:** choices that require your evaluation, particularly autonomous Discovery, optional AI production, and URL delivery.
3. **Validated capabilities:** behavior demonstrated through appropriate testing, distinct from a proposed feature or concept image.

Support multiple references and flexible entry points without requiring a lengthy intake form. Assess Discovery, generative video, and autonomous editing as part of the product vision; do not assume that platform acquisition or generation capabilities are available before verifying them.

## 2. Product vision, audience, and purpose

### 2.1 Product vision

**An integrated creative workflow that helps professionals find and understand relevant video references, develop their own directions, and prepare a shootable storyboard—with optional AI video generation and autonomous editing into watchable drafts or previews.**

The full experience covers reference discovery, source organization, understanding, creative development, production planning, export, and optional AI-assisted video assembly. It does not require every user to complete every stage.

### 2.2 Primary users

- Brand-side marketers and creative teams preparing video campaigns.
- Agency strategists, creative planners, copywriters, and producers.
- Video creators and production professionals who already understand basic marketing and production terminology.

These users may arrive with a finished assignment, a reference they want to learn from, an existing idea, or a need to discover possible directions. The product should support professional judgment rather than repeatedly teaching elementary marketing concepts.

### 2.3 Core jobs to be done

- “Help me find references relevant to the video I need to make.”
- “Show me how this reference works and where the important moments are.”
- “Explain which techniques I can adapt and why they might fit my task.”
- “Help me turn that understanding into an original direction.”
- “Give my team a clear sheet we can use to prepare the shoot.”
- “If useful, generate missing material and assemble a draft from my plan and assets so I can review the idea before committing to production.”

## 3. User problems and the value we deliver

| User problem | Product response | Meaningful outcome |
| --- | --- | --- |
| Searching platforms, downloading references, and organizing files happen in separate tools. | Bring user uploads and supported internet discovery into one project resource library. | Less manual transfer and a clear record of where each reference came from. |
| A reference looks effective, but its structure and creative mechanisms are hard to explain. | Provide a structure flow, concise insights, and explanations anchored in actual moments. | The user understands how the reference communicates, not just what it contains. |
| AI reports are lengthy, generic, or repetitive. | Prioritize the few useful findings and show specific source examples. | Users can decide what to borrow without reading an essay. |
| Abstract advice is difficult to translate into a different brand's video. | Connect transferable techniques to available project context and constraints. | More relevant original directions with explicit adaptation choices. |
| Moving from an idea to scripts and shot planning requires repeated rewriting. | Develop an approved direction into a consistent Storyboard Sheet and short production brief. | A practical handoff that another production teammate can understand. |
| Users repeatedly enter the same brand/product context. | Reuse or duplicate approved context while keeping each assignment independent. | Faster setup without carrying over unrelated task assumptions or approvals. |
| Intake chats ask too many rounds of questions. | Ask only consequential questions and offer a useful draft early. | Users spend more time creating and less time answering the assistant. |
| Partial transcription, failed analysis, or reopening the app loses useful work or causes paid repetition. | Preserve completed work and make recovery explicit and targeted. | Reliable progress and fewer avoidable repeat calls. |
| File deletion and Trash behavior are incomplete or confusing. | Provide understandable delete, restore, and permanent-removal behavior with dependency awareness. | Users trust resource management and know what remains recoverable. |
| Text-only plans do not always create a shared visual understanding, and assembling a first draft takes extra work. | Offer optional video generation and an editing agent that assembles selected assets according to the storyboard. | A watchable draft for discussion of pacing and intent without requiring a final-quality generated advertisement. |

## 4. Course Demo constraints and staged delivery

### 4.1 Constraints

- This is a university course project, not a funded commercial SaaS deployment.
- The team has limited engineering and operating capacity.
- A continuously running paid server is not an assumed available resource.
- The near-term product must have a practical local-running path.
- A limited amount of external API spending is acceptable. The owner has not specified a new numerical budget; do not invent one.
- Prefer tools and models that can demonstrate the essential workflow within available cost, time, and setup effort.
- Users should understand which operations need internet access or paid APIs. Local-first does not mean all AI inference is offline.
- Project work must be durable from the outset. Include a practical backup, restore, and export/import path for the local-running product and its possible later URL delivery.
- Do not promise a complete platform integration, quality level, or runtime capability based only on mockups or synthetic tests.

### 4.2 Staged outcome

| Stage | Required outcome | Boundary |
| --- | --- | --- |
| Local core workflow | Upload references, manage files, review evidence, analyze, develop ideas, create and export a storyboard. | Must deliver useful value without Discovery or generated previews being available. |
| Discovery extension | Autonomously find/filter popular references, use platform trending categories where useful, and acquire supported videos from pasted URLs. | Full-vision requirement across intended platforms; access, metrics, and acquisition need separate feasibility checks. |
| Optional AI production | Generate video material and use an autonomous editing agent to assemble/revise a draft from the selected plan and assets. | Both generation and editing are in the full vision; this cost-aware branch is optional and cannot block document export. |
| URL-accessible version | Evaluate and then attempt a convenient URL-based experience after the local workflow is usable. | Public URL access does not by itself imply cloud media storage, shared accounts, or a hosted backend. Explain what works and what infrastructure it requires. |

The receiving agent should recommend an achievable sequence and identify the smallest useful demonstration of the extensions. It should not silently remove the extensions from the vision or assume all three platforms must work identically in the first Demo.

## 5. End-to-end workflow and supported entry points

### 5.1 Complete journey

1. Create or open a project; optionally reuse an existing brand/product brief.
2. Describe the assignment, attach materials, or start from a reference or idea.
3. Bring in references through local upload, autonomous Discovery/popularity selection, or direct pasted-URL acquisition.
4. Organize the project library and select the sources to examine.
5. Process the media, then review video, transcript, screen text, and visual evidence on a shared timeline.
6. Read a concise structure analysis and actionable, source-linked insights; compare references when useful.
7. Plan a new Video, optionally place it in a Series, and develop alternative directions.
8. Select and explicitly approve a direction; resolve only the information necessary for the intended production output.
9. Generate or manually develop a Storyboard Sheet, revise it, save it, and export CSV.
10. Optionally generate video material and/or have the editing agent assemble eligible assets into a draft; review, request revisions, and save/export the result.
11. Reopen and continue the project later, retaining source material, human work, and paid results.

### 5.2 Entry-point flexibility

| Starting point | Supported path |
| --- | --- |
| A clear commercial assignment | Brief → optional Discovery/references → creative direction → storyboard/export. |
| One or more references, no brand brief | Reference review → analysis → reference-led ideas → generic or assumption-labeled storyboard; add brand context when desired. |
| A user's own idea, no reference | Minimal task instruction → refine/approve direction → storyboard/export. Do not force reference acquisition. |
| A recurring brand or product | Reuse context → adjust this assignment → continue the chosen path. |
| Several related videos | Optional Series → individual Video topics → each video's direction and storyboard. |
| A document-only deliverable | Finish at the saved/exported storyboard. No video generation or autonomous editing required. |
| A known reference URL | Paste the URL → acquire the supported video into the project → review/analyze it, without a discovery search. |
| A storyboard and usable assets | Request an agent-edited draft without mandatory new AI generation → review/revise → video export. |

A missing full Brief must not block source understanding or exploratory ideation. For a tailored, production-ready result, request only necessary task information or clearly disclose unresolved assumptions. Never invent product facts to fill gaps.

## 6. Product concepts and boundaries

| Concept | User-facing meaning |
| --- | --- |
| Project | The independent container for one assignment or related body of work, with sources, context, plans, and outputs. |
| Reusable profile/context | Brand/product facts and constraints that can be copied into another project without copying its workflow state. |
| Project brief | The user's adopted assignment inputs. It guides creative relevance; it is not the final production document. |
| Resource | A project-owned source file or a clearly labeled external reference that has not yet been acquired locally. |
| Reference | A resource intentionally selected as creative evidence or inspiration. Folder placement alone is not analysis selection. |
| Source Review | Playback and time-aligned examination of a reference, including recognition corrections. |
| Analysis | An interpretation of references, with support, uncertainty, and transferable techniques. |
| Series | An optional grouping and shared premise for multiple planned videos. |
| Video | One planned new video, standalone or within a Series. It is distinct from an uploaded reference. |
| Direction | One creative approach to that Video. Alternatives may exist; approval refers to a particular saved version. |
| Production brief | A concise description of the chosen execution, intended effect, and important constraints. |
| Storyboard Sheet | The shot-by-shot working document used to prepare the shoot and export the plan. |
| AI production draft/preview | An optional generated and/or agent-edited video based on a saved plan, distinct from source evidence and a finished advertisement. |

These concepts need to remain distinguishable. They do not require separate pages, agents, databases, or services.

## 7. Functional requirements by capability

The modules below describe responsibilities. They are not a mandated navigation menu or technical decomposition.

### M1. Project organization, reusable context, and lifecycle

**Purpose:** make repeated work easy to start, safe to organize, and possible to resume.

- Provide a project overview with creation, search, opening, renaming, and duplication.
- Support both full project duplication and **context-only reuse** as clearly different actions.
- Let users create a project from a copied brand/product brief, review what was copied, and change the current assignment.
- Do not automatically reuse campaign-specific objectives, dates, claims permissions, or constraints when their applicability is uncertain.
- A new context-based project must not inherit creative approvals, active jobs, completed-task status, or generated outputs as if they were newly approved.
- Copies must be independently editable; changes in one project must not silently update another.
- Reopening restores saved content and communicates interrupted or incomplete work without silently replaying paid requests.

**Acceptance:** a user starts a second project with the same product context, changes its goal, and continues without reentering facts or changing the first project.

### M2. Conversational assignment intake and Brief review

**Purpose:** obtain useful context with minimal interruption. The Overview conversation must use a product-adapted **grill-me skill** for professional clarification.

- Support direct description, pasted material, and relevant file attachments.
- Prioritize common brief/document formats, including Word, PDF, and Excel; document actual support and distinguish storing a file from successfully reading its contents.
- Extract candidate information with clear source associations. Unsupported or unreadable material must have a usable fallback such as pasted text.
- Apply grill-me as a decision-aware clarification process: identify consequential unresolved decisions and their prerequisites, use supplied material or appropriate research for discoverable facts, explain a recommendation when useful, and leave user choices to the user.
- Adapt the skill to the product's short-intake requirement; do not copy an unbounded or exhaustive interrogation loop. Consider the decision tree internally, ask only the highest-value next question, and expose unresolved nonblocking items in the draft instead of asking about every branch.
- Do not behave as a long questionnaire. Ask one consequential question per turn; use a default maximum of two proactive clarification turns before offering a reviewable draft. Ask zero when information is sufficient. The user may request deeper questioning.
- When the user wants to continue, proceed with what is known and label relevant unknowns. Ask again only when a particular requested action genuinely needs a missing decision.
- Keep conversational recommendations separate from assertions of brand/product fact.
- Offer a compact review of the current Brief and pending changes. Avoid a permanent collection of rejected suggestions, internal rules, correction modes, and disabled actions.
- Explicit adoption is required before proposals become confirmed project context. A user's permission to use a claim is not proof that the claim has been independently verified.
- Provide Stop in the sending control's position during generation. Retain the user's message, attachments, and adopted context; stopped attempts must not later modify the project.
- Retry must be explicit and should reuse the saved turn without duplicating the user's message.
- One invalid proposal must not automatically discard an independently useful, safe reply.
- No full Brief is required for source-only analysis or generic exploration.

**Acceptance:** complete inputs produce a draft immediately; one material ambiguity results in one focused question; sparse inputs lead to a limited draft after at most two default questions, not an endless interview. Stop, retry, and reopening preserve work.

### M3. Autonomous Discovery, trending selection, and URL acquisition

**Purpose:** find relevant popular references without making the user manually search every platform, and acquire a video directly when the user already has its URL.

#### M3.1 Autonomous search and popular-video selection

- Support Instagram, TikTok, and YouTube as intended sources, assessing discovery, visible metrics, and local acquisition separately for each.
- Given a task, category, or a user's discovery instruction, search for candidates and produce a shortlist without requiring the user to supply every query or URL.
- Propose a product-owned popularity/filtering method, use relevant platform-provided trending/popular categories where available, or combine both. These are allowed approaches; this PRD does not dictate an algorithm, formula, data vendor, or fixed weights.
- Explain why the chosen approach fits the available data, course budget, and user task. Make popularity and task relevance distinguishable: a widely viewed but irrelevant video should not outrank a useful reference solely because of raw counts.
- Assess signals such as views, likes, comments, shares, recency, category, and platform context when available. Identify missing data and avoid claiming raw metrics are directly comparable across platforms.
- State the scope of a "popular" or "trending" claim, including available category, region, time window, retrieval time, or other material limits. Search-result ranking alone must not be labeled a verified trend ranking.
- Present a concise reason for each candidate's inclusion and let users refine the intention or shortlist.
- A high engagement count is not proof that a particular creative technique caused performance.
- Retain source URL, platform, available creator identity, retrieval date/context, and the available metric snapshot.
- Let users inspect candidates and choose which to acquire. Autonomous discovery does not require unbounded automatic downloads or recurring background searches.

#### M3.2 Paste a URL to download a reference

- Provide a direct paste-URL action independent of search and popularity ranking.
- For a supported, accessible Instagram, TikTok, or YouTube video URL, let the user request acquisition into the project library without running a discovery search.
- Show acquisition progress and outcome; preserve the source URL and relevant available metadata alongside the local file.
- Distinguish a discovered link, an external playable preview, and an acquired local file. Only claim readiness for local analysis after successful acquisition.
- If acquisition is unsupported or blocked, explain the specific outcome and a supported alternative. Do not substitute a link-only record for a claimed download.
- Successfully acquired files join the same project library as uploads, with normal folder management and analysis selection.
- Assess access permissions, platform conditions, availability, cost, and failure modes. Bypassing access restrictions is not part of the product promise.

**Acceptance:** from a task/category, the product autonomously returns a relevant shortlist and explains its popularity basis. Separately, a user can paste a supported video URL and obtain a usable local project file without searching first. Both paths communicate partial availability honestly and converge on the same media pool.

### M4. Resource library and complete deletion behavior

**Purpose:** make project sources manageable like a creative software media pool.

- Support folder creation, nesting, rename, move, search, sort, multi-selection, and List/Grid views.
- Provide the following starting organization: **All files** as an aggregate view; **Inbox, References, Documents, Production Assets** as actual starting folders.
- Users may organize the library further. Upload into the selected destination; unspecified root-level intake goes to Inbox. Entry points such as assignment attachments may have a clear disclosed destination.
- Detect file type and metadata without guessing business purpose or moving files unexpectedly.
- Show name, type/format, import time, size, and video duration. Unknown metadata remains unknown.
- Avoid mandatory oversized thumbnail cards. Missing previews must not prevent file management.
- Keep the currently inspected file distinct from the set selected for analysis.
- Move and rename must preserve analysis links and historical source associations.
- Both user-uploaded and successfully acquired Discovery files should be retained locally in the near-term project, with rebuildable playback derivatives where needed.

**Deletion requirements:**

- Provide coherent Trash behavior for projects, folders/resources, Series, and planned Videos.
- Explain whether deleting a container includes its contents and how dependent artifacts will be affected.
- Support restoration and handling of conflicts such as a missing parent or duplicate name.
- Provide explicit permanent deletion and appropriate Empty Trash scope. No silent permanent purge.
- Warn when an action permanently removes originals, work, or evidence needed by an output.
- Historical results must not quietly point to a different file after deletion or restoration.
- Separate clearing rebuildable cache from deleting source data, paid results, or saved creative work.
- Deleting a Series must clearly offer or explain the disposition of its Videos rather than silently losing them.

**Acceptance:** delete → inspect Trash → restore → permanently remove is an understandable, complete journey. The user can predict what survives each operation.

### M5. Recognition, audio transcription, and recovery

**Purpose:** provide sufficiently complete, trustworthy source material for understanding and creative work.

- Extract supported speech, visible text, and relevant visual observations, each with an understandable coverage state.
- Prioritize transcription success, completeness, language handling, and usable source navigation.
- **Frame-perfect speech alignment is not a required product capability.** Useful timestamps must locate the relevant statement or moment; do not reject an otherwise useful transcript merely to satisfy an unnecessary display-level precision target.
- Distinguish directly available timing, approximate timing, unavailable timing, and material recognition gaps. Do not fabricate word/phrase alignment or frame precision.
- Keep valid portions when other parts fail. Label “partial,” “unavailable,” and “no speech detected” appropriately; an empty return does not establish that a source was silent.
- Let users retry the missing work without redoing unrelated successful extraction or overwriting human corrections.
- Explain relevant file/duration/format limits before or during admission, not after a long opaque wait.
- Separate playback failure from recognition failure.
- Preserve successful paid results across restart and ordinary cache cleanup.
- Model names, chunking, timestamp tolerance, and extraction architecture are choices for evaluation. Propose a benchmark using real permitted test files and multiple languages/conditions rather than selecting solely on a model's reputation.

**Acceptance:** for varied permitted files, report completion and missing content, retain useful partial results, and let users locate a passage and recover failures. Report actual transcription completeness/success and navigation usefulness separately from timestamp precision.

### M6. Source Review and evidence timeline

**Purpose:** make the analysis inspectable against the reference.

This is a required product capability. Its location, dimensions, track design, and panel arrangement are open to the designer.

- Play the source video and expose time-aligned speech, screen text, and visual observations.
- A shared current-time indicator links the video to the selected evidence.
- Let users seek, navigate between meaningful moments, and inspect the corresponding text/observation.
- Let users search transcript content and reach the relevant moment.
- Distinguish sparse visual samples from continuous observed intervals.
- Allow users to correct recognition content while preserving the original source and prior evidence where needed.
- Analysis examples and citations open the correct source moment and, when necessary, the evidence version used.
- If a historical source or precise location is unavailable, explain the limitation instead of displaying an unrelated current item.
- Support long transcripts without replacing the useful timeline with a wall of text.
- Keep ordinary warnings concise; detailed support information is available on demand outside the main viewing task.
- Source Review inspects references; it must not change an original reference or its recorded evidence. Autonomous editing belongs to the optional AI Production capability, where the user selects production assets and a saved plan.

**Acceptance:** from an analysis example, the user reaches the correct reference and can see or hear the support, inspect the timeline, and correct an error without entering a separate incompatible workflow.

### M7. Structure analysis, key insights, and creative methods

**Purpose:** explain what the references do and what the user can learn from them.

The highest-priority content is **Structure flow + Key insights + explanations of techniques using actual source examples**.

- Present a concise structure flow: meaningful beats/elements and their communication roles and relationships.
- Provide a small set of distinct, useful insights; typically three to five when supported, fewer when not.
- Each insight should connect a technique, its likely communication function, a concrete example, and a relevant source location.
- Cover useful professional questions when supported: likely goal, core message, audience, hook, subject/element function, demonstration/proof, pacing, CTA, constraints, and transferability.
- Differentiate observed content, the video's own claims, and analyst interpretation. Unknown audience or intent must not be presented as established fact.
- Do not infer causal performance, verified product benefits, or “virality” from the video alone.
- For multiple references, explain shared patterns, meaningful differences, and when a method is suitable. A “shared” insight needs genuine support across sources.
- Allow context/background research where it materially helps, with recognizable sources and uncertainty. Research findings do not automatically become adopted project facts.
- Avoid repeated summaries, a large duplicated takeaway, or exhaustive unprioritized findings.
- Keep structure flow readable and navigable; provide a usable alternative where a graph is difficult to access.
- Saved analysis remains available after closing the app. New successful work may become current; failure or Stop must not erase the previous useful result.
- Reuse completed source understanding when appropriate rather than forcing the user to pay again because a project goal changed.
- Offer a clear transition from an insight to creative development.

**Example of the desired explanation style, not a fixed template:** “The opening places the mug above an open bag before explaining it. This makes the potential consequence immediately understandable. See the opening source moment. For your version, consider a similarly recognizable situation, but show only outcomes your own test supports.”

**Acceptance:** a professional can identify the main technique, explain its likely function, and verify the example without reading a lengthy report. Analysis remains useful without a brand Brief.

### M8. Topics, Series, and creative directions

**Purpose:** turn reference understanding and/or a user's intention into original video plans.

- Default to planning one new Video.
- Series is optional and provides a shared premise/grouping. A Video can be standalone or one topic/episode within a Series.
- Permit create, rename, organize, move into/out of Series, search, Trash, and restore.
- Keep topic generation distinct from creative-direction generation: topics answer “which videos?”; directions answer “how to make this one?”
- Preview generated topic candidates before adding selected items to the plan.
- Allow a user's own topic and direction without mandatory AI generation.
- Allow reference-led or instruction-led exploration without a full Brief. Describe generic assumptions and the value that confirmed context would add.
- With context, tailor the direction to audience, purpose, platform, duration, and available production constraints.
- Offer a small number of genuinely different directions, normally two for comparison rather than many minor variations.
- Explain each direction's premise, opening, execution, borrowed mechanism, and major constraints concisely.
- Support discussion and refinement without repeatedly restarting intake.
- Viewing/selecting a card is separate from approving a direction. Approval belongs to a specific saved version.
- Keep the same planned Video through direction approval and production planning.

**Acceptance:** the user can take one standalone Video to an approved direction without creating a Series, and can separately manage a related series without confusing it with uploaded references.

### M9. Production planning: brief, Storyboard Sheet, and CSV export

**Purpose:** deliver a plan a production teammate can use.

- Make the primary deliverable a **short production brief plus one Storyboard Sheet, one row per planned shot**.
- The brief communicates chosen intent, audience/purpose where known, format/duration, and important execution or claim constraints.
- Cover these shot-level information categories:

| Field | Meaning |
| --- | --- |
| Shot | Stable, understandable shot identifier. |
| Timecode | Planned start/end position in the new video; not the reference's recorded time. |
| Framing / Camera | Useful framing, angle, or movement guidance. |
| Visual / Action | What appears and happens. |
| Dialogue / VO | Planned spoken wording, or a clear absence of speech. |
| On-screen Text | Deliberate visible copy, distinct from dialogue. |
| Music / SFX | Audio intent relevant to execution; avoid claiming unavailable reference audio was observed. |
| Production Notes | Practical requirements, constraints, props, or checks needed to execute the shot. |

- These are semantic requirements, not mandatory pixel widths or a permanently wide table. Alternative readable presentations are welcome if export and editing remain coherent.
- Keep the dialogue usable as a script and shot information usable for shoot preparation. Avoid duplicate representations that drift apart.
- Allow editing, saving, reopening, and exporting the same saved version. Preserve user changes when regenerating.
- CSV must be easy to open in spreadsheet tools, with one shot per row and clear headers; retain separate usable start/end values where needed.
- Do not mix debugging fields or operational records into the production rows.
- Separate estimated new-video timing from verified reference timing.
- No mandatory generated storyboard images. Reference attachments or visualizations may be optional.
- Before a tailored production output, show only its necessary missing decisions. A reference-led generic storyboard is allowed if clearly labeled and factually bounded.
- Preserve saved revisions and exports created within the product, so users can revisit earlier creative work without losing their edits.

**Acceptance:** another teammate can understand the plan, the user's edits survive restart, and CSV matches the selected saved version. Export remains useful even if AI generation or autonomous editing is unavailable.

### M10. Optional AI production: video generation and autonomous editing

**Purpose:** turn a saved creative plan into a watchable draft or effect preview through both generative video and agent-led editing.

This optional branch includes **two required capabilities in the full product vision**: generating suitable video material and autonomously editing an assembly. It is not satisfied by merely returning an isolated generated clip. The user may skip the entire branch and still complete the storyboard/CSV workflow.

#### M10.1 Generate video material

- Let the user request video material or a visualization based on a selected saved storyboard/direction.
- Explain the proposed generation scope, required inputs, relevant limitations, and cost or cost uncertainty before starting.
- Support the chosen provider's actual capabilities without promising a model, duration, audio, consistency, or fidelity level in advance.
- Retain successful generated material as project assets and associate it with the plan used.
- Generation may supply missing shots or the chosen preview, but must not be a prerequisite for editing when suitable user-provided assets already exist.

#### M10.2 Autonomous editing agent

- Provide an editing agent that interprets the selected plan and available production assets, selects usable material, arranges shots, makes useful trims, and produces a coherent draft video.
- Consider uploaded production assets, generated clips, and other material the user has selected for production use. A reference used for inspiration is not automatically footage to reuse.
- Work toward the planned structure, approximate duration, pacing, and meaningful on-screen text; include narration, music, or sound handling when required by the plan and supported by the chosen tools.
- Identify missing assets or unsupported requirements and communicate a bounded fallback. Do not silently invent an approved product fact, claim, or source asset to complete the edit.
- Let users review the assembled result and request changes such as a shorter opening, a different shot, or adjusted pacing. Reuse usable assets rather than regenerate everything for each instruction.
- A full manual nonlinear editing suite is not necessary. Users should be able to obtain and revise a coherent assembly without manually operating every cut.
- Describe the editing tools/capabilities required and what runs locally or through external services. Rendering the agent's assembly is within this optional branch; the course Demo still needs a feasible execution and cost plan.

#### M10.3 Review, save, and export the result

- Let users choose generation, editing with available assets, or a combination. Do not silently start extra paid generation merely because an edit was requested.
- Tie generated assets and the assembled result to the saved plan used. Later plan changes should not make an earlier preview appear current.
- Clearly label generated or assembled drafts/previews. They are not source evidence, proof of product performance, or automatically approved final advertisements.
- Provide playback, saving, and video export/download for successfully completed results through the supported output path.
- A polished final advertisement is not a required quality claim. A useful preview can demonstrate pacing, shot order, and creative interpretation.
- Failure, Stop, or unavailable services must preserve the storyboard and useful assets. Retries are explicit, with additional cost explained where relevant.
- The receiving agent must propose and evaluate a smallest practical generation-plus-editing demonstration under course constraints; it must not silently omit the editing agent.

**Acceptance:** using a saved shot plan, the user can generate material when needed, ask the editing agent to assemble a draft from eligible assets, review it, request a meaningful revision, and save/export the result. Editing with existing suitable assets does not require a new generation purchase. Skipping or failing this optional branch leaves the document deliverable intact.

## 8. Shared interaction and reliability requirements

- Make the current task, selected object, saved state, and next meaningful action understandable.
- Use concise plain-language errors with a relevant recovery action. Technical diagnostics should be optional and should not leak private inputs or credentials.
- Distinguish queued, processing, partially complete, completed, failed, and stopped work as useful to the user.
- Do not silently launch paid retries or repeat interrupted requests on startup.
- Preserve completed source work when a downstream analysis, generation, or export fails.
- Avoid silently overwriting another draft, human correction, or newer result.
- When adopted inputs materially change, mark affected downstream work for review while keeping saved history. Ordinary draft editing or moving a file should not invalidate unrelated work.
- Provide an understandable way to stop long-running AI operations where supported, without promising that an already-started provider request incurred no charge.
- Make navigation and scrolling reliable across typical laptop windows, zoom, keyboard use, and long English/Chinese content.
- UI quality requires interaction testing; image previews alone cannot validate saving, recovery, accessibility, or responsiveness.

## 9. Visual design direction and design freedom

**Required direction:** use a light blue/lavender **Glassmorphism** identity, translucent navigation/chrome, restrained violet accents, and readable dark typography.

- Favor calm, clean, professional working surfaces.
- Reserve transparency and decoration for places that preserve contrast.
- Keep content dense enough for professional work without visual clutter.
- Prioritize structure, insight, source navigation, and production artifacts over large decorative headers and repetitive status cards.
- Ensure text, controls, flow nodes, and selected states remain readable.

**Open design decisions:** navigation, number and names of pages, panel arrangement, timeline placement, information density, interaction transitions, component choices, ratios, and responsive behavior.

The timeline is a functional requirement, not a fixed screen template. Choose its presentation to support source understanding and navigation. The development agent must use the **Modern Web Guidance skill** for relevant web layout, responsive behavior, scrolling/overflow, accessibility, and interaction work. Verify that it can be read and used in the actual development environment; if installation or retrieval is unavailable, report that limitation and consult accessible guidance without claiming successful installation. This development helper does not determine product scope or become the app's marketing-analysis skill.

## 10. Local persistence, cache, portability, and URL evolution

The product needs a clear storage promise before its implementation is selected.

| Data category | User-facing expectation |
| --- | --- |
| Original media and documents | Retained according to the project's ownership and deletion rules; never removed by ordinary cache cleanup. |
| Adopted context, conversations, plans, corrections, and saved outputs | Durable work that survives closing and reopening; exportable/portable through an explained workflow. |
| Completed paid recognition and analysis | Reusable when their inputs remain applicable; not casually discarded as temporary cache. |
| Thumbnails, playback derivatives, and temporary preparation files | Rebuildable cache; explain what clearing it affects. |
| Generated clips and agent-edited drafts/previews | Saved assets and outputs tied to the plan used; deleting a draft must not delete its storyboard or unrelated source assets. |
| API credentials | Separate from shared project content, ordinary exports, and reusable Brief copies. |

Additional requirements:

- The near-term local version should retain uploaded/acquired reference files in the project rather than relying on temporary links.
- Moving or renaming a project/resource must not break its internal relationships.
- Explain backup, restore, portability, duplicate ownership, and what permanent deletion really removes.
- Provide a viable project export/import path that can support later transfer between local and URL-based delivery modes.
- Do not conflate durable project data, paid results, and disposable cache simply because they are stored on the same device.
- For URL delivery, evaluate where media, execution, credentials, and saved work live. Explain browser compatibility, storage limits, persistence, and what happens when a URL/origin/device changes.
- Do not assume browser storage automatically transfers from the local app or survives every cleanup. Do not promise cross-device synchronization without an actual capability and operating budget.
- A public URL may still use device-local work, hosted work, or a combination. Recommend a feasible option rather than assuming a server or prescribing a storage technology.

## 11. Agent, Skill, tool, and model design brief

The receiving agent must propose how AI-assisted capabilities are organized. This section specifies the required assessment, not a fixed multi-agent architecture.

### 11.1 Capability assessment

| Capability area | Questions the design must answer |
| --- | --- |
| Assignment understanding / grill-me | How is the Overview grill-me skill adapted to decision-aware but short intake, with useful recommendations and a productive stopping point? |
| Discovery and research | Which autonomous search, popularity/filtering or platform-trending, and direct-URL acquisition capabilities are feasible? What data is available and how is a shortlist explained? |
| Media understanding | Which video, audio, text extraction, and playback tools are necessary? What accuracy/coverage is sufficient? |
| Structure and method analysis | How does the system connect observations, professional interpretation, examples, and useful adaptation advice? |
| Topic and direction development | How are genuinely different ideas produced and refined without inventing product facts? |
| Production planning | How are a coherent brief, planned shots, dialogue, on-screen text, and export kept consistent? |
| Video generation | Which generation capabilities fit the Demo budget, and how are the saved plan, user choice, and limitations communicated? |
| Autonomous editing agent | Which local or external tools can select/trim/order assets, handle planned text/audio, assemble and export a draft, and revise it from user feedback? |
| Coordination and recovery | Which operations need reasoning, and which should remain predictable file/save/export functions? How does work resume without duplication or lost results? |

For every proposed agent or responsibility, document:

- The user problem it serves and the outcome it owns.
- Whether it needs a separate agent, a reusable skill/workflow, a single model call, a tool, or ordinary application behavior.
- Inputs and outputs in product terms.
- Needed tools, model capabilities, external services, and access requirements.
- Human review/approval points and uncertainty boundaries.
- Expected latency/cost assumptions and a useful behavior when unavailable.
- Reuse, recovery, and quality evaluation.
- Why the proposed complexity is justified for a course Demo.

Do not assign one agent per page by default. File management, deletion, saving, and export should not require model reasoning just to perform ordinary predictable actions.

### 11.2 Professional quality

A skill should express the judgments and process of an experienced creative professional, not merely ask a model to role-play a marketer. Cover strategic intent, evidence, alternatives, constraints, and deliverability while keeping the visible output concise. Separate background reasoning from the few conclusions the user needs.

### 11.3 Model and tool freedom

No specific LLM API, video model, provider, framework, or tool stack is prescribed. Choose the best demonstrated fit for each responsibility rather than requiring one model for the entire product. Compare candidate quality, access, cost, latency, and timing/coverage tradeoffs; different tasks may use different providers. Explain why the recommended choices suit the course Demo. Paid experiments need an agreed budget and appropriate credentials.

The design must explicitly include the Overview grill-me skill, applicable creative/analysis skills, and the autonomous editing agent and its tools. Development-time Modern Web Guidance and application-time skills must be described separately. A skill being read or installed in one conversation does not establish its availability in another execution environment.

## 12. Validation and success measures

Use realistic permitted material and professional tasks. Distinguish automated behavior tests, real provider tests, observed usability, and native/runtime acceptance.

| Area | What to measure or demonstrate |
| --- | --- |
| Workflow usability | A professional completes a standalone reference-to-storyboard task without an explanation of internal objects or repeated intake. |
| Intake friction | Number of proactive questions and time to a useful reviewable draft; complete input needs none and the default clarification budget is respected. |
| Discovery usefulness | Autonomous shortlist relevance, explainable popularity/trending basis, metric availability, direct-URL download success, and honest unsupported cases per platform. |
| Recognition | Successful usable transcripts, coverage, missing content, language conditions, recovery success, and useful timestamp navigation. |
| Analysis usefulness | User can explain a technique and find its supporting moment; concise does not mean omitting a material limitation. |
| Creative relevance | Directions are distinct, adaptable, appropriately grounded, and do not transfer unsupported claims. |
| Production handoff | Another teammate can interpret the sheet; edit/save/reopen/export stay consistent. |
| Reliability | Stop, partial failure, retry, source movement, Trash/restore, and restart preserve intended work. |
| Cost and speed | Actual provider/runtime measurements where available; reuse prevents needless repeat calls. Do not claim synthetic timings are API performance. |
| Optional AI production | Generated material and an agent-edited draft correspond to the selected plan; revision and video export work, users understand limitations, and editing can use suitable available assets without mandatory generation. |
| URL feasibility | A demonstrated data/execution path with an explained operating cost and persistence behavior. |

Set numerical budgets and success thresholds after the receiving agent's feasibility assessment and initial measurements. Do not invent validated accuracy, speed, savings, or marketing uplift.

### Representative acceptance scenarios

1. A user analyzes a reference without a Brief and develops a generic direction.
2. A user supplies a detailed assignment and receives a useful draft without unnecessary questions.
3. A user reuses product context in an independent project with a different goal.
4. One source fails transcription but useful source work and successful peer references remain accessible.
5. An insight opens the correct source passage; timing uncertainty is shown honestly.
6. A reference is moved/renamed and historical associations still work.
7. A folder or planned Video is trashed, restored, and permanently removed with understandable consequences.
8. A user creates a standalone Video, approves a direction, edits shots, restarts, and exports a matching CSV.
9. A user skips or cancels AI production, or its service fails, without losing the storyboard, successful generated assets, or CSV export.
10. A project is exported and imported through the proposed portability workflow, retaining its sources, adopted context, corrections, and saved outputs.
11. Autonomous Discovery returns a shortlist with a transparent popularity/trending basis and missing metrics identified.
12. A supported pasted URL downloads to the project library without initiating a discovery search.
13. The editing agent assembles a draft from suitable uploaded/generated assets, revises its pacing on request, and exports a playable result.
14. The development handoff shows actual use or documented fallback for Modern Web Guidance; Overview applies bounded grill-me clarification rather than an endless interview.

## 13. Scope and unresolved decisions

### Required product direction

Professional audience; full-workflow vision; uploads plus autonomous popular/trending Discovery and direct URL downloads; a usable media library and time-aligned source review; concise evidence-based analysis; bounded grill-me intake and optional Brief for exploration; reusable context; standalone-first planning with optional Series; shootable Storyboard Sheet/CSV; complete lifecycle management; optional AI video generation and autonomous editing; local-first course feasibility; later URL evaluation; a consistent Glassmorphism visual identity; Modern Web Guidance for web development.

### Not required unless separately justified and approved

A full manual nonlinear editor or advanced mixing suite, frame-level transcription as a universal acceptance gate, final-advertisement production quality, automatic social posting, enterprise collaboration, a mandatory paid hosted server, or a specific framework/model/storage implementation. This boundary does not exclude the editing, assembly, rendering, and export needed by the autonomous editing agent.

### Decisions the receiving agent must surface

- A practical platform scope, autonomous search/popularity strategy or platform-trending approach, and direct-URL acquisition path for Discovery.
- A feasible combination of generative video capability and autonomous editing tools, with a smallest useful draft-video demonstration.
- Proposed compute, storage, key handling, and project portability for local and future URL versions.
- Required agent/skill/tool boundaries and what remains ordinary application logic.
- Minimal task-specific information needed for generic versus tailored production outputs.
- Budget and provider-access assumptions requiring owner confirmation.
- A staged implementation/validation plan and a practical project portability approach.

Do useful investigation first. Ask only decisions that materially change the proposed product, not questions answered by this document or inspectable sources.

## 14. Assumptions and validation boundaries

- This document specifies desired product behavior. It does not assert that any feature, integration, model, or deployment has already been implemented or tested.
- Trending/category access, popularity signals, URL acquisition, model availability, and autonomous video assembly/export require direct feasibility checks.
- API spending is permitted within a budget to be agreed with the owner; no numerical allowance is implied.
- A continuously running paid server is not assumed. The local workflow must provide useful value independently.
- Browser storage behavior and supported file formats need testing in the proposed target environments.
- Automated tests, synthetic fixtures, real provider tests, and observed user acceptance establish different things. Report their results separately.
- Do not claim validated recognition accuracy, platform coverage, generation fidelity, usability, or advertising effectiveness without supporting evidence.

## 15. Expected response from the receiving AI agent

Before implementing, return:

1. Your understanding of the user, pain points, and primary product value.
2. A proposed end-to-end experience with essential user decisions and alternate entry paths.
3. A recommended information architecture and a few key interaction concepts in the required visual style.
4. A capability/agent/skill/tool assessment that explicitly covers Overview grill-me, autonomous search and popular/trending filtering, pasted-URL downloading, AI video generation, the autonomous editing agent, and development-time Modern Web Guidance, including feasibility and cost.
5. A local-running proposal and a credible later URL path with clear data/persistence implications.
6. A staged implementation and validation plan that respects course resources.
7. The few consequential decisions still needed from the owner.

Explain tradeoffs through user outcomes and operational constraints. Propose the product independently from first principles. Begin implementation only after the product/design proposal has been reviewed and a scoped implementation assignment is agreed.
