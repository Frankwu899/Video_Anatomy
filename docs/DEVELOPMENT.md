# Development notes

## Run it

```bash
npm install
```

```bash
npm run dev
```

The API runs on port 4317 and Vite on 5173 with a proxy for `/api`. For a production-style run use `npm start`.

To develop without spending anything, set `VA_PROVIDER=mock` in `.env` or turn on Demo mode in Settings.

## Before you push

```bash
npm run check
```

That is typecheck, tests and build — the same steps CI runs.

## Conventions

- **TypeScript everywhere.** Types shared by server and web live in `shared/types.ts`. Add a field there first.
- **Database rows are snake_case, objects are camelCase.** `server/db.ts` converts both ways; a column ending in `_json` holds JSON. Add columns in the `SCHEMA` string.
- **Errors are for people.** Throw `HttpError(status, message, recovery)` with a plain sentence and, where possible, the next step. Never include a key, a prompt, or a stack trace.
- **Long work is a job.** Use `startJob` so it has progress, Stop, and an *interrupted* state after a restart. Check `ctx.check()` between paid steps, and write results only after the last check.
- **A model call is a skill.** Add `skills/<name>/SKILL.md`, a schema in `server/ai/schemas.ts`, and a branch in the Demo provider so tests can exercise it. Enforce anything that must hold in code, after the call.
- **Paid results are not cache.** If it cost money or human effort, it goes in the database or the project folder.
- **In-project links are absolute.** Build them from `base` in the project context (`${base}/library`). Relative links resolve against the full current path under the router's splat route and will loop.

## Application-time skills vs development-time helpers

These are different things and are kept apart.

| | What | Where | Used when |
| --- | --- | --- | --- |
| Application-time skills | The professional process for each AI responsibility in the product | `skills/*/SKILL.md`, loaded by the server | Every time a user runs that step |
| Development-time helper | Modern Web Guidance — current web platform practice for whoever writes the UI | Not part of the app; an npm package for coding agents | While building or changing the interface |

A skill being available to a coding agent in one session says nothing about another session or machine. The application skills travel with the repository; the development helper must be installed again wherever development happens.

## Modern Web Guidance

The PRD requires Modern Web Guidance for layout, responsive behaviour, scrolling, accessibility and interaction work, and asks for an honest account of whether it could be used.

### What happened

- **Installed and read: yes.** `modern-web-guidance@1.0.1` (GoogleChrome/modern-web-guidance-src, Apache-2.0) was installed from npm into a scratch folder outside the repository, and its `SKILL.md` was read in full.
- **Its search CLI: not used.** The skill's intended workflow is `npx modern-web-guidance search "<query>"` followed by `retrieve`. The first attempt to run that command was refused by the development environment's permission policy. Rather than work around the refusal, the guide files bundled in the package (`skills/modern-web-guidance/guides/**.md`) were read directly. The practical difference: guides were chosen by file name instead of by the tool's semantic search, so a relevant guide may have been missed.
- **It is not a dependency of this project** and nothing from it is vendored.

### Guides consulted and what they changed

| Guide | Applied as |
| --- | --- |
| `dialog` | Every modal is a native `<dialog>` opened with `showModal()`. No `role="dialog"`, `aria-modal`, focus trap or Escape handler is added — the browser provides them. Dialogs are named with `aria-labelledby`. Initial focus goes to the first field, or to Cancel in a destructive confirmation. React does not emit the `autofocus` attribute on the client, so focus is moved right after `showModal()` to the element marked `data-autofocus`. |
| `light-dismiss-a-dialog` | `closedby="any"` for click-outside dismissal, with a fallback where it is unsupported that requires both press and release outside the dialog, so a text-selection drag cannot dismiss it. Forms with unsaved input use `closedby="closerequest"` instead. |
| `prevent-page-scroll-under-modal-dialog` | `overscroll-behavior: contain` on `dialog:modal`, and `overflow: hidden` plus `overscroll-behavior: contain` on `::backdrop`. No `overflow: hidden` on `html`/`body`. Treated as progressive enhancement, as the guide directs. |
| `responsive-table` | Tables sit in a focusable `role="region"` wrapper with an accessible name so keyboard users can scroll them; headers are sticky; the Storyboard Sheet becomes stacked cards through a **container** query rather than a viewport query, with column labels injected per cell. |
| `visual-effects` | Layered soft shadows for depth; gradients kept simple. |
| `ime-safe-enter-submit` | Every Enter-to-submit handler ignores Enter while an input method is composing (`isComposing`, plus `keyCode === 229` for Safari). This matters here: Chinese text entry is a stated requirement. The chat composer also keeps a real submit button. |
| `form-fields-automatically-fit-contents` | `field-sizing: content` on storyboard cells and the composer, with minimum sizes, as a progressive enhancement. |

Menus use the Popover API (`popover="auto"`) following the dialog guide's rule that menus are popovers, not dialogs. The dedicated `menu` guide was **not** read in full; menu items are plain buttons with `role="menuitem"` and do not implement arrow-key roving focus.

### v0.2 interface work

The bundled `tabs` guide was read for the new tab bars (Discover results, the Review panel, evidence filters). Applied: buttons with `type="button"`, roving `tabindex` with arrow-key, Home and End navigation where selection follows focus, `role="tabpanel"` labelled by its tab, and a selected state shown by an underline as well as colour, drawn with a border on a pseudo-element so it survives forced-colours mode (“Do not indicate the selected tab with color alone”). Not applied: `focusgroup` (not yet widely available) and `hidden="until-found"` panels — only the active panel is rendered. Other new UI reuses patterns already checked: native `<dialog>` for the bulk-download and blueprint dialogs, IME-safe Enter on the Discover field, sticky toolbar for results.

### Not yet checked against the guidance

Toasts (`persistent-toast-notifications`), drag-and-drop upload (`drag-and-drop`), the tabs pattern used for evidence filters (`tabs`), and the full `accessibility` guide. These are reasonable next reads before further interface work.

### Using it yourself

```bash
npx -y modern-web-guidance@latest search "responsive data table"
```

```bash
npx -y modern-web-guidance@latest retrieve "responsive-table"
```

Or install it as a skill for your coding agent with `npx modern-web-guidance@latest install`.
