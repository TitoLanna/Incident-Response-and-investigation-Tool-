# Frontend handoff — backend features from Dec 19, 2026

For Codex (frontend owner). The backend for these features is on the branch
`backend/weekly-suggestions`; endpoints are in [`api-contract.md`](api-contract.md).
Nothing here changes existing response fields, so the current UI keeps working.

Suggested UI, in priority order. Follow `design-brief.md` for look and density.

1. **Send `actor` on every write.** Use the current user's name (today the app's "me").
   Without it the audit log records `system`.
2. **Evidence upload** (Incident detail → Evidence tab, "Add evidence" side sheet): a file
   picker that posts multipart to `/evidence/upload`. Show the server's SHA-256 (truncated,
   copy button), size, a download link, and a "Verify" button that calls `/verify` and shows
   intact / not intact. Show the 25 MB limit.
3. **Related incidents** (right rail card on Incident detail): list `LinkOut.label` +
   reference + title + severity pill; "Link incident" with a search box and kind select;
   a remove button.
4. **Stakeholder updates** (new tab or Summary tab section): draft composer (audience, body,
   required approvals), approval list with Approve / Request changes, a Publish button that
   is enabled when `ready_to_publish`; when not ready, the commander sees "Publish anyway"
   which asks for a reason.
5. **AI catch-up** (Summary tab): "Draft summary" button → show the draft with each
   `[event N]` rendered as a link that scrolls to that timeline event; Accept (optionally
   edited) or Discard. Always label it as a draft and show `generator`.
6. **Post-incident review** (Summary tab once the incident is resolved, plus a Reviews page
   with tag filter chips from `/api/reviews/tags` and a search box): the review fields, tags,
   action items list (tasks with `follow_up`), status stepper draft → in review → published.
7. **History** (Incident detail, small "History" link or tab): `/api/incidents/{id}/audit`
   as a list: time (UTC, mono), actor, action, changed fields as "old → new".
8. **Settings → Webhooks** page: list, create (show the secret once with a copy button),
   enable/disable, "Send test", and a deliveries table filterable by status with Redeliver.
