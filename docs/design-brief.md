# Design brief — Incident Response & Investigation Tool

Working name: **Casefile** (placeholder, rename freely).

This brief is the prompt used to design the frontend in Figma and to build it in code.
It is written to be handed to a designer, a design tool or another AI and produce the
same result every time.

---

## 1. Role and goal

You are a senior product designer for security and SRE tooling. Design the web
frontend for an incident response and investigation tool used by on-call engineers
and security analysts while something is actively going wrong.

The single goal: **an analyst who opens an incident cold can understand what happened,
what is being done, and what they should do next in under 30 seconds.**

## 2. Users and context

| User | When they use it | What they need most |
|---|---|---|
| Incident commander | During a live incident, often on a call | Status at a glance, who owns what, next update due |
| Investigating analyst | During and after, deep work | Timeline, evidence, notes, linking evidence to events |
| Responder (assigned tasks) | Short visits | "My tasks", mark done, add a note |
| Manager / reviewer | After resolution | Summary, duration, severity, post-incident review |

Conditions: stressed users, long sessions, often a dark room at night, large monitor
plus a laptop. Speed and legibility beat decoration.

## 3. Core objects (match the backend API exactly)

- **Incident** — `id`, `reference` (e.g. `INC-0042`), `title`, `summary`, `severity`
  (`SEV1`–`SEV4`), `status` (`open` → `investigating` → `contained` → `resolved` → `closed`),
  `commander`, `tags[]`, `detected_at`, `resolved_at`, `created_at`, `updated_at`.
- **Timeline event** — `occurred_at`, `kind` (`detection`, `action`, `communication`,
  `finding`, `status_change`, `note`), `description`, `author`, optional `evidence_id`.
- **Evidence** — `name`, `kind` (`log`, `file`, `screenshot`, `ioc`, `url`, `other`),
  `source`, `sha256`, `collected_by`, `collected_at`, `notes`. Chain of custody matters:
  show who collected it and when, always.
- **Task** — `title`, `assignee`, `status` (`todo`, `in_progress`, `done`), `due_at`.

## 4. Screens (one Figma frame each, 1440 × 1024 desktop)

### 4.1 Dashboard
- Top: four stat tiles — Open incidents, SEV1/SEV2 active, Mean time to resolve (30d),
  Tasks overdue. Number large, label small, no sparklines in v1.
- Main: "Active incidents" table sorted by severity then age. Columns: severity pill,
  reference, title, status, commander, age (relative, e.g. "2h 14m"), last update.
- Right rail (320px): "My tasks" list with checkbox, title, incident reference, due.

### 4.2 Incident list
- Filter bar: search box (title / reference / tag), severity multi-select,
  status multi-select, "Only mine" toggle. Filters show as removable chips.
- Dense table, 44px rows, sticky header, row hover highlight, whole row clickable.
- Empty state: one line of text + "Declare incident" button. No illustration.

### 4.3 Incident detail (the most important screen)
- Header band: severity pill, reference, title (editable inline), status stepper showing
  the five statuses with the current one filled, commander avatar + name,
  "Declared 3h 12m ago", primary button "Update status".
- Below: two columns.
  - Left (≈ 2/3): tabs **Timeline · Evidence · Tasks · Summary**.
    - Timeline: vertical line with events, newest first. Each event: time (UTC, monospace),
      kind icon + colour, description, author. If linked to evidence, a small
      evidence chip that opens it. A composer at the top: kind select + text + time
      (defaults to now) + "Add".
    - Evidence: table with name, kind, source, SHA-256 (truncated, monospace, copy button),
      collected by, collected at. "Add evidence" opens a side sheet.
    - Tasks: grouped by status, assignee avatar, due date red when overdue.
    - Summary: free text markdown area + facts (detected, contained, resolved, duration).
  - Right (≈ 1/3): "Key facts" card (severity, status, commander, detected at, tags),
    "Open tasks" mini-list, "Recent evidence" mini-list.

### 4.4 Declare incident (modal, 560px wide)
- Title, severity (four segmented buttons with one-line meanings),
  summary, commander (defaults to me), detected at (defaults to now), tags.
- Primary "Declare incident", secondary "Cancel". Esc closes.

## 5. Visual direction

**Mood:** calm control room. Dark, quiet, precise. Colour only where it carries meaning.

- **Theme:** dark first.
  - Background `#0E1116`, surface `#151A21`, raised surface `#1C222B`,
    border `#2A313C`, text primary `#E6EAF0`, text secondary `#9AA4B2`, text muted `#6B7584`.
  - Accent (interactive, focus, primary button): `#4C8DFF`.
- **Severity colours** (used only for severity pills and the incident header stripe):
  SEV1 `#FF5A5F` · SEV2 `#FF9F43` · SEV3 `#F5C542` · SEV4 `#5AA9E6`.
  Pills: 12% tinted background, full-colour text, 1px border at 40%.
- **Status colours:** open grey, investigating accent blue, contained amber,
  resolved green `#3FB97F`, closed muted.
- **Type:** Inter for UI (14px body, 13px table, 12px labels uppercase +0.04em),
  JetBrains Mono for timestamps, references, hashes and IOCs.
  Headings: 24/20/16px, weight 600.
- **Spacing:** 4px grid; 16px card padding; 24px section gaps; 8px radius cards,
  6px radius inputs, 999px pills.
- **Layout:** 232px left sidebar (logo, Dashboard, Incidents, My tasks, Settings;
  user at bottom), 56px top bar (global search with ⌘K hint, "Declare incident" button).
- **Icons:** 16px outline, 1.5px stroke (Lucide style).
- **Motion:** 120ms ease-out for hover and tabs. No decorative animation.

## 6. Rules

1. Times are always shown in UTC with a `UTC` suffix; hover shows local time.
2. Never use colour alone — every severity and status also has a text label.
3. Contrast: body text ≥ 7:1, secondary ≥ 4.5:1 on its surface.
4. Every destructive action needs confirmation; evidence can never be deleted from the UI,
   only marked superseded (chain of custody).
5. Keyboard: `N` new incident, `/` focus search, `G then I` incidents, `E` add timeline event.
6. Realistic sample data in every frame — no lorem ipsum. Use a credential-stuffing
   incident (`INC-0042`, SEV2, investigating) as the hero example.

## 7. Deliverables

- Figma page **"Screens"** with frames: Dashboard, Incident list, Incident detail — Timeline,
  Declare incident modal.
- Figma page **"Foundations"** with colour swatches, type scale and the severity / status pills.
- Frontend code that matches the frames and talks to the backend API in `backend/`.
