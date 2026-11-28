---
name: openan-org-card
description: Add or refresh an organization card on the OpenAN operations-insights homepage by reading the latest join comment for that company in project-openan/governance issue #4, inferring orgId/display name for confirmation, downloading the logo, and updating data/organizations.json + data/home.json. Use when a new organization joins OpenAN and needs its homepage card added, or when asked to audit recent join comments for organizations missing from the card wall.
---

# OpenAN Org Card

Add or refresh one organization on the **operations-insights** homepage card wall.

> All paths in this skill are **repository-root-relative**, not relative to this skill directory. Resolve the repository root with `git rev-parse --show-toplevel` before reading or writing files.

This skill is **data-only**: the card is rendered automatically from `data/organizations.json`. Never create a new React card component for a normal organization.

## Scope

- Target repository: the OpenAN operations-insights repo (contains `data/organizations.json`, `apps/web/public/logos/`).
- Writes only: `data/organizations.json`, `apps/web/public/logos/<org>.<ext>`, `data/home.json`, and conditionally `data/summits.json`.
- Does **not** write docs, ADRs, README version log, collector outputs, or snapshots.
- The website news page + `news.html` card is a different skill: `openan-member-join-news`.

## Inputs

- Required: **company name** (English, Chinese, or a known alias).
- Optional: `--audit` — scan recent join comments and report organizations not yet in the card wall.
- Optional: `--dry-run` — show the proposed mapping/diff without writing.

## Source of truth

Issue: <https://github.com/project-openan/governance/issues/4>

The issue body lists the fields expected in a join comment. Each comment has:

- `Organization/Company`
- `Website`
- `Country`
- `Contact Info`
- `Description of Use or Contribution`
- `Logo Display` (Yes/No + logo URL)
- `Community Support Needed`

### How to read comments

Read the issue plus the **last 10–20 comments**, not only the last one. The requested organization's comment is usually the last, but it may be a few comments back.

Preferred: GitHub MCP tools (`get_issue`; if the MCP tool does not return comments, call the REST API directly):

```text
GET https://api.github.com/repos/project-openan/governance/issues/4/comments?per_page=100
Accept: application/vnd.github+json
User-Agent: opencode
```

If the API is rate-limited or private, ask the user to paste the comment.

### Match the company

- Case-insensitive; ignore legal suffixes (`Co., Ltd.`, `Co,. Ltd.`, `Inc.`, `Corp.`, `GmbH`, parenthetical aliases such as `(Itissalat Al-Maghrib – IAM)`).
- Support Chinese/English aliases: 东信 = Eastcom, 凯通 = Cantone, 联通 = China Unicom, 移动 = China Mobile, 华为 = Huawei, 中兴 = ZTE, 浪潮 = Inspur, etc.
- If several comments match, show them and take the **latest** one.
- If none match, stop and ask the user; do not guess.

## Inference rules

| Field | Rule |
|---|---|
| `orgId` | kebab-case short English name, lowercase. Strip legal suffix and country. Examples: `HangZhou Eastcom Software Technology Co. Ltd.` → `eastcom`; `Cantone Technology Co,. Ltd.` → `cantone`; `Maroc Telecom (Itissalat Al-Maghrib – IAM)` → `maroc-telecom`. If it collides with an existing `orgId`, append `-2`. |
| `name` | Short English display name, e.g. `Eastcom`, `Cantone`, `Maroc Telecom`. Not the full legal name. |
| `type` | Default `participant`. Use `tsc` only if the user says TSC member. Use `operation` only for operation units. Never `individual` for a real org. |
| `displayOrder` | Default **last among real organizations, but always before `lfn`**: `max(displayOrder of type !== 'individual', excluding 'lfn' and 'unattributed') + 10`. `lfn` is reserved at `9998` (always the last real organization); the pseudo-org `unattributed` stays at `9999` (the very last tile). |
| `joinedAt` | The matched comment's `created_at` (ISO 8601 UTC). |
| `emailDomains` | Domain of `Contact Info`. Skip public providers (`gmail.com`, `outlook.com`, `hotmail.com`, `qq.com`, `163.com`, etc.). Multiple contacts → collect distinct domains. |
| `description` | One factual sentence (≤160 chars) derived from `Description of Use or Contribution`. Optional; ask if the comment is too vague. Never invent. |
| `tags` | `[]`. |
| `aliases` | `{ "github": "", "confluence": "" }` — do not infer unless the comment names a GitHub/Confluence space explicitly. |
| `logoUrl` | **Prefer the openan.dev participant logo**, then the comment's `Logo Display` URL. Download to `apps/web/public/logos/<orgId>.<ext>` and set `logoUrl` to `/logos/<orgId>.<ext>`. Empty string is valid and falls back to the initial-letter tile. |

### Logo resolution

1. **First check openan.dev's participant logo directory** — these are the canonical, curated logos:
   - `https://openan.dev/src/images/participants-logo/`
   - source repo: `project-openan/project-openan.github.io` → `src/images/participants-logo/`
   - known mapping: Eastcom → `eastcom_software.png`; Cantone → `cantone.png`; China Mobile → `china_mobile.png`; etc.
