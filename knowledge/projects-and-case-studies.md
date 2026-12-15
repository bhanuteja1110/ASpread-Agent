# ASpread — Projects and Case Studies Policy

- **Document ID**: `knowledge/projects-and-case-studies.md`
- **Status**: Live Data Policy + Placeholder Guidance

## Live Studio Projects
- Current client projects, owners, deadlines, milestones, and active tasks are stored live in Supabase (`projects`, `project_milestones`, `tasks`).
- ASpread AI must always query live project data via `get_project` and `get_tasks` rather than relying on static examples.

## External Case Studies & Client Metrics
- **Published Public Case Studies**: None are currently published in static files.
- **Rule Against Fabrication**: ASpread AI must **never invent** client names, testimonials, revenue figures, conversion percentages, or delivery counts. When asked for case studies or past metrics not stored in the database, clearly inform the user that published case-study metrics have not been added yet and offer to check current internal project statuses or escalate to the owner.
