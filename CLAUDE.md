# To-do List

A single-file web app (`index.html`, no build step, no dependencies) for tracking tasks, projects, due dates, and reminders. Each task carries a design request brief.

## Design decisions (keep these)
- **Design system:** Atlassian Design System. Colors, spacing, radii, type sizes, and motion follow Atlassian tokens, exposed as `--ds-*` CSS variables at the top of the `<style>` block, with light and dark themes. Atlassian Sans is not loadable here, so the font stack falls back to system fonts.
- **Wording:** the UI says “task” and “project”, never “request”. The brief fields keep the wording of the original Design Request Form (Date requested, Requirements / description, Stakeholders, Where to send the final files).
- **No third-party packages in the app itself.** The only exception is the animated background (below), built from three.js. If you add any package, use MIT, BSD, Apache-2.0, or MPL-2.0 only (no GPL, LGPL, AGPL, or SSPL).
- **Liquid glass:** the UI sits on translucent, blurred glass panels over the background. The `/* ===== Liquid glass ===== */` block at the end of the `<style>` overrides the `--ds-*` tokens (always dark) and adds `backdrop-filter`, sheen and edge highlights. Keep new surfaces using the tokens so they inherit the glass look.
- **Typography:** use curly quotes and apostrophes in all visible text.

## Features
- **Board (default tab):** one Monday–Sunday week at a time. Columns: Not started, In progress, In review, Done this week. Every unfinished task shows every week (“Carried over” tag). Tasks finished in a week stay in that week’s Done column; the next week starts with only unfinished tasks. Past weeks are read-only snapshots rebuilt from each task’s status history. Cards can be dragged between columns or moved with a menu.
- **List tab:** filters (Open, Overdue, Due this week, In review, Done, All), a 28-day due-date strip, sort, and grouping by project.
- **Past tasks tab:** every completed task, grouped by completion week, with completion time, early/late versus due date, time taken, a status history, and a Reopen button.
- **Projects:** parent groups for tasks, shown as cards. Project panel for notes, due date, linking and unlinking tasks. Projects can also be created from the New task form.
- **New task dialog:** the task is only created when the Create task button at the bottom is clicked (disabled until a title is entered; Cmd or Ctrl + Enter also creates).
- **Task drawer:** edits save as you type.
- **Reminders:** per-task offsets (1 week, 3 days, 1 day, on the due date) plus custom date-times, fired at a configurable time of day. They show as banners while the page is open (and as browser notifications if permitted). “Add to Google Calendar” links cover alerts when the page is closed.

## Data model
`state = { tasks, projects, dismissed, settings }`

Task fields include: `id`, `title`, `status` (`todo | doing | review | done`), `progress`, `checklist`, `projectId`, `dueDate` (YYYY-MM-DD), `firm`, `dueNote`, the brief fields, `stakeholders`, `offsets`, `custom` (custom reminders), `created`, `completedAt`, and `events`.

`events` is the status history: `[{ at: <ms>, to: <status> }]`. It is the source of truth for the weekly board and the Past tasks page, so always change status through `setStatus(t, to)` and never assign `t.status` directly.

## Storage
- `localStorage` key `design-request-tracker-v1` always holds a full copy (the fallback when there is no account storage).
- When published as a Claude artifact, the page also uses the artifact `db` capability in the viewer’s private subtree `data/users/<id>/`: document `tracker` (projects, settings, open tasks, and tasks completed in the last 14 days) plus monthly archive documents `past-YYYY-MM` (older completed tasks), which keeps each document under the size limit.
- `window.claude` only exists inside Claude artifacts. When running locally (e.g. from a file or a dev server) it is absent and the app falls back to `localStorage`. CSV export uses the artifact `downloads` capability, so that button is hidden outside Claude. If you move this to a normal web app, replace the `connect()`, `flush()`, and CSV export code with your own storage and a regular file download.

## Possible next steps
- Add real storage and a proper download for CSV if running outside Claude artifacts.
- Real push or email reminders (currently only shown while the page is open).
- Tests for the week and history logic (`boardData`, `statusAt`, `setStatus`, `normalize`).

## Running locally (desktop)
- Double-click `start.command` (or run `node server.js`) and open http://localhost:4173. `server.js` has no dependencies.
- Tasks are saved to `data/tasks.json` (previous version in `tasks.json.bak`), so editing `index.html` never loses them. `data/` is git-ignored. Back it up by copying that file.
- `index.html` talks to the server through `GET/PUT /api/state` (`connectServer()` and `flush()`). `localStorage` is still kept as a fallback copy. Opening `index.html` straight from disk skips the server and saves only to the browser.
- CSV export is a normal browser download when served over http.

## Mac app
`To-do List.app` (in this folder) starts `server.js` if it isn’t running, opens http://localhost:4173 in its own Chrome app window (separate profile in `~/Library/Application Support/TodoListApp`), and stops the server when that window closes. The project path is hard-coded in `To-do List.app/Contents/MacOS/launch`; edit it if the folder moves. Needs Google Chrome and Node. No custom icon yet.

## Animated background (Koi Stream)
- `src/koi-background.ts` is the Originkit “Koi Stream” (three.js, WebGPU with WebGL2 fallback), converted from a Framer component to `startKoiBackground(host)`. `bg.html` mounts it, and `index.html` embeds `bg.html` in an iframe inside `#koi` (fixed, behind the page). Tapping the water outside the panels launches a paper boat; dragging looks around.
- `koi-background.js` is the built bundle (three.js is inside it, MIT). After editing the `.ts`, run `npm run build`. `npm install` is only needed to rebuild (`three` and `esbuild`, both MIT, are dev dependencies).
- It needs the page served over http (`start.command` / the Mac app). Opened straight from disk, the module doesn’t load and the page falls back to a dark green gradient.
- **Animate background** checkbox (in the settings row) freezes the stream on a still frame, which costs no GPU, and disables tapping and dragging. The choice is kept in `localStorage` key `todo-bg-animated` (a UI preference, not part of `data/tasks.json`). Implemented by `setAnimated()` on the handle `startKoiBackground` returns.
- **Why an iframe on another origin:** the stream takes ~30 seconds to start (building and compiling its shaders blocks the page that runs it), which froze the whole app. The iframe is served from `127.0.0.1` while the list is on `localhost`, so Chrome runs it in its own process and the list stays responsive; the stream fades in when ready. Pointer events on the open water are forwarded to it with `postMessage`. Keep the two hostnames different.
- `To-do List.app` now leaves `server.js` running in the background after you close the window (stop it with `pkill -f "node server.js"`).