2. If the org is not listed there, fall back to the comment's `Logo Display` URL.
3. Direct image URL → download as-is.
4. HTML page (company page, Wikimedia `File:` page) → try the page's `og:image`, or for Wikimedia use `https://commons.wikimedia.org/wiki/Special:FilePath/<File name>`.
5. Verify the response is actually an image (`content-type: image/*` and image magic bytes). Do not save HTML as an image.
6. **Light-theme contrast check**: openan.dev is dark-themed and some logos are white/gold. The dashboard is light. If the logo is white or washed out on white, use a dark variant or leave `logoUrl: ""` and report it. Do not silently ship an invisible logo.
7. If the comment says the logo needs offline discussion, or download fails, leave `logoUrl: ""` and report it.
8. Keep the source URL in the final report (not in the JSON).

## Confirmation gate (mandatory)

Before writing any file, present a compact table:

| Field | Proposed value |
|---|---|
| Matched comment | author / date / URL |
| `orgId` / `name` | inferred values |
| `type` | `participant` |
| `displayOrder` | e.g. `150` |
| `homepageUrl` | from Website |
| `emailDomains` | inferred |
| `joinedAt` | comment date |
| `description` | draft |
| logo | downloaded path / empty + reason |

Ask the user to confirm **`orgId` and `name`** (and any ambiguous logo/description). Do not write until confirmed. This is the only mandatory human gate.

## Files to update

### 1. `data/organizations.json` (required)

Append the record (keep 2-space indentation and existing field order):

```json
{
  "orgId": "<orgId>",
  "name": "<name>",
  "logoUrl": "/logos/<orgId>.<ext>",
  "homepageUrl": "<Website>",
  "type": "participant",
  "tags": [],
  "aliases": { "github": "", "confluence": "" },
  "emailDomains": ["<domain>"],
  "joinedAt": "<comment created_at>",
  "displayOrder": <max real excluding lfn/unattributed + 10>,
  "description": "<one sentence or empty>"
}
```

Also update the envelope `updatedAt` to the current time (ISO 8601 UTC).

### 2. `apps/web/public/logos/<orgId>.<ext>` (required when a usable logo exists)

Create/download the file. If no usable logo, skip the file and keep `logoUrl: ""`.

### 3. `data/home.json` (required)

Recompute, **do not increment**:

```text
partnerCount.value = number of organizations where type is 'tsc' or 'participant'
```

Update `updatedAt`. Leave `delta` / `deltaDirection` unchanged unless the user asks.

### 4. `data/summits.json` (conditional)

Only if the comment says the organization attends/hosts an upcoming summit:

- attending: add the organization **name string** to `attendingOrganizations`;
- host: set `hostOrgId` to the new `orgId`.

### Never touch

- `docs/**` (the docs are intentionally de-numbered; do not add per-org counts)
- `docs/adr/**`, README §9 historical entries
- `data/github-accounts.json`, `data/confluence-accounts.json`
- `data/github-organizations.json`, `data/confluence-organizations.json`
- `data/persons.json` / `data/identity-claims.json` (attribution is a separate task via `/admin/identity`)
- `data/.snapshots/**`, `data/meetings.json`
- frontend components / contracts / `validators.ts` / type enums

## Idempotency and duplicates

Before inserting, check for an existing organization by:

1. exact `orgId`;
2. case-insensitive `name`;
3. `homepageUrl` host;
4. overlapping `emailDomains`.

If found, update that record instead of adding a duplicate; show the before/after diff and confirm.

## Verify

From the repository root:

```bash
npm run check:organizations
```

This must pass. It intentionally checks only the items the API startup validators do **not** cover:

- `partnerCount` equals the number of organizations with `type` `tsc` or `participant`
- `logoUrl` pointing to `/logos/...` has a real file
- `orgId` / `name` uniqueness
- `displayOrder` collisions / missing values
- `unattributed` stays last

Field shape, `schemaVersion`, and enum validity are enforced by the API's `validators.ts` fail-fast at startup, so the script does not duplicate that.

Optional runtime check:

```bash
npm run build:api
# with the API running:
# GET /api/organizations?scope=contributing
```

Confirm the new org appears with `commits: 0`, `confluenceEdits: 0`, and no “暂无贡献” regression for existing orgs. Show the final `git diff`.

## Audit mode (`--audit`)

Read the last ~20 comments and, for each, check whether the organization already exists (same rules as above). Output a table of missing organizations:

| Comment date | Organization | Inferred orgId | Logo | Existing? |
|---|---|---|---|---|

Then offer to add all missing ones in one batch (still confirm each `orgId`/`name`).

Known missing examples as of 2026-11-28 (use as a sanity check, not as hardcoded truth):

- Eastcom (东信) — comment 2026-11-18
- Cantone (凯通) — comment 2026-11-23
- Maroc Telecom (IAM) — comment 2026-11-26

## Guardrails

- Never fabricate logo, description, contact, country, or partnership facts.
- `Country`, `Contact Info`, and `Community Support Needed` are **not** `Organization` fields. Country/Support are discarded; Contact only informs `emailDomains`.
- Do not add a new `type` enum for a normal join. A new enum requires the 5-place sync in `docs/04 §3.1`.
- Do not edit the website news HTML with this skill.
- If the issue comment and existing data conflict (e.g. same org with a different website), stop and ask.