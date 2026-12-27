# Changelog

All notable changes to Context Gateway are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.29.0] - 2026-12-27

### Added
- A Profiles page under Configure: write the instructions an agent is greeted with, preview them as an AGENTS.md, and choose the agents, skills and spaces a profile covers.

## [0.28.0] - 2026-12-27

### Added
- Agent profiles: the instructions, skills and spaces an organization gives one kind of agent. An agent calls `get_profile` over MCP, or reads `profile://<name>/AGENTS.md`, and the profile is also in the greeting it gets on connect. A profile that lists skills keeps its agents to them. Admins manage profiles at `/cx/v1/admin/console/profiles`.

### Fixed
- Tab counts sit apart from the tab name, and the Connectors count matches the list, so a new connector shows at once.
- The empty grey block above Test connection is gone.
- Sidebar icons keep their place when the sidebar collapses and expands.

## [0.27.0] - 2026-12-27

### Changed
- Tables fill their width in even columns.
- A skill's findings are one table: severity, the finding with its reason and line, the location and an Accept button.
- A skill's version is a small chip beside its name, and the open file in the file list is a plain highlighted row.
- After sign-in, a page whose address has an unusual query still opens: the page is kept and only the query is dropped, instead of landing on the home page. Addresses that leave the console are still refused.
- New access tokens are `cx_` followed by 32 letters and digits, with no dashes or underscores, so a double click selects the whole token. Existing tokens keep working.

## [0.26.0] - 2026-12-27

### Added
- Request Limits is its own page for an organization on a plan, with a Usage tab that shows requests, searches, tokens and intelligence calls over the last 24 hours, 7 days or 30 days.
- Usage is counted per hour as well as per day.

### Changed
- The Basic plan holds 10 skills.
- A plan can turn on a skill intelligence feature while its intelligence is off, so skill suggestions, health checks and descriptions work on every plan and only skill review needs Ultimate.
- Request Limits and Usage are visible to an organization's admins.
- Dialogs open in the middle of the screen.
- The organizations list no longer shows each handle under the name.
- The invitation banner icon lines up with its text.

## [0.25.0] - 2026-12-27

### Changed
- Sign-in, status and first-organization screens redrawn with illustrations, short texts and centered layout.

## [0.24.0] - 2026-12-26

### Changed

- The database address is read from `DSN`, not `DB_DSN`. Rename it in your environment, Secret or compose file.

### Removed

- The Cloudflare R2 connector, and keeping `/data` in a bucket (`BLOB_URL`, `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY`, `BLOB_REGION`). Mount a volume on `/data`; the `s3` connector is unchanged.

## [0.23.0] - 2026-12-26

### Added

- `cx skills sync`: mirrors the skills a key may load into a local folder (`~/.claude/skills` by default) over MCP. It writes only new or changed files, removes the skills the gateway no longer serves, and with `--watch` stays connected and keeps the folder current. Only files it wrote are ever removed.
- Guardrails is one page with tabs: Overview, Content Chain, and for a hosted organization Request Limits and Usage. The old Request Limits address opens that tab.

### Changed

- The console is rebuilt on Kumo, with one design system for buttons, tables, dialogs, toasts, loading skeletons and the header, matching the control plane. The Oxygen UI, MUI and Stylelint dependencies are gone.
- `list_skills` and the MCP instructions say they list the skills this gateway serves, not the ones on the user's computer, so an assistant asked to list skills answers with the gateway's.
- Release images build each architecture on its own runner with a layer cache, so a release no longer waits on emulated arm64.
- The page skeleton shown while a page loads has the same header and spacing as the page, so the content no longer jumps.

## [0.22.1] - 2026-12-26

### Removed

- The description helper on a skill's Insights tab.

## [0.22.0] - 2026-12-26

### Changed

- Console addresses carry the organization and the open tab in the path, as `/t/<organization>/<page>/<id>/<tab>`, and no longer show query parameters. Opening such a link works the organization in, so links can be shared, and invitation links use the same form.
- Switching organization and saving no longer show a Working toast, and toasts no longer have an outline.
- Request Limits fills the page width, shows no Plan badges beside the fields, and Usage fills the width too.

## [0.21.0] - 2026-12-26

### Changed

- Groups hold users and agents only. A group can no longer contain other groups, and the groups list shows separate Users and Agents columns. Users and agents can be added to a group at any time, and the pickers always show the latest ones.
- Skills that pass their scan are served. A review that only repeated an earlier block no longer keeps a skill held after a finding is accepted or the policy changes, and versions held that way are served again by the next rescan.
- Agents are no longer listed with people. A person's own sessions and memories stay out of the agents list.
- The agents list no longer shows a permissions column; permissions stay on each agent's page.
- A new agent starts with an empty name; the suggested name shows as a hint.
- Navigation labels, tabs and menu triggers use title case, for example Skill Security, Request Limits, Audit Log and Developer Links.
- Notices that carry an action are centred on their line, and the spinner in a toast turns on its own centre.
- Hosted organizations no longer see setup wording about configuration files or plugins.

### Added

- The Access page checks whether an agent may load a skill, with the reason, through `POST /cx/v1/admin/console/skills/access`.

## [0.20.2] - 2026-12-26

### Changed

- The gateway reaches ready much sooner after a restart. Built-in plugins no longer search every installed package each time one is loaded, which took seconds per plugin and per space when modules are installed in the data folder.
- Intelligence history (reviews, document fingerprints, retrieval counts, knowledge gaps, discovery settings) and the saved usage counters are read once the gateway serves, or by the first request that needs them, instead of before it starts. A request never sees them half loaded.
- At startup, the database tables for organizations and intelligence are checked with one query. They are created only when one is missing.
- Each step of building the gateway's core is logged with how long it took, and so is the reading of what was left for after the start.

## [0.20.1] - 2026-12-26

### Changed

- The gateway starts listening at once. `/cx/v1/health/live` answers right away, and `/cx/v1/health/ready` reports not ready (503, `"status": "starting"`) until the gateway is built and its stores are open. Until then, other requests get 503 with `Retry-After`.
- The two search models load side by side after the gateway starts listening. One that cannot load leaves keyword search, or results without reranking, and the gateway still starts.
- Each startup step is logged with how long it took: process start, imports, configuration, module check, models, store, build and lifespan. A slow start shows where its time went.
- The default embedding model, reranker and token encoding ship inside the image, so starting reads none of them from the data folder. Other models are still downloaded into the data folder.
- Readiness checks are reused for 3 seconds, and concurrent probes share one round of checks. A database that goes down shows within that time.
- The data folder is searched for installed modules only when it holds some, and the audit log file is created by its first line instead of at every start.
- When stopped, the gateway finishes the requests in flight first (up to 25 seconds), then the bundled services stop. If any bundled process exits on its own, the container stops so it is restarted.

## [0.20.0] - 2026-12-25

### Changed

- Overview: one box to search spaces, skills, agents and pages, then Quick Links to what you may do next: create a space, connect an agent, publish a skill, give access, try the playground or view the audit log. The search box, the search window and the Overview's cards share the tables' surface.
- People show with a person icon and agents with a robot icon, also where a person's own sessions are listed as an agent.
- Plugins: a table with search and a status filter instead of cards.
- The Playground is a search page: a query, the spaces to search and how many results. The search chooses the best method itself and shows no names of what it uses. The mode picker is gone.
- The Models page has two tabs, search and indexing, and documents and memory. Steps that need a language model can be chosen when the gateway has one in its configuration (`llm`).
- Traces name `augment` calls "Add context" instead of "Ask".
- The sidebar section that holds Agents and Connect is named Connections.
- Model pickers show the model's name; its details and size are in the list under each name.
- An MCP or REST request without a valid token gets a plain `WWW-Authenticate: Bearer` challenge, with `error="invalid_token"` when a token was sent. It no longer names a `resource_metadata` address.
- The console and the API answer faster: repeated reads (the status of spaces, agents, organizations, people, modules and guardrails) are cached in Valkey, or in memory for a few seconds without it, and dropped the moment something they show changes. Each cached answer is kept apart per caller and organization. `cache.enabled: false` turns this off, and `cache.ttls` shortens or lengthens one kind of answer.
- API answers carry an `ETag` with `Cache-Control: private, no-cache`, so the browser asks again each time and an unchanged answer comes back as a bodiless 304. Text answers and the console's files are compressed.
- The console shows the last answer of a page at once when you come back to it, then refreshes it; identical requests made together are sent once, and every change you make, a live update, signing out or switching organization drops what it kept.
- Files in the data folder (tokens, people, the console's saved settings) are read again only when they change, which matters when that folder is on network storage.
- The Agents page reads the issued tokens once, not once per agent.

### Removed

- The Overview's Ask mode, its next step card and its Recent and Spaces lists.
- Ask in the Playground and the answering model settings with its API key; search chooses the best method itself and shows no names of what it uses.
- The language model fields of `/cx/v1/admin/console/models` (`llm_upstream`, `llm_api_key`, `llm_api_key_set`, `llm_model`) and the Playground settings saved there (`playground_system`, `playground_temperature`, `playground_max_tokens`, `playground_knowledge`, `playground_memory`, `playground_top_k`). Settings saved earlier keep working; their language model part is ignored.
- `POST /cx/v1/admin/console/playground/ask`, `GET /cx/v1/me/playground` and `POST /cx/v1/me/ask`. `GET /cx/v1/admin/console/playground` returns only the agents to run as, and `POST /cx/v1/admin/console/playground/search` no longer takes `mode`.
- The Apps page and the OAuth sign-in for apps (client registration, the consent page, the token and revoke endpoints and the OAuth metadata documents); assistants and tools connect with a key or token. The MCP sign-in challenge is a plain Bearer challenge.
- The access list on the Profile page.
- The Access tab on the Account page; Connect is in the sidebar.

## [0.19.0] - 2026-12-25

### Changed

- Agents are told which skills they may load when they connect: the MCP greeting names each one with its description (up to 50, then a pointer to `list_skills`), and the resource list shows each skill's `SKILL.md`. Both show only skills the agent's token may load.

### Removed

- The `cx login`, `cx logout`, `cx whoami`, `cx skills sync`, `cx versions`, `cx snapshot`, `cx rollback` and `cx resume` commands. Space versions stay in the console and the admin API. Agents load skills over MCP.
- The device code sign-in that `cx login` used: `/oauth/device_authorization`, its console approval page, and the device grant in the OAuth metadata.
- The skills zip at `/cx/v1/skills/bundle` and the `sync_skills` MCP tool. Skills are served only over MCP.

## [0.18.0] - 2026-12-25

### Changed

- Overview: one box to search spaces, skills, agents, pages and actions, or to ask a question across your spaces. An answer shows the spaces the question was routed to, the top passages and how many passages access rules held back. Below it are what you opened lately and your spaces; a new organization sees its next step instead. The organization card shows its plan.
- Keyboard hints in the Overview and the search window share one key cap style with the top bar's shortcut. The top bar search and the organization switcher now announce the names they show.
- The browser tab icon is larger, cropped to the logo.

### Removed

- The Get started carousel and the quick links on the Overview.

## [0.17.1] - 2026-12-25

### Changed

- Tables: the caret and action columns are narrow, so the data gets the room. Sorting stays on the column headers.

### Removed

- The three-dot menu on table columns, with its sort items and the Manage columns panel.
- The More with a plugin note under the keyword language setting, the role in the account menu, and the Auto discovery switch on the connect form, which is now on for every new agent.

## [0.17.0] - 2026-12-25

### Added

- A loading screen with the spinner and the name Context Gateway while the console starts and signs in.

## [0.16.0] - 2026-12-25

### Changed

- The console has a new design: a new layout with a top bar and a sidebar whose pages sit in the groups Resources, Applications, Access control, Configure, Monitor and System.
- Tables have a menu on each column to sort it or hide it, and a panel to choose the columns shown.
- Settings pages are rows of a label and its control, and Save and Discard sit in the page header while there are changes.
- New toasts for the result of an action, at the bottom right, and avatars with a person's or an organization's initials.
- The Overview shows the Get started slider and four quick links.
- Empty states have a new animated picture of their own for each kind of list, still when the system asks for less motion.
- Invitations: the notice under the top bar opens a list of every invitation to accept or decline, an organization's page lists the invitations it sent with Resend and Revoke, and one invite can go to several email addresses at once.

### Removed

- The notification bell; toasts show the result of an action instead.
- The previous console interface library and its styles.

## [0.15.3] - 2026-12-24

### Added

- Traces for hosted organizations: Observability shows each organization's own requests with a timeline of their steps. An organization sees only its own traces, the content is shown in plain product words, and admins and developers may open them.
- The Connect page is a three-step flow: create a key, choose a client (MCP, Claude Code, Cursor, VS Code, REST, or an app that signs in), then copy a ready setup with the key filled in, check the connection and try a prompt.
- Pick the user an agent acts for from a list instead of typing it, in Connect, the token form and the Playground.
- Skills explain that agents load them over MCP and link to Connect.
- Apps and My apps rows open in place to show their addresses, registration time and Remove.

### Changed

- Every table fills its width with fixed column widths, numbers sit right-aligned under their headers, and the Audit Log no longer shows a Spaces column.
- The Overview makes no requests: the Get started slider and the quick links are there at once and nothing jumps.
- Trace status reads OK or ERROR, like the Audit Log.
- Claude connects through sign-in; its connectors take no key header.

### Removed

- My tokens in Account, and unused console code and styles.

### Fixed

- MCP: the sign-in challenge of a refused request names the gateway's public https address, not the plain address a proxy hands over, so an MCP client such as Claude can find where to sign in and the connection appears in Apps.

## [0.15.2] - 2026-12-24

### Changed

- The Playground no longer lists recent searches under the search box.

## [0.15.1] - 2026-12-24

### Added

- Playground Insights: under the search results the Playground shows which spaces the question was routed to and why, how confident each decision is, and how many passages access rules held back. It is on every plan with no daily cap, and falls back to the built-in rules when the insight service cannot answer.
- The Overview opens with a greeting and a Get started slider that follows the next step to take, then quick links.
- Skill Security page under Controls: block and warn levels, trusted sites, a table of all 33 checks with switches, and accepted findings.
- The skill page has a summary, one row of tabs (Overview, Files, Versions, Access, Security, Usage, Insights), a file browser with a tree and a viewer that marks flagged lines, and findings that link to their file and line.
- The Skills list opens each row in place to show who may use it and its loads for the week.
- Organizations: the organization page has Members, Agents and Settings tabs, and a person can make an organization their default, which opens at sign-in. The switcher shows each organization's plan.
- The Playground can run as an agent with no user, or for a specific user.

### Changed

- The Plan section left the Overview; limits are on the Request Limits page.
- Figures are never coloured; Near limit and Limit reached show as badges beside the label.
- "Context tokens today" is now "Tokens today" and "Tokens" is now "Access tokens".


## [0.15.0] - 2026-12-24

### Added

- Skills registry: an organization publishes skills (a folder with a `SKILL.md`) once, and its agents load them over the MCP connection they already use. A skill is a set of immutable numbered versions with a digest; `latest` is the newest served one, and a rollback pins an older one until the next publish.
- Publish from the console as text, a folder, a zip or a GitHub or GitLab folder (up to 50 skills a call). The header is checked against the Agent Skills format, files and archives are checked before anything is stored, and the same content publishes nothing new.
- MCP tools `list_skills`, `search_skills`, `get_skill`, `read_skill_file` and `sync_skills`, `skill://` resources, the `use_skill` prompt, and one zip with a lock file at `/cx/v1/skills/bundle`. `cx skills sync <folder>` mirrors your skills into a local skills folder and rewrites only what changed.
- Access follows the space grants: Everyone, groups, people and agents (a hosted organization names only its own). Reading needs a grant, publishing needs the developer or admin role plus a write grant, and deleting, restoring and purging are for admins. Another organization never sees a skill.
- Every load is audited, and the console shows which agents loaded which skill and how often. Live updates carry a `skills` topic.
- Plans: Skills are on the Standard and Ultimate plans, with limits on how many skills and how many bytes an organization holds. Basic answers `Skills are on the Standard plan and above.` Open source and self-hosted gateways have no plan and no limits. The settings are under `skills` in `values.yaml`.
- Skill scan: 33 fixed checks read every skill version before agents can load it (secrets, hidden text, orders to agents, risky commands, encoded payloads, programs, look-alike names, tool access and more); no outside service is used.
- Skill policy: each organization sets when a skill is blocked or warned, trusted sites, checks it switches off (platform checks stay on) and silenced findings with a recorded reason; blocked versions are quarantined and never served.
- Skills are checked again when the checks change, once a day, and after a policy change.
- Skills: Ultimate organizations get a security review of each new skill version. It can only raise the verdict, never lower it, and a failure never blocks publishing.
- Skills: suggested skills for a task (console "Try a task" and the `recommend_skills` agent tool), limited to skills the caller may load.
- Skills: a health check that finds near copies, stale skills, vague descriptions, unused skills and skills that may disagree.
- Skills: a description helper that suggests a description for a skill; it is never saved by itself.
- Skills: these four are Ultimate only (a plain message on lower plans) and count against the daily insight limit and the organization's usage.
- The console has a Skills page: publish skills by writing, uploading a folder or zip, or importing from Git, with versions, rollback, access, scan results and usage.
- The Guardrails area has a Skill scanning page: block and warn levels, trusted sites, rule toggles and accepted findings.
- The Connect page shows how agents load skills.
- Deleting an organization from the control plane removes its skills.

### Changed

- The Spaces, Skills and Graph group in the console menu is named Library.

## [0.14.13] - 2026-12-24

### Changed

- The console's top bar and menu no longer link to the documentation.
- A green status badge is dark enough to read on a light background.

## [0.14.12] - 2026-12-24

### Fixed

- The access picker of a hosted organization offers Everyone (*), for both who may read and who may write a space.

## [0.14.11] - 2026-12-24

### Fixed

- MCP: a customer can no longer connect a folder on the gateway or a source that reads one of the gateway's environment variables; testing a source checks the plan's connectors too.
- MCP: the space and source tools run under the tool deadline, describe what they take and return, and are offered to `recommend`; a hosted gateway words them for customers (no `env:` secrets, its plan).
- MCP: plain errors: a wrong reader names the forms it takes, a plan limit says `Your plan allows up to N spaces.`, a suspended organization is not named by id, and a missing permission says to ask an admin.
- MCP: a customer no longer sees the control plane in `capabilities`, the operator's agent catalog in `recommend`, or `values.yaml` in `list_sources` and its errors.

## [0.14.10] - 2026-12-24

### Fixed

- A customer can make a space readable by everyone (`*`) again, in the console and over MCP.
- The access description in the MCP tools no longer lists a `role:` reader.
- The status beside an organization's handle is a badge, and the plan figures draw the same borders in every cell with the last row filling the width.

## [0.14.9] - 2026-12-24

### Changed

- Request Limits no longer shows limits for single agents; the page is the limits form and today's usage.

## [0.14.8] - 2026-12-24

### Changed

- Request Limits saves a changed value by itself, so the save bar is gone, and the limits of single agents are one table with a row for each agent.

## [0.14.7] - 2026-12-24

### Changed

- The sidebar shows Organizations with a buildings icon and the Controls group with a sliders icon, so no two entries share one.

## [0.14.6] - 2026-12-24

### Changed

- The plan summary shows what happens at a limit in an information icon beside the figure, instead of a line of text below it.

## [0.14.5] - 2026-12-24

### Changed

- Console: for a hosted organization, Guardrails and Request limits sit in a new Controls group of the navigation; self-hosted installs keep Guardrails under Security. Request limits is one page with tabs (Overview, Edit, Agents, Usage): the limits in force with where each comes from, the plan and an Upgrade plan link for the owner, the form in fixed columns, single agents with their own limits, and today's use against each limit. `limits/edit` and `guardrails/limits` lead there. Demo: `?persona=customer` or `VITE_DEMO_TENANT=1` opens the console as a customer's admin, with custom limits, agent overrides, a content chain and usage near and at its limits.

## [0.14.4] - 2026-12-24

### Changed

- Internal clean-up: unused code, helpers, console components and styles are removed and repeated logic is shared. Behaviour is unchanged.

## [0.14.3] - 2026-12-24

### Changed

- Console: Request limits is its own page under Security for every member of a hosted organization (`limits`; the old `guardrails/limits` address leads there). Each figure is the limit in force, marked Set by you or From your plan, with the plan's ceiling shown only when it differs, in an even grid. The edit form lines up every limit in fixed columns (what it is, the number with the plan value as its placeholder, what the plan allows), shows errors under the field, keeps Save, Discard and Reset to plan values in a bar that stays in view, and lists single agents in their own card. The Guardrails page keeps Always on and the Content chain.

## [0.14.2] - 2026-12-24

### Fixed

- The console's top bar no longer shows a live dot; live updates keep running without it.
- The Organizations list shows an organization's handle only when it differs from its name.
- Warning and off states in the usage view and the guardrail chain read clearly on light backgrounds, and every organization guardrail change checks for an admin first.

## [0.14.1] - 2026-12-24

### Added

- Guardrails for each organization on a hosted gateway: an organization's admin edits its own request limits (requests per minute for the organization and per agent, tokens per day per agent, tokens per answer, searches per day, and limits for single registered agents), each at or under the plan, which is shown beside every field; a value above it is refused with "Your plan allows up to N.". The admin also picks which checks run on answers, in what order and with which settings (personal data masking, IP address masking, hidden text and markup removal, link safety with trusted sites, prompt injection check, blocked terms, length limit). Secret masking, space and document access and the boundary between organizations always run and cannot be removed; checks that need models or outside services are not offered. Settings apply only to the organization's own requests and content, are cached per organization and cleared on change, and a setting that cannot run falls back to the platform's chain. API under `/cx/v1/admin/console/guardrails/org` (read, `PUT /limits`, `PUT /chain`, `POST /reset`), each change audited. Console: the Guardrails page, a Request limits page and a Content chain page with reordering, Save, Discard and Reset to defaults; members see the settings read-only. Self-hosted installs keep their gateway-wide guardrails unchanged.

## [0.14.0] - 2026-12-24

### Added

- Groups: an organization's admin makes groups of its users, its registered agents and other groups (sub-groups), up to 5 deep, 200 direct members each and 50 per organization; a cycle is refused. API under `/cx/v1/admin/console/groups` (list, create, read, change, delete, and `/choices`), each change audited. A space whose read or write list names `group:<name>` lets in every member of that organization's group and of its sub-groups. Deleting a group takes it off the spaces and groups that name it, and is refused when a space would keep no reader. Console: a Groups page under Security, with members picked by tab (Users, Agents, Groups).
- Console: live updates. Every page refreshes by itself when its data changes (spaces and document ingest, sync status, agents and tokens, organizations, members, invitations and the invitation banner, groups, module install jobs, usage and plan changes from the control plane), with a status dot in the top bar (Connected, Reconnecting) and a bell notice for a new invitation or a plan change. `GET /cx/v1/admin/console/events` is now open to every signed-in person and only carries their own organizations: one `change` event per write, `{topic, org, ts}` with no data, an `id` per event and `Last-Event-ID` replay, a heartbeat every 15 s and at most 3 streams per session. Replicas share events through Valkey (`cache.store`); without it a replica updates its own streams. A hidden tab pauses its stream and refreshes once when shown again; after two failed connections the console refreshes every 30 s until the stream is back.
- Console: a Plan and usage tab for your organization, and a Plan summary on the Overview: each limit with what is used, what happens at the limit, and an Upgrade plan link for the owner (members are told whom to ask). `GET /cx/v1/admin/console/usage` answers for the caller's own organization only.

### Changed

- For a customer, space access offers only the organization's own groups, users and registered agents, with no typing, no `*` and no roles; token groups are only the organization's groups. Self-hosted installs keep free entry.
- A signed-in person shows as `user:`, never `agent:`, in access lists and suggestions. A customer's Agents page lists only registered agents, and access suggestions no longer include callers only seen in the log (self-hosted keeps both).
- Console: no organization switcher or empty organization section before a first organization exists.
- Console: usage shows as figures (used, of the limit, a warning from 80 percent) everywhere; every progress bar and meter is gone, and the copy check refuses them. The middle dot is no longer a separator anywhere, and the copy check refuses it.

## [0.13.5] - 2026-12-24

### Fixed

- A token of any kind still bound to a tenant's hidden root (a signed token, or one the control plane minted there) now acts in that tenant's first organization, unchanged and without re-issue, and is refused with the onboarding message while the tenant has none. `/control/agents` and the registered agents list report it under that organization, never the root, and a token minted for a hidden root is issued inside the first organization.

## [0.13.4] - 2026-12-23

### Fixed

- A tenant's root is always hidden, never kept as an organization. Whatever a root still holds (spaces with their documents, and live agent and personal tokens) moves to the person's first organization, or to one made for them on the starter plan and named from the old name ("<Name>'s organization"), and their session follows. Tokens keep their secret and subject; only their organization changes. This runs for every tenant at start and again at each sign-in and console load, and does nothing once done. Memories an agent wrote while bound to the root stay under the root.
- Console: the Organizations page lists only organizations (name and handle, plan, status), with the account owner's email and the "n of 3 organizations" meter above the list; the Usage column is gone. The phone menu fills its drawer edge to edge and top to bottom, its list scrolls and its footer is never cut off; the console smoke check opens it at 360, 390 and 768 px.
- A space made in the console kept its organization only until the gateway restarted; it now keeps it across restarts (a saved organization that no longer exists falls back to the default).

## [0.13.3] - 2026-12-23

### Changed

- A tenant is the account, not an organization. A person's first sign-in makes a hidden root (`u-` and 12 hex characters) that holds their organizations and nothing else: it is never listed, chosen, counted or billed, and a session bound to it can do nothing but create the first organization. The console opens on onboarding until the person has an organization, and again after they delete their last one. `POST /cx/v1/console/onboarding` with a name makes that first organization on the starter plan (Basic, id `free`) and moves the session into it; later a name renames the current one. `GET /cx/v1/console/me` no longer names the root: `tenant` is `{owner, onboarded, limit_orgs, orgs, needs_org}`, `memberships` lists only organizations, `home` is the person's first own organization and `org` is null while they have none.
- Console: until a person has an organization it shows only onboarding, whose step 1 is "Create your first organization", and the Account page. The Organizations page, switcher, organization page, Account and the getting-started checklist list and count only the person's organizations ("2 of 3 organizations", "You can create up to 3 organizations."), with no "Main" badge; a new organization sits beside the others. The copy check now also covers the sign-in and onboarding pages and refuses "workspace" and a "Main" label anywhere in the console.
- The organization cap is the tenant's setting, `identity.sso.tenants.max_orgs` (default 3), counting only the organizations a person created; a plan's `orgs` limit is ignored and the starter plan no longer carries one. The fourth organization is refused with `429 quota_exceeded`, "You can create up to 3 organizations.". New organizations go beside the others in the tenant, each with its own plan.
- Control adapter 3: `/control/orgs` and `/control/tenants` mark the root with `hidden` and `kind` (`root` or `org`); a hidden root shows an empty `plan` and `billing`, `limit.used` and the new `org_count` count only visible organizations, and `limit.orgs` and the new `max_orgs` on each tenant row are the tenant's cap, each organization entry carries `documents` beside `spaces`, and the manifest adds `max_orgs` and keeps the `orgs` limit key.
- Tenants made before this settle lazily at the owner's next sign-in or console load: an empty root is hidden and a session bound to it moves to the first organization, or to onboarding; a root holding spaces or live agent tokens stays a visible organization, renamed from "workspace" to "organization", so nothing in it is lost.

## [0.13.2] - 2026-12-23

### Fixed

- Agents lists showed people. `GET /control/agents` and the console's Agents page counted every caller in the audit log, so a person's console session, sign-in, personal token or app sign-in appeared as an agent. An audit record now carries `kind` (`session`, `personal` or `oauth`) when a person made the call, and both lists skip those records and any caller who is a known person; agent tokens and service callers stay.

## [0.13.1] - 2026-12-23

### Changed

- Plan names: the plan `free` is named Basic, `basic` Standard and `pro` Ultimate. Plan ids, limits and stored data are unchanged; an organization saved with a plan's old name reads its new one. The console, `GET /control/manifest`, `/control/tenants`, `/control/orgs` and `quota_exceeded` messages show the new names.
- A tenant has no plan: only its organizations do. `GET /control/tenants` rows drop `plan` for `limit` (`orgs`, `used`), and each organization keeps its own `plan`. The Organizations page names the main organization's plan when it shows the organization cap, and the limit reads "organizations, the main one included".

### Fixed

- Listing modules (`GET /cx/v1/admin/console/modules`, `GET /control/modules`) took about 20 seconds when the modules folder sits on a slow disk such as an object store mount, so the control plane timed out on its Plugins page. Each listing looked up the gateway's own version once per published module version and every module's install state once per row, each lookup walking every folder on `sys.path`; it now looks each module up once, in parallel, reuses the result for two minutes, and forgets it as soon as a module is installed, updated or uninstalled here.

## [0.13.0] - 2026-12-23

### Added

- Members. A person keeps the tenant their own sign-in made, and joins other organizations by accepting an invite: `GET /cx/v1/console/invitations`, `POST /cx/v1/console/invitations/accept|decline` (verified email only, accepting twice is the same membership). `POST /cx/v1/console/switch` reissues the session inside one of their memberships, with that membership's role; anywhere else is 403. `GET /cx/v1/console/me` adds `home`, `memberships`, `invitations` and, for an organization's owner while a control plane is connected, `billing_url`.
- An organization's admin manages its people: `GET /cx/v1/admin/console/orgs/{id}/members`, `PUT|DELETE /cx/v1/admin/console/orgs/{id}/members/{uid}` (a member may leave on their own; the owner's row never changes). Removing a member ends their console sessions in that organization. `GET /cx/v1/admin/console/orgs/{id}` is one organization's detail: what it holds against its limits, today's use, billing and children.
- Invites are per email and organization, so one person may be invited to several; a second waiting invite to the same organization is 409, and an invite may make someone an admin. `DELETE /cx/v1/admin/console/invites/{email}?org=` withdraws one.
- Control adapter 3. `GET /control/manifest` says `adapter: 3`, `people`, `org_billing`, `agents_registered`, `intelligence` and the intelligence feature names. `GET /control/people/{uid}` is what one person sees, and `DELETE /control/people/{uid}?purge=true` deletes them and their tenant (409 without `purge` while it holds spaces; an unknown person is `deleted: false`). `GET /control/tenants` lists each member with their relation and each organization's plan and billing. `GET /control/agents` adds `registered`, the agent tokens issued here per organization. `PUT /control/orgs/{id}` takes `billing` (kept when left out). `GET /control/intelligence` and `PUT /control/intelligence/features|policies` are the operator's view. `POST /control/connect` takes an optional `gateway_id`. Adapter 2 control planes keep working.
- Intelligence per organization: a plan's `features.intelligence_features` turns single features off for its organizations, and `features.intelligence: false` all of them (`plan_required` for one that is asked for). Decisions record their organization, and the provider tokens they use are metered per organization and day as `intelligence_tokens`.
- Console: each organization has its own page (Overview against its plan's limits, Members, Settings), opened from a shorter Organizations table (organization, plan, status, usage); suspend and delete moved to that page. An Account page replaces Settings (profile, organization, invitations, memberships, tokens, apps, sign out; `/settings` still opens it), the account menu adds Account, Billing and Switch organization, the organization switcher lists memberships, and a banner shows invitations waiting.
- `scripts/check_copy.py`, run by `make check`: every console empty state has a title of 2 or 3 words, one sentence of at most 6 words and one action; the Organizations table has at most 4 columns; the page title is Context Gateway; the word workspace is gone from the console.
- `GET /cx/v1/console/config` says where the identity provider answers, for the sign-in pages; the console's `connect-src` allows that origin. The first sign-in records `terms_accepted_at`, and a person's name falls back to their given and family names.

### Changed

- Console empty states are shorter, and each offers the action that fills it.
- A customer of a hosted gateway (tenants on, or a control plane connected, and bound to an organization) sees product wording only: no module, library, setting, environment variable, provider or model names, and "Not available yet" where something cannot run. The guardrails, space and Playground calls return the same reduced detail to them, the Playground's Ask tab is gone for them and `POST /cx/v1/admin/console/playground/ask` and `/cx/v1/me/ask` answer 404. The control plane's own identity never shows in their agent, audit or token lists. A plain install keeps its full detail.
- Console descriptions are plain and at most 8 words; `scripts/check_copy.py` also refuses jargon in them and operator wording on the pages a customer opens.
- Every organization has its own plan. A new child organization starts on the starter plan (Free) instead of taking its parent's; one saved without a plan still reads its parent's. Only the `orgs` limit is the tenant's, from its top organization.
- An invite no longer replaces the invited person's own tenant at sign-in: everyone who signs in gets their own, and people an invite placed before keep that organization as a membership. A new tenant's top organization is named "Ada's organization".

## [0.12.0] - 2026-12-23

### Added

- `identity.sso.tenants` (off by default, so a plain install is unchanged). On, a person's first sign-in makes their own workspace: a top-level organization `u-` plus 12 hex characters of their key, with no approval step, the same one at every later sign-in. They are its admin and their session, personal and app tokens are bound to it, so the gateway's own pages stay closed to them. `identity.sso.tenants.plan` is its starter plan until a control plane sets one; left out, the built-in Free plan. People with a gateway role at the provider get no workspace, as before.
- The plan limit `orgs`: how many organizations a tenant may have, its own included. The console's Organizations page creates child organizations up to it, and one more is refused with `quota_exceeded` (429). The plan `free` (named Free) joins `basic` and `pro`.
- Invites: a tenant's admin invites an email into one of its organizations as developer or member (`GET|POST|DELETE /cx/v1/admin/console/invites`, 14 days). At their first sign-in the person joins it instead of getting a workspace.
- A first-run onboarding in the console for a new workspace: name it, add organizations, then the next steps; Overview then shows a Getting started checklist. `GET /cx/v1/console/me` has `tenant`, and `POST /cx/v1/console/onboarding` names the workspace and finishes it.
- Control adapter 2. `GET /control/manifest` says `adapter: 2`, `tenants`, `module_jobs` and `agents`, and lists `orgs` among the limits. `GET /control/tenants` lists the workspaces people made by signing in, with their owner, organizations, members and invites, for a control plane to adopt. `GET /control/orgs?root=` lists one organization and what is inside it, and every organization says its `owner`, `created_at` and `origin`. `GET /control/agents` lists the agents seen in the audit records, by organization.
- Module installs in the background: with `Prefer: respond-async` (and an optional `Idempotency-Key`), `POST /control/modules/{install,update,uninstall}` and the console's module routes answer 202 with a job, polled at `GET /control/modules/jobs/{id}` (or `GET /cx/v1/admin/console/modules/jobs/{id}`), and `GET /control/modules/jobs?state=running` lists them. Jobs are kept with the organizations, so any replica answers; a file lock beside the installed modules lets only one pod run pip at a time; a job whose pod stops for 60 s reads as failed with `lost`. A second module while one runs is refused with 409. Without the header the call is synchronous, as before. The console installs this way and no longer waits on one long request.

### Changed

- A tenant's admin, bound to its own organization, may work inside one of its own children with `X-CX-Org` when a control plane is connected or tenants are on; an organization outside its own is ignored. A platform admin is unchanged, and so is an organization admin on a plain install.
- While a control plane is connected, a tenant's admin may rename its own organizations and add or delete child organizations in the console; statuses and top-level organizations stay the control plane's. A control plane's `PUT /control/orgs/{id}` keeps an organization's owner, creation time and origin.
- The Organizations page shows each organization's real plan, inherited from its parent, instead of always Basic.
- Organizations another replica saved are read again within 30 s, and at once when a token names one this replica does not know yet.

## [0.11.1] - 2026-12-23

### Changed

- The container image is `ghcr.io/context2/cxt2/gateway` (it was `ghcr.io/context2/contextgw`). The old name keeps its existing tags and gets no new ones. Update `docker pull`, Kubernetes and containerd references.

## [0.11.0] - 2026-12-23

### Added

- `console.base` sets the path the console is served under: `/console` by default, unchanged, or `/` to serve the same build at the root of the host (`/`, `/login`, `/callback`, `/authorize`, `/device`, `/assets/...`). Sign-in redirects, the default SSO redirect URI (`{origin}{base}/callback`, register it at the provider), the login cookie's path, OAuth consent and device URLs follow it. The page learns its base when served, so one build works under either. At the root, an old `/console/...` address redirects to the same page without the prefix, and an unknown path under `/cx/`, `/.well-known/`, `/mcp`, `/a2a`, `/oauth/` or `/v1/` is still a JSON 404.

## [0.10.0] - 2026-12-22

### Added

- Organizations are back, with a hierarchy: an organization has a handle, name, description, parent, logo and status, and keeps its spaces, tokens, agents, memories and audit records apart from every other. An admin reaches the organizations inside its own, never a parent or a sibling. A plain install is unchanged: one `root` organization. `orgs`, `default_org`, a space's `org`, an `org` claim on tokens, and an Organizations page in the console.
- A control plane adapter, so a separate service can run the gateway for many customers. Set `control.issuer` and `/cx/v1/control` appears; once the control plane connects, the gateway enforces organizations and plans and counts usage by itself. It creates organizations and plans, mints an organization's first token and reads daily usage. Plan limits: spaces, tokens, documents, requests per minute, searches, context tokens and intelligence calls per day; features: intelligence, memory and connectors. Errors `quota_exceeded`, `plan_required` and `org_suspended`.
- `control.console_host` opens the console at the root of its own host.
- `expose.docs` and `expose.discovery` turn off the OpenAPI document and its page, and the discovery document and agent card under `/.well-known`. A managed deployment turns both off, so its callers are given what they need and not a map of the service. Both are on by default.
- The control plane can manage modules and the process: `GET /control/modules`, `POST /control/modules/install`, `/update` and `/uninstall` (the same checks and marketplace as the console), and `POST /control/restart`. While a control plane is connected the console refuses to install, update or uninstall a module. `GET /control/models` lists what each organization's plan names, and `DELETE /control/orgs/{id}?purge=true` removes an organization's spaces with it.
- An Organization selector in the top bar for admins, listing top-level organizations, and a way to make one the default. A plan id is any handle; `basic` and `pro` keep their names.

### Fixed

- On a managed gateway a decision no longer names the provider or the model behind it, and the console's Organizations page no longer lists the models a plan names. A customer never learns what runs underneath.
- `PUT /control/orgs/{id}` keeps every field the call does not send, so a call that names only a plan no longer reactivates a suspended organization or drops its parent.

### Removed

- The Dependencies card on the Overview, and the demo buttons in the notifications panel.

### Changed

- Settings and records that span every organization (modules, models, runtime, guardrails, users, traces, quality, events, intelligence settings and decisions) belong to callers with no organization, or in `root`, not to an organization's admin.

## [0.9.5] - 2026-12-21

### Added

- More intelligence, all optional and under the same rules (a provider never grants access, only authorized content is sent, suggestions are reviewed): rerank of search results by a provider's rating, query intent and complexity with a plan for how to search, a knowledge-gap report of searches that found nothing (terms only, never the query), a contradiction scan across documents, related terms for a query, passages chosen to fit a token budget, freshness and source-trust ratings, a suggested sensitivity, space trust and owning team for each document with flags for email addresses, secrets and card numbers, next-step recommendations, an advisory tool-call check, a provider's second opinion beside the guardrails that can only add a review, memory curation, personalization from the caller's own memories, a judge, consistency and threshold-tuning tools for measuring the decisions themselves, and the MCP tools `expand_query`, `next_step` and `check_action`.
- The console edits policy thresholds and confirms or rejects reviews.
- The console turns each intelligence feature on or off, and `PUT /cx/v1/intelligence/features` does the same for an administrator. The choice is stored and wins over `intelligence.features`.
- Auto discovery for agents: turn it on when issuing a token or on the agent's Auto discovery tab, and a search that names no space is routed to the right spaces first, with `routing` in the result. It never widens access, works without a Typesafe key, and falls back to searching when routing fails or is unsure. Per agent: the spaces it may choose among, what to do when unsure, and whether it also gets query intent, relevance scoring, the evidence check, one retry with related terms, a risk signal, personalization and next-step hints. `GET` and `PUT /cx/v1/agents/{agent}/discovery`, and a `context_routing:<agent>` policy.
- Settings for all of it under `intelligence`: `rerank`, `query_intent`, `memory_curation` and `personalization` start off, because each costs a provider call per request.

### Fixed

- Agent routing also offers the agents named `agent:<name>` in a space's access list, described by their spaces, so `intelligence.agents` is only needed to describe them.
- Tests and their old-schema setups use the upper-case table names of 0.9.4.
- A policy named for a space or agent with a hyphen, such as `context_routing:dev-assistant`, kept its hyphen out of the lookup key; the name after the colon is now left as written.
- Small Models (`onnx` 0.1.9) works with tokenizers 0.22 and 0.23 as well as 1.x, so it installs beside Vector Search and the Injection Classifier no longer fails with "cannot share tokenizers".
- Installing, updating or uninstalling a module reports its result in a toast, not on the module's card, and a request the gateway does not answer says so in plain words.

### Changed

- The Intelligence page of the console is redesigned with tabs for the overview, reviews, decisions, usage, features and policies.
- The CI line budget for the core is 7500 lines.

## [0.9.4] - 2026-12-21

### Added

- Intelligence, optional and off by default (`intelligence.enabled`): decisions beside retrieval under policies the gateway owns, with Typesafe's Jev as a provider and deterministic rules as the default and the fallback. It routes a query to the spaces the caller may read (`discover`), suggests a category, space and metadata for each ingested document and flags near duplicates and outdated ones, scores the relevance of authorized candidates, checks whether evidence is sufficient and consistent, recommends agents, tools and sources, gives advisory risk signals, and recommends documents for review. Providers never grant access, suggestions never move or publish a document, and every decision is recorded without its content.
- REST under `/cx/v1/intelligence`, the MCP tools `discover`, `recommend`, `check_evidence` and `assess_risk`, versioned decision policies per type and per space, a review queue, usage, latency and cost per agent, and an Intelligence page in the console.
- A space's `topics`, which steer intelligent discovery.

### Changed

- PostgreSQL tables and columns are upper case (`CONTENT.DOCUMENT_ID`, `TOKENS.JTI`). The first start renames the lower-case tables of 0.9.3 and earlier, with their rows, columns and indexes. Stop old replicas before starting the new version, and quote the names in SQL.

## [0.9.3] - 2026-12-20

### Changed

- The console's loading mark is the classic `| / - \` spinner, in place of the ASCII ring. It is one size, 28 px, and always in the middle of what is loading: a whole page, a card or a table. It turns slowly, never frozen, when the system asks for reduced motion.

### Added

- `deploy/kubernetes` and `deploy/kubernetes-observability`, Kustomize overlays for any Kubernetes cluster, k3s included: Traefik ingress, cert-manager certificates, and OpenObserve for traces, audit events and metrics. A `deploy-kubernetes` workflow deploys them, and a guide in the documentation covers it. The `deploy` workflow is now `deploy-containerd`.

## [0.9.2] - 2026-12-20

### Changed

- The license is now proprietary, with all rights reserved by CXT2. Versions up to 0.9.1 stay under the Apache License 2.0 for the copies already received, and the CXI specification in `spec/` and `CXI.md` stays Apache 2.0. Source files carry `LicenseRef-CXT2-Proprietary`, and the eleven modules with a connector or a license field in their wheel are rebuilt, each with a new patch version.

### Fixed

- Settings shows one loading mark, not two, and the empty state of the Apps page no longer leaves a word alone on its second line.

## [0.9.1] - 2026-12-20

### Fixed

- The OpenObserve pod started by the containerd deploy joins the `contextgw` cgroup like the gateway's, on hosts whose `crictl` has no `runtime-config -o`, so `crictl` no longer warns `cgroup_parent is not set`.

## [0.9.0] - 2026-12-20

### Added

- The containerd deploy runs OpenObserve beside the gateway when the `ENABLE_OBSERVABILITY` repository variable is `true`, wires the gateway to it, stops it when the variable is anything else, and posts its sign-in to the `GOOGLE_CHAT_WEBHOOK` secret when it starts.

### Removed

- The empty `postgres`, `valkey` and `otel` install extras: PostgreSQL, Valkey and OpenTelemetry are in the base install, so `pip install 'contextgw[postgres]'` and the others now warn that the extra does not exist. Install `contextgw` alone.

### Changed

- Metrics go over OTLP to `telemetry.otlp_endpoint`, with the traces and audit events, instead of Prometheus. `/metrics`, `metrics.port` and the `prometheus-client` dependency are removed, and the series are named `contextgw.requests`, `contextgw.request.duration` and so on. The `metrics` extra now adds process series (CPU, memory, garbage collector). The bundled collector forwards a `metrics` pipeline.
- The console's page, section and plugin icons are Phosphor icons in the fill weight. The licensed Auth0 identicons are gone.

## [0.8.0] - 2026-12-19

### Changed
- Vectors live in PostgreSQL, in pgvector, and Qdrant is gone. The `content` table gets an `embedding` column with an HNSW cosine index, written in the same transaction as the row. The database needs the pgvector extension (Neon, Supabase, RDS, Cloud SQL, Azure and the `pgvector/pgvector` image have it). After the upgrade every sync first embeds the rows that have no vector, so search is keyword-only for a row until then, and several replicas share the work. `cx store check` now counts the rows with no vector, and `--repair` embeds them. The compose files, CI, the Kubernetes manifests and the deploy workflow no longer have Qdrant, and the `pgvector/pgvector` image replaces `postgres`.
- `cx console-link` is now `cx link`, and `make console-link` is `make link`. The old names are gone.

### Removed
- `storage.qdrant_url`, `storage.qdrant_api_key` and `storage.qdrant_collection`. A `values.yaml` that still sets one stops startup with a message. The `QDRANT_URL`, `QDRANT_API_KEY` and `QDRANT_COLLECTION` environment variables, the `QDRANT_*` deploy secrets and the `contextgw[qdrant]` extra are gone.

### Fixed
- The metrics module no longer makes importing the store before the guardrails fail with an import cycle.

## [0.7.17] - 2026-12-19

### Added
- Prometheus metrics, off by default. Set `metrics.enabled: true` to serve them at `/metrics` for an admin token, or set `metrics.port` to serve them on a port of their own with no token. They count operations by result code, time them, and count returned tokens, cache lookups, guardrail flags and policy denials, with bounded labels. They need the `metrics` extra (`pip install contextgw[metrics]`), which the image carries.

## [0.7.16] - 2026-12-19

### Added
- Console: toasts for the result of an action, and a notification bell with the recent ones. Toasts stack with the newest in front, open when hovered or focused, can be swiped away, and hold their time while open. An action that takes longer than a moment shows a loading toast that turns into its result. The bell groups notifications by day, with All and Unread tabs, and opens the page a notification is about.

### Changed
- Console: the page loader is a true circle on any font, and its centre is empty.

## [0.7.15] - 2026-12-19

### Security
- The image bundles NATS 2.14.11, Open Policy Agent 1.23.3 and the OpenTelemetry Collector 0.167.0, on a newer Python base image. The previous builds carried Go standard library and `golang.org/x/net` vulnerabilities (CVE-2026-97044 and related) and a `shadow-utils` vulnerability (CVE-2026-150246) that the image scan rejects.

### Added
- Retention: `storage.audit_retention_days` removes old audit lines, with an optional `audit_retention_days` per space, and a sweep every `storage.retention_interval_hours` also removes memories past `memory_ttl_days`. `cx retention run [--dry-run]` runs it on demand.

### Changed
- The audit log keeps 7 days by default. About a minute after the first start on this version, lines older than 7 days are removed and cannot be recovered. Set `storage.audit_retention_days` higher, or to `0` to keep everything, and back up the audit file first if you need the old lines. Memories are unchanged: `memory_ttl_days` stays off.
- `memory_ttl_days` now applies to every owner on the sweep. Before, a memory expired only when its owner next read their memories, so an owner who stopped using the gateway kept theirs. A deployment that sets `memory_ttl_days` will remove those older memories after upgrading.

## [0.7.14] - 2026-12-19

### Fixed
- ONNX embedders, rerankers and the injection classifier start on tokenizers 1. That release removed `enable_truncation` and `enable_padding`, so CI and the 0.7.13 container died while loading the saved guardrail chain and the deploy rolled back to 0.7.12.
- CodeQL no longer fails the run by uploading results. This private repository has no code scanning, so that upload is rejected.

### Changed
- The containerd deploy no longer posts to Google Chat.

## [0.7.13] - 2026-12-17

### Changed
- Empty states show icons instead of ASCII art, and the loader is a ring of characters in place of the flame.
- Dependencies: Valkey 9.2 in the image, the Open Policy Agent image, typer up to 0.30, and the Inter font in the console and the docs site.

## [0.7.12] - 2026-12-14

### Fixed
- CI passes again: the Python line budget for the core is 3600 until 1.0, up from 3500, which the MCP tool filtering and timeouts had outgrown.

## [0.7.11] - 2026-12-14

### Fixed
- The image no longer carries pip's bundled SBOM, which image scanners read as an installed setuptools 70.3.0 with a known vulnerability. setuptools itself was already removed.
- The CodeQL workflow has the `actions: read` access its analysis step needs.

## [0.7.10] - 2026-12-14

### Added
- MCP: an `ask` tool returns ready-to-cite context and its sources in one call, so a model that picks one tool still gets an answer.
- AGENTS.md describes the repository, its conventions and the release steps for AI coding agents.
- `limits.mcp_tool_timeout` (default 25 seconds) bounds every MCP tool call. A slow call returns an error that says what to retry with, and never hangs the agent.
- `pipeline.startup_sync` chooses whether the gateway indexes behind a running server (`background`, the default) or before serving (`wait`).

### Changed
- MCP: `tools/list` offers each caller only the tools they can use. Writing tools need a writable space, and the space and source tools need a role or token that manages spaces.
- MCP: the server instructions lay out the workflow (ask, or search then fetch_document), and every tool description says when to use it and what to call next.
- The gateway answers at once on start. The first sync and the model warm-up run in the background, so MCP clients no longer time out while it starts.
- A request to `/mcp` is verified once. The tools reuse the caller found at the door instead of checking the token again.

### Removed
- The Daily quota figure from the top of the Agents page. Each agent's own limit stays on its row and page.

## [0.7.9] - 2026-12-14

### Changed
- The empty-state pictures are drawn in grey characters with the hot ones in the gateway's gradient, like the loading flame.
- The documentation site is brought up to date with the gateway: sign-in and tokens, roles, the console, the CLI, configuration, the REST API and the connectors, with removed features and duplicated text taken out.

## [0.7.8] - 2026-12-14

### Changed
- Empty states show a small animated picture drawn in shaded characters, one for each kind of list, instead of a static icon. It stays still when the device asks for reduced motion.
- The Apps description is one short line.

### Fixed
- The Agents page lists only agents. People signed in through single sign-on, their personal tokens and the apps they allowed no longer appear as agents.

## [0.7.7] - 2026-12-13

### Changed
- The phone menu is the desktop rail's own list: the same sections that open and close, the same icons, and a Documentation link, in a drawer that fills the screen height and respects the device's safe area.
- Creating a space no longer shows Connectors. Add them from the space after it exists.
- The console fills the visible screen height on phones, below the browser's address bar.
- Token details read as plain text, with commas and no dot separators, on the Connect page and an agent's tokens.
- The Groups fields on Connect, an agent's access and the Access check suggest the groups spaces grant and people hold, so nobody has to remember them. A person who is not an admin sees their own groups.


## [0.7.6] - 2026-12-13

### Added
- Settings has My apps: the apps you allowed to use the gateway as you, with Remove, which ends their tokens at once.
- The consent screen has a checkbox for each scope, so a person may allow fewer than the app asked for. A refresh can ask for fewer scopes, never more.
- Consent is recorded: who, which app, which scopes, when, and a 90-day expiry.
- The authorization response carries `iss` (RFC 9207), and the metadata advertises it and a `jwks_uri`.
- Audit records for register, consent, device approval, refresh and revoke, each with the app, scopes and consent id.

### Changed
- An app that names no scope gets `cx:search` only, not every scope.
- The consent screen marks an app that registered itself as unverified and shows when it was first seen.
- A refresh token used twice within 20 seconds is a retry, and gets new tokens. Later reuse still ends the whole family.
- The Graph has no side drawer: a document or section opens the document page.
- The My tokens description is shorter.

### Fixed
- Apps that never asked for a token are dropped after 7 days, and a gateway takes at most 100 new apps a day, so open registration cannot fill it.
- Expired refresh tokens and used markers are purged.
- A malformed JSON body on the consent and device answers gives a 400, not a 500, and the device code check is limited to 10 tries a minute.

## [0.7.5] - 2026-12-13

### Changed
- The Graph shows only what your own grants reach, an admin's included. It used to show every space to an admin.
- A developer sees the Apps page and manages what every agent remembers. The Memories page is gone: memories are on the Agents page, for your own agents or, for a developer, every agent.
- On the Connect page, Acts for user is an admin's field and is hidden from everyone else. Groups suggests nothing made up, and the hints say what each field does.

### Fixed
- A member or developer could widen an agent's groups or permissions by changing its access after issuing it. Changing an agent's access now follows the same limits as issuing a token: no group you lack (one the agent already has may stay), and not `cx:*` or `cx:admin`.
- Forgetting or pinning a memory is limited to the agents you may manage.

## [0.7.4] - 2026-12-13

### Changed
- A member issues tokens and runs the agents they issued. A developer manages every agent and, on spaces they may write, the connectors, files, people and settings; whoever creates a space may write it. Deleting a space, running the Playground as another agent and listing every token stay with admins.
- The Connect page opens for anyone who may issue a token, and shows the limits fields only to those who may set them.
- "My access" and "My memories" are Profile and Memories.

## [0.7.3] - 2026-12-13

### Added
- Guardrails are managed on their own page, Manage Guardrails: the Content Chain (order, remove, save, templates) and a searchable list of every guardrail with a switch. The Guardrails page shows the chain as it runs, read-only.
- The Connect page writes the issued token into every example, so each one copies ready to run, and the token has its own copy field with when it expires.
- The Add connector form has search and category headings, and the docs site's connector pages show each connector's settings.
- Audit records carry the caller's `role`.

### Changed
- Console structure: Playground sits at the top, the section holding Agents, Connect and Apps is Clients, Marketplace is Plugins, and Content Chain, Manage Guardrails and Available Guardrails are in Title Case.
- The sidebar rows are the same size expanded and collapsed, and the Connect agent button is gone from the top bar.
- Status labels are sentence case, segmented controls and pagination are no longer pills, motion respects `prefers-reduced-motion`, and empty states show identicons, not ASCII art. The scrambling titles and ASCII animations are gone.
- The pending-approval and denied screens say who to ask.
- A user's page has Profile and Active sessions only: the Role tab is gone.
- TestRail reads every suite of a project. Bitbucket no longer stores a commit hash as a date.

### Fixed
- Gmail encodes its search, so `&`, `+` and `#` in it no longer break the request.
- Salesforce reads only published Knowledge articles, not drafts or archived versions.
- The Settings page no longer says the token is kept in session storage.
- `scripts/console_smoke.py` checks the pages the console has now.
- `/cx/v1/console/me` and `my_access` no longer return `groups`.

### Removed
- The Test panel on the Guardrails page, and `POST /cx/v1/admin/console/guardrails/try` behind it.
- Unused styles, the `json-api` extra, `marketplace-builds.json` records of connector modules that no longer exist, and the unused `SAMPLE` text.

## [0.7.2] - 2026-12-13

### Added
- The console's Add connector form offers every built-in connector, not only eight: it asks the gateway for each connector's settings (`GET /cx/v1/admin/console/connector-types`), and the gateway checks what is saved against the same list (unknown settings, missing ones, and secrets that are not `env:NAME` are refused).

### Changed
- Every connector has its vendor's mark in the Marketplace and the Add connector form, in the console and on the docs site. Where the vendor has no mark in the icon sets (MediaWiki, Freshdesk, YouTrack, Productboard, XenForo, Fireflies, Gong, Guru, Oracle Cloud Storage), the tile shows its letters.

### Removed
- The "set URL and Model in values.yaml first" note under a guardrail in the guardrail catalogue. Such a guardrail's Add button stays off until it is configured.

## [0.7.1] - 2026-12-13

### Added
- 37 built-in connectors: `bookstack`, `outline`, `mediawiki`, `wikipedia`, `discourse`, `canvas`, `guru`, `linear`, `asana`, `clickup`, `freshdesk`, `testrail`, `youtrack`, `productboard`, `airtable`, `xenforo`, `zulip`, `discord`, `teams`, `outlook`, `gmail`, `email` (IMAP), `zoom`, `fireflies`, `gong`, `hubspot`, `salesforce`, `bitbucket`, `braintrust`, `web` (a crawler), `dropbox`, `box`, `egnyte`, `onedrive`, `google-storage`, `r2` and `oracle-storage`. They read from the source and share each document with the space's readers (or an `acl` you set); they do not copy the source's own permissions, and they were tested against stand-in answers, not the live services. Settings are in the Connectors guide.
- `HttpConnector` gains `get_json`, `send_json` and `graphql`, and `MAX_PAGES` bounds every listing.

### Changed
- Every connector is built in. The connector marketplace modules are gone from `marketplace.toml`: nothing to install, `jsonpath-ng` is a core dependency, and `contextgw.connectors` ships in the wheel. A connector module you installed before stays on disk and is ignored. Feature modules (`onnx`, `nats`, `presidio` and the rest) work as before.
- The sidebar has top-level pages, sections that open and close, and a menu button in the top bar that collapses it to icons, with grayscale identicons from identicons.dev for pages and sections. Badges and buttons are rounder, and Settings drops the Gateway card.
- Sign-out returns to `/console/`, and the console sends a signed-out visitor to the provider's sign-in page. There is no signed-out page. Register `https://<host>/console/` as the allowed logout URL at your provider.

### Removed
- Organizations, and everything that hung on them: the Organizations page and the organization switcher, the `orgs` and `default_org` settings and a space's `org` in `values.yaml` (each now stops startup with a message that says to remove it), `cx token --org` and the `org` on tokens, the `X-CX-Org` header and the organization filter on the audit log and agents. Spaces, tokens and agents all belong to the one gateway. An `org` claim on an older token is ignored, and an `org` saved on a console space is dropped.
- The `owner` role. Its only extra power was deleting organizations, so it was an admin with a longer name. A provider role named `owner`, and an `owner` role already stored on a person, a session or a token, count as `admin`.
- ServiceNow, which can now be reached through the generic JSON connector.

### Changed
- Roles for people come only from the identity provider. The Users page shows a person's role and what it allows, but no longer sets one: the `set_role` action and the role override are removed, and a role the provider drops or changes applies at the person's next sign-in. A person can still be approved, disabled or signed out there.

## [0.7.0] - 2026-12-13

### Added
- Four roles for people: `owner`, `admin`, `developer` and `member`. Every admin endpoint is guarded by a named permission, the console shows only the pages a role may use, and the Users page changes a person's role (nobody gives a role above their own, owners are changed only by owners, and the last owner stays). A provider role named `owner`, `admin` or `developer` gives that role; everyone else is a member. Developers create spaces, connect sources and issue tokens within their own access.
- A People tab on each space gives a named person reader or editor access, and takes it away, without typing grants.

### Changed
- The sidebar has top-level pages, sections that open and close, and a menu button in the top bar that collapses it to icons.
- An admin is a role, not a group. A person is an admin by the provider role `admin` or the Users page, and a token by `cx token <name> --role admin`. Sessions, console links and tokens carry `role`, and the group `admins` is no longer added to anyone.
- The Users page lists people with their role and last login, and a person opens to a page with Profile, Role and Active sessions, where an admin approves, disables, changes the role or signs them out.
- My access no longer lists groups.

### Removed
- The `admin` setting in `values.yaml` and the Admin grants form on the Guardrails page. A `values.yaml` that still has `admin:` stops startup with a message that says to remove it. Tokens made with `--group admins` are no longer admins: issue them again with `--role admin`.

## [0.6.3] - 2026-12-13

### Fixed
- The provider role `admin` makes a person an admin and is no longer also listed as the group `admin` next to `admins`.

## [0.6.2] - 2026-12-13

### Changed
- My tokens is a section of the Settings page, for admins and for everyone else, and no longer has a page of its own.
- The signed-out screen has an icon and clearer words, and the Apps page describes itself in a full sentence.

## [0.6.1] - 2026-12-13

### Removed
- The deploy no longer mints a ten-year admin token or sends it to Google Chat.

## [0.6.0] - 2026-12-12

### Changed
- The gateway's own issuer is the only one that needs no setting: its default name is `contextgw` (or `identity.resource` when set) instead of `https://dev.local`, the audience is `cx` and the keys are made on first use, so `values.yaml` no longer shows an `identity` block. Tokens issued under `https://dev.local` keep working.
- `IDENTITY.md` and the identity docs describe the gateway as the one issuer.
- The PostgreSQL tables are `content`, `members`, `access` and `tokens`, without the `contextgw_` prefix. Existing tables are renamed on the first start with their rows and indexes. Stop old replicas before starting the new version, and give the gateway a schema of its own on a shared database: startup stops with an error if a table of one of these names already exists and is not the gateway's.

### Added
- People sign in to the console with an OpenID Connect application (`identity.sso`): authorization code flow with PKCE, the ID token checked, a session the gateway issues, the provider role `admin` makes an admin and every other role a normal user (a roles claim named by a URL, as Auth0 requires, works), allowed domains and required roles, `auto`, `approval` and `deny` modes for new people, and logout that ends the session at the provider. The console has no sign-in page of its own: an unsigned-in visitor goes straight to the provider.
- Back-channel logout (`/console/backchannel-logout`) ends a person's console sessions when they sign out at the provider, and a person can list and end their own other sessions (`/cx/v1/me/sessions`). A setup guide for Auth0, Keycloak, Entra ID and Okta is in `SSO.md`.
- `cx login`, `cx whoami` and `cx logout` sign in to a gateway from a terminal with a device code (RFC 8628), approved in the browser; the gateway's OAuth metadata advertises the device authorization endpoint.
- Signing keys can be rotated and retired without a restart: `cx keys list`, `rotate` and `retire` (which counts the live tokens signed with the key and needs `--force` to remove one that has some). The public keys are served at `/.well-known/jwks.json`, key changes are audited, and health shows when the signing key is over 180 days old.
- A Users page lists who signed in, with approve, disable, enable, set role and sign out everywhere, and sessions end at once when a person is disabled or their role changes.
- People who are not admins get their own console: My access, My memories and the Playground as themselves (search, and ask the language model as the Models page sets it up). `GET /cx/v1/me`, `GET /cx/v1/me/playground` and `POST /cx/v1/me/ask` serve it.
- The gateway is an OAuth 2.1 authorization server for MCP clients and agent apps: metadata (RFC 8414), dynamic client registration (RFC 7591), authorization code with PKCE and a consent screen, tokens that are the person, rotating refresh tokens whose reuse ends the family, revocation (RFC 7009), and an Apps page. The protected resource metadata names the gateway as the authorization server.
- My tokens: a signed-in person creates personal tokens that are them, with their groups or fewer, for tools such as MCP clients. They last up to 30 days, are shown once, and are revoked by their owner or when the person is disabled.
- `cx console-link` prints a single-use link (five minutes, hashed at rest, audited) that signs one admin in, for the first install and for an outage of the provider.

### Removed
- Publishing modules to a marketplace: `scripts/modules.py upload` and `mirror`, the signing key, the R2 variables, `make modules-upload` and the `publish` extra. Modules ship in the image.
- Settings that were always left at their default: `console.marketplace`, `marketplace_key` and `marketplace_offline` (modules install only from the image, and `cx module` lost `--marketplace` and `--key`), `console.path`, `spaces_file`, `files_root` and `uploads_dir`, `identity.issuer`, `audience` and `jwks` (now an error), and in `identity.sso` the `roles` mapping, `admins`, `default_role`, `claims`, `scopes`, `session_ttl`, `logout` and `console_link`. Only a provider role named `admin` makes an admin, the roles claim is `roles` or one ending in `/roles`, and `cx console-link` always works. `admin` defaults to `group:admins` when the file leaves it out.
- A second trusted issuer: `identity.provider` and a remote `identity.jwks` (a URL, or `auto`) now stop startup with a message that says why. The gateway accepts only its own tokens; agents get new ones from `cx token` or the console, and keep their groups, scopes and organization.
- Signing in to the console by pasting a token: the token field, `POST /console/session` and the token sign-in docs. Tokens still work at every API endpoint.
- Creating agents at an identity provider (the Agents API and app-native sign-in) and everything around it in the console: the provider branch of Connect, provider agents in Tokens and Agents, and the provider badge. Agents are created in the gateway.
- The "Signed Token Verification" entry on the Guardrails page: signature, issuer, audience and expiry are always checked, and it was not a setting.


## [0.5.2] - 2026-12-12

### Removed
- The Evaluation section of the Runtime page, and a few unused exports in the console.

### Added
- The console Playground can run as any agent with working tokens, optionally for one of its users, with that agent's groups and permissions, and a new Ask tab chats with the language model provider using the context that agent may read and remember. The Models page chooses the model (from the provider's list) and sets the Playground's instructions, temperature, max tokens, knowledge, memories and number of sources; each answer shows its sources and the exact prompt sent, and the request can be copied as cURL. A run in the Playground is audited as the admin and is not charged to the agent's rate limit or quota.

### Changed
- The Models page sets the model for the Playground, with its instructions, temperature, max tokens, knowledge, memories and number of sources, and the model can be picked from the provider's list.
- Identity provider tokens say "Not tracked here" and "Set by <provider>" where the Tokens page had a blank, and the Audit Log and Traces show "No space", "System" and "Root span" instead of a hyphen.
- Each token on the Tokens page opens in place, like an audit event: the row keeps the agent, status, last use and expiry, and the opened token shows its groups, permissions, dates, address, limit, organization and IDs, with Renew and Revoke.

### Fixed
- The gateway smoke tests use a signed token (`cx token --jwt`), the Soon badge on the Tokens page passes the contrast check, and the image drops `setuptools`, which the image scan flagged.
- The links that ask to install a module (Quality, and Guardrails templates) open the Modules tab of the Marketplace instead of Plugins.

## [0.5.1] - 2026-12-12

### Added
- `memory_capture: auto` keeps worthwhile user turns in `augment` and the chat passthrough without a `remember` call, in the background after the answer is sent. A worth-keeping check skips chatter, questions, one-off commands and secrets.
- `memory_min_importance` drops minor memories, and `memory_half_life_days` makes unused memories fade while recalled ones are reinforced. With the `llm` planner, faded memories are folded into one digest memory before they are removed.
- Memories can be pinned (console, or `POST /cx/v1/admin/console/memories/pin`) so they never fade or expire, and the Agents page shows each memory's origin, source turn, importance, last recall and recall count.
- In `verbatim` mode a statement that restates a fact (where the user lives or works, their name, `my <thing> is...`) replaces the old one.
- `memory_token_budget` makes `augment` add as many memories as fit in that many tokens instead of a fixed five.
- Tokens record when and from which address they were last used, shown on the Tokens page.
- `identity.token_registry: postgres` keeps issued tokens in a `contextgw_tokens` table every replica shares, instead of `tokens.json`; existing tokens are imported on first use.
- `limits.token_rate_per_minute` limits each token issued here, and `cx token --rate` or `rate_per_minute` in the console gives one token its own limit.
- The Tokens page warns when a token is within three days of expiring.
- The tests run on an in-process store when PostgreSQL and Qdrant are not available (`CX_TEST_STORE=memory` forces it), and there is a golden set for memory.

### Changed
- Tokens issued by `cx token` and the console are short and opaque (`cx_` and 32 characters, 35 in all) instead of a 588-character JWT. Only the token's hash is stored. Earlier JWTs keep working, and `cx token --jwt` issues a signed JWT for AI gateways that verify the signature.
- New tokens last a week by default in the console, down from a month.
- A memory write clears only its owner's cached recalls, and memory recalls are cached per owner.
- The memory logic moved out of the core into `modules/providers`, leaving the core well under its line budget.

### Security
- The bundled NATS server is 2.14.10, up from the end-of-life 2.11, which carried 33 fixable Go standard library vulnerabilities that the image scan now reports.
- The image carries `setuptools` 78.1.1 or later, past a path traversal in the 70.3.0 the scan found.

### Fixed
- The Recent activity list on the Overview page spreads its rows over the card, so a tall chart beside it no longer leaves empty space below.
- The navbar category names no longer have square brackets around them.

### Removed
- An unused console component, constant and CSS rules found by a dead-code scan.

## [0.5.0] - 2026-12-12

### Added
- The release image is signed with cosign (keyless, by digest) and carries an SBOM and build provenance.
- CodeQL scans the Python and TypeScript code, and Trivy scans the built image for fixable high and critical vulnerabilities.
- `deploy/k8s/networkpolicy.yaml` denies all ingress to the namespace and allows the gateway's port 8080.
- Responses over HTTPS carry `Strict-Transport-Security`, and the console's pages `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`.

### Changed
- The CI and security workflows run with a read-only token, every GitHub Action is pinned to a commit and every base and service image to a digest.
- Filters and other checklists use square checkboxes, so they no longer read as radio buttons.
- The Traces description no longer mentions `OTLP_ENDPOINT`.

## [0.4.9] - 2026-12-12

### Fixed
- The CI workflow file and the release checks failed on 0.4.8: a step name held a colon, and two new scripts had multi-line docstrings.

## [0.4.8] - 2026-12-12

### Added
- The console and API send `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` headers, and the
  console's pages a `Content-Security-Policy` (scripts and connections from the same origin only, no framing).
- `scripts/console_smoke.py` and `make console-smoke` open every console page at desktop and phone width, in light and dark, and fail on
  a script error, sideways scrolling or a serious axe accessibility violation. CI runs it, with `make console-lint` (type check, oxlint, stylelint).
- `make doctor` brings the virtualenv up to date with `pyproject.toml`; `make test-local` runs the whole suite against PostgreSQL, Qdrant,
  NATS and Valkey started by Docker; `make release VERSION=x.y.z` bumps the three version files, checks, commits, tags and pushes.
- The Guardrails Test box shows the text before and after the chain, and a previewed template lists its guardrails with the new ones marked.

### Changed
- Tables become one stacked card per row on a phone, so no column or row action sits off screen.
- Small icons (under 16px) are drawn solid instead of as dots. The React and Mantine code load as separate cached chunks.
- The console's stylesheet is split into six files by area, and `Guardrails.tsx` and `Agents.tsx` into a folder of smaller files each.
- Tests that need PostgreSQL and Qdrant skip when those are down (and fail in CI), so the rest run anywhere.

### Fixed
- Accessibility: unnamed icons and dots, the page title's duplicate label, the table row's `aria-expanded`, code blocks that scroll without a
  keyboard stop, and the low contrast of the organization label in the top bar.
- The authorization policy engine, the identity provider metadata read and the PostgreSQL ping log why they failed instead of failing silently.

## [0.4.7] - 2026-12-12

### Changed
- The Guardrails page is one flow: a summary, then Identity, Authorization, Request limits and the content chain as numbered
  stages on a line. Templates are a menu in the chain header that previews a chain in the Test box before you apply it.
  The settings forms match the stage cards, and the Add guardrail drawer is a single divided list.
- Badges and status labels use the interface font in sentence case, with a solid icon, a set height and better contrast.
- Icons on filled buttons are drawn solid, and the organization menu's switch action has its own icon.
- The content chain reads cleanly on a phone.

### Fixed
- The content chain rows picked up the template tag styles and rendered as chips.

## [0.4.6] - 2026-12-12

### Changed
- The guardrail templates are compact rows: name, status and what it is best for on one line, a two-line description,
  and the guardrails in order as small tags.

## [0.4.5] - 2026-12-12

### Changed
- The organization switcher in the console header is the earlier one again: the Organization label above the name.
  Default organizations are still managed on the Organizations page.
- The Add guardrail drawer's title matches the other dialogs, with a short line under it.

## [0.4.4] - 2026-12-12

### Added
- Any organization can be the default, from the organization switcher or the Organizations page, or with
  `default_org` in `values.yaml`. Tokens without an `org` claim and new spaces belong to it.

### Changed
- The organization switcher in the console header is a compact chip with the organization's initial, with its
  default marked and "Make default" in the menu.
- The documentation site follows the console's look (Inter, neutral greys, hairline cards), has a flat header, an
  accordion sidebar that opens only the area being read, and a simpler home page. Page URLs are unchanged.

### Fixed
- The Add a content guardrail drawer lists guardrails in tidy rows again, and drops its `[ guardrails ]` label.

## [0.4.3] - 2026-12-12

### Added
- Git hooks through pre-commit (`make hooks`): conventional commit messages, a secrets scan, lint, no multi-line
  comments, module versions and the catalog, the console's types, and fast tests before a push.
- A quick `checks` job that runs first in CI, and a `verify` job the release waits for: the tag, `pyproject.toml`,
  `src/core/model.py` and the changelog must name one version.
- A commit-message hook and a pull request check that refuse a Claude or Anthropic co-author credit.
- A pull request template and CODEOWNERS.

## [0.4.2] - 2026-12-12

### Fixed
- The website's module catalog is regenerated, so the catalog test passes with the module versions of 0.4.1.

## [0.4.1] - 2026-12-12

### Fixed
- The GitHub, JSON API, SharePoint, Google Drive, S3, Zendesk and ServiceNow modules are 0.1.5, so the image and
  wheel builds pass after their comments were shortened.
- Resetting a space that does not exist answers 400 again, not 404.

## [0.4.0] - 2026-12-12

### Added
- Organizations: spaces and tokens belong to one organization, `root` by default. A token's `org` claim names its
  organization and is all it can see; admins reach every organization and pick one with the `X-CX-Org` header.
  The console has an organization switcher in its header and an Organizations page to create, rename and delete
  them, and `cx token --org` issues a token for one.

### Changed
- The guardrail templates on the Guardrails page are a list, one row each with Try and Apply on the right, in place of
  a grid of cards.
- The Connect page's token form no longer shows "Spaces it will use", and its limits, tokens per day and requests per
  minute, sit side by side under their own heading.

## [0.3.30] - 2026-12-12

### Fixed
- The console's loading flame shows its blue and green from the first half second and for most of each cycle,
  instead of staying grey while a page loads. The outer, cooler characters stay grey.

## [0.3.29] - 2026-12-12

### Changed
- The console loads with a small flame of characters: grey at first, then its hottest characters take the gateway's
  gradient while the rest stay grey. It replaces the mark.

## [0.3.28] - 2026-12-12

### Changed
- The console loads with the Context Gateway mark as an SVG: its two circles start grey and apart, draw together and
  take the gateway's blue and green, and the lens where they meet lights last. It replaces the flame.

## [0.3.27] - 2026-12-12

### Changed
- The console's loading animation is a small flickering flame of characters in the accent gradient, in place of the
  spinning torus.

## [0.3.26] - 2026-12-12

### Fixed
- Summary, chart and activity panels in the console use the same card background as every other card again;
  an earlier release had dropped that rule.

### Removed
- The small row of moving characters beside "Summary" on Overview, Agents and Graph.

## [0.3.25] - 2026-12-12

### Changed
- The console's loading animation is a shaded torus spinning in the accent gradient, centred in the content area,
  with no text beneath it.

## [0.3.24] - 2026-12-12

### Fixed
- The console's loading animation sits exactly in the middle of the content area, across and down, and its label no
  longer shifts as the dots change.

## [0.3.23] - 2026-12-12

### Changed
- The console's loading animation is a large field of drifting characters in the accent gradient, with its label
  centred beneath, in the middle of the space the page will fill. It replaces the request fanning out to the layers.

## [0.3.22] - 2026-12-12

### Fixed
- Cards in the console share one background: Summary, chart and activity panels were a lighter grey than the lists,
  guardrail cards and Overview banner, and code blocks were pure black. They now match.

### Changed
- The loading animation is a request fanning out to the gateway's layers, one after another, drawn in characters.

## [0.3.21] - 2026-12-12

### Changed
- Pages and panels in the console load with one ASCII animation, a request crossing to the gateway's answer, in
  place of the grey placeholder shapes. Small figures still show a loading bar.

### Removed
- The Tables page of the console. The gateway's tables API and the `query_table` and `ask_table` calls are unchanged.

## [0.3.20] - 2026-12-12

### Changed
- The console's Tables page follows the other pages: a search and Cards or Table switch over the list, then a Query
  section and a Results section, like Spaces and Agents, in place of the two-pane workbench.

## [0.3.19] - 2026-12-12

### Fixed
- The console builds again: a stray rule left an unclosed block in its stylesheet in 0.3.18.

## [0.3.18] - 2026-12-12

### Changed
- A token's permissions on the Connect page no longer list the calls each one opens, such as `search` and `list_spaces`.

## [0.3.17] - 2026-12-12

### Changed
- The Connect page issues a token on one page: "1. Token" and "2. Permissions" sit under each other with one Issue
  token button, instead of two steps with a Next button.
- A token's permissions are a list of checkboxes, each with what it lets the agent do and the calls it opens, in
  place of a row of cards.
- Summary, chart and activity panels in the console have rounded corners like the other cards.

## [0.3.16] - 2026-12-12

### Changed
- The console's loading shapes match the pages they stand in for: the Tables page loads as its workbench, and every
  loading bar is square like the characters around it, with round marks only where the real thing is round.

## [0.3.15] - 2026-12-12

### Added
- A token's lifetime in the console can be any length: choose Custom and give hours, days or months, up to the
  gateway's limit of a year. It applies when issuing, renewing and reissuing a token.

## [0.3.14] - 2026-12-12

### Removed
- The numbered step indicator above the token form on the console's Connect page; the footer still shows the step.

## [0.3.13] - 2026-12-12

### Removed
- The animated ASCII scene beside each console page's title, added in 0.3.11.

## [0.3.12] - 2026-12-12

### Changed
- The console's Tables page is one workbench: the tables and their columns as a tree on the left, and the query
  editor with its rows on the right. Run with cmd or ctrl and enter, and click a column to group by it.
- The token form on the Connect page has numbered square steps, a tighter two column form and its action in a footer.

## [0.3.11] - 2026-12-12

### Added
- The console draws a small animated ASCII scene beside each page's title, made for the page: packets crossing the
  gateway on Overview, a request through the guardrail layers, a cursor down the Tables rows, a scrolling Audit Log,
  agents blinking, a query typing itself in the Playground, a trace waterfall, sliders on Settings and more.

## [0.3.10] - 2026-12-12

### Changed
- The console no longer shows the bracketed section label, such as `[ OVERVIEW ]`, above each page's title.

## [0.3.9] - 2026-12-12

### Fixed
- The console's Tables page in table view gets the full width instead of being squeezed into the narrow column beside
  the query, and its result rows are shorter.

## [0.3.8] - 2026-12-12

### Changed
- The console's guardrail catalogue lists each guardrail on its own card, with a count in the search box, what it
  still needs shown as a note, and the ones already in the chain moved to the end.
- The console names its page "Audit Log".

## [0.3.7] - 2026-12-12

### Changed
- The console's guardrail, plugin and file icons are fixed images made of square dots in one colour, replacing the
  animated characters. Vendor marks are unchanged.

### Fixed
- The Overview banner's words no longer sit over its animation; they have their own column beside it.

## [0.3.6] - 2026-12-12

### Changed
- The console draws its guardrail, plugin and file icons in characters, with a light sweeping across them, to match
  the rest of its ASCII look. Vendor marks are unchanged.

## [0.3.5] - 2026-12-12

### Changed
- The console's Tables page puts the tables in a column beside the query and its rows, and shows a scanning line while a query runs.
- The scanning rule under page titles keeps a faint line of characters instead of bare dots.
- The console's Connect page no longer lists "What agents can do"; the permissions step already names each operation.

## [0.3.4] - 2026-12-12

### Changed
- The console drops the grid of hairlines, rails and plus marks around every page, and goes back to plain cards.
- More ASCII motion in the console: a scanning rule under each page title, twinkling stars over the Overview banner,
  an equaliser beside the summary, rippling empty states and a blinking caret on section labels.

## [0.3.3] - 2026-12-11

### Fixed
- A gateway that keeps its data in a bucket starts even when a download from the bucket stalls or fails for a moment:
  each request is retried, with backoff, instead of one timeout among thousands of files stopping the start.

## [0.3.2] - 2026-12-11

### Fixed
- The Docling module installs: the gateway now uses typer below 0.28, the versions `docling-core` accepts, so it no
  longer refuses to share packages with the modules already installed.
- Publishing a module whose dependencies need another version of one of the gateway's own packages fails with the
  package named, instead of locking a module that cannot install.

### Changed
- Each plugin's type in the Marketplace is a badge next to its name instead of text after a dot.

## [0.3.1] - 2026-12-11

### Fixed
- Modules work with Context Gateway 0.3: every module is republished for any version before 1.0, and a gateway
  updates the modules an upgrade blocked from the ones its image ships, when it starts.
- The Presidio module installs: it no longer needs `presidio-anonymizer`, which pins `cryptography` below 51; the
  guardrail replaces, masks or hashes what Presidio's analyzer finds itself.
- A module's note wraps instead of being cut off, and "Not installed" lines up with the other statuses.

### Changed
- A plugin or module that needs an update says so in its status, and the status filter finds them.
- Each plugin's row names its type, so plugins sharing a name, such as the LLM ones, are told apart.
- Connect agent is an outlined pill with the gateway's blue to green gradient on a clear background.

## [0.3.0] - 2026-12-11

### Added
- Tokens expire after 1, 3, 6 or 12 months, or never; the gateway takes `ttl_hours` up to 8760, and 0 for no expiry.
- Renew an agent's token from its page on Agents, choosing how long the new one lasts, as on the Tokens page.

### Changed
- The console runs on Mantine 9, with the newest fonts and Vite.
- Buttons, inputs and chips share one 8px radius and consistent heights instead of pill shapes.
- The token's permission cards are equal height and top aligned, wrapping from five across to one on phones.
- Every table heading is set in the same uppercase mono, sortable or not.
- Quality's scores sit in four equal tiles; a trace's span waterfall and segmented controls scroll inside themselves.
- A space's versions list the newest first.

### Fixed
- The sidebar's icons, current page marker and group separators are centred in the rail.
- Checked boxes show their tick in dark mode.
- On phones: page actions sit under the description, filters are compact, tap targets are at least 40px tall,
  stepper labels no longer clip, and long titles, sizes and install notes wrap instead of being cut off.
- Section headings, list toolbars and Overview's panels line up with the page's content edge.
- A duplicate key on Connect no longer logs a React warning.

## [0.2.9] - 2026-12-11

### Fixed
- On phones the page's rails close in and its padding halves, so content uses the width; titles are smaller, and the
  token's permission cards and the operations grid fit.
- Overview's ASCII banner stays inside its box instead of running past the page's edge.

### Changed
- The phone menu matches the console: the page's colour, group names in brackets in mono, rows a thumb tall with the
  page you are on marked by the accent bar, and a hairline between groups.


## [0.2.8] - 2026-12-11

### Added
- Issuing a token is two steps: who the agent is, then a permissions page with a card per permission and the
  operations it allows, starting points (Read only, Read and write, Builder, Everything), the spaces the agent will use
  with those groups, and its own daily tokens and requests per minute.
- A demo mode: `VITE_DEMO=1 pnpm dev` in `console/` runs the console on sample data with no gateway behind it.
  Changes last until the page reloads; a normal build never includes the sample data.

### Changed
- The console sits on a grid: the page is a column between two rails, each section a band between hairlines that run
  the window's width, marked where they cross a rail, with panels meeting edge to edge on shared lines.
- ASCII motion: a field of characters in the gateway's blue and green on Overview, under every page title, behind
  sign-in and in empty states, a braille spinner while lists load, and page titles that resolve out of noise. All of
  it pauses off screen and stays still for reduced motion.
- Icons are drawn as dot matrix, labels, table headings and figures are set in JetBrains Mono, and buttons are more
  compact, the main action filled with the gateway's blue.
- The sidebar marks the page you are on with an accent bar, and names its groups in brackets when open; the top bar
  is more compact, and both sit on the page's colour, set apart by hairlines.

### Removed
- The drawn empty-state scenes, replaced by the ASCII fields.


## [0.2.7] - 2026-12-11

### Added
- From an agent's page: give it one space by name, read or read and write, or take that away; see its requests per
  day for the last week; and set its own requests per minute beside its daily tokens, each its own, none, or the
  gateway's default. `PUT /admin/console/agents/space`, `GET /admin/console/agents/{agent}/history`, and
  `rate_per_minute` on `PUT /admin/console/agents/limit`; `limits.agent_rate_per_minute` in values.yaml; `/usage`
  returns `rate_per_minute`.
- Agents with a working token that have not called yet are listed, marked "No calls yet".
- Changing an agent's permissions shows what changes first: permissions and groups gained or lost, and spaces it can
  now use or no longer can. A token that expires within a day is marked.
- Agents that create spaces can list a space's sources (name, type, where each reads from, whether the space is
  syncing and how the last sync went, never credentials), change some of a source's settings without sending it
  whole, and sync a space on demand: `list_sources`, `update_source` and `sync_space` over MCP and A2A, and
  `GET` and `PATCH /cx/v1/spaces/{id}/sources/...` and `POST /cx/v1/spaces/{id}/sync` over REST and an AI Gateway in
  front of it. They need an admin, or the `cx:spaces` or `cx:*` permission and write access to the space.
- Guardrail templates on the Guardrails page's Content tab: Essentials, Internal knowledge, Privacy first, Outside
  content and Regulated. Each says what applying it adds and removes; Try runs it on sample text before it is
  applied; the chain in use can be saved as a template of your own; a space's Guardrails tab applies one to that
  space alone. A template that needs a module says which.
- Audit log: a link to one event (`/console/audit/<request id>`, Copy link in its menu), and filters by space and by
  document. An event opens in place, below its row, as the record's JSON.
- CSVs pushed with `ingest` and `content_type: text/csv` are tables for `query_table`, replaced when pushed again and
  dropped when deleted.
- The audit log marks what an admin read only as an admin: `admin_override` in `flags` for results its own grants
  would not reach, and `admin_override:<action>:<space>` in `policy.allow`.
- Installing a module says which packages it shares with modules already installed, and publishing prefers the
  versions modules already published pin, so locks agree on shared packages.

### Fixed
- Admins read and write every space and every document, so an admin agent no longer shows "no access" to spaces its
  groups are not granted. A token whose `cx:` scopes leave out `cx:admin` is not an admin.
- The tools agents use to create spaces moved out of the core, which had gone past its 3,500 line budget.

### Changed
- An agent's page has tabs: Overview (its figures, tokens, limits and last week), Permissions and access, and
  Memories. Its working tokens can be revoked there, and forgetting all its memories is only at the top of the page.
- An agent's permissions and groups can be changed on its Permissions and access tab. Saving revokes its working
  tokens and issues one new token, shown once; an agent created at your identity provider changes at once, keeping its
  token. `PUT /admin/console/agents/grant`.
- The tab lists only the spaces the agent can use, and how: through its groups, by name, open to everyone, or as an
  admin. Document counts and searching as the agent are gone; `POST /admin/console/agents/access` no longer takes
  `query`.
- The header's documentation and theme icons are redrawn: a closed book, a fuller moon and an even sun.

## [0.2.6] - 2026-12-11

### Fixed
- Modules that share a dependency at a slightly different version no longer refuse to install, such as Presidio PII
  or Cross Encoder beside Small Models, Quality and Exact Token Counts. Each module's lock is resolved when it is
  published, so two locks often differ only by a release of a shared package (filelock, numpy, regex). The module
  now uses the version already installed, `pip check` confirms everything still fits, and an install that would
  break a module is undone with the reason.

### Changed
- An agent opens on its own page, at `/console/agents/<name>`, instead of a side panel: its figures, permissions and
  access with search as the agent, its daily token limit, and its memories by user.

## [0.2.5] - 2026-12-11

### Added
- Creating spaces and connecting sources over MCP (`create_space`, `connect_source`, `disconnect_source`,
  `test_source`), REST (`POST /cx/v1/spaces`, `POST /cx/v1/spaces/{id}/sources`,
  `DELETE /cx/v1/spaces/{id}/sources/{name}`, `POST /cx/v1/sources/test`), an AI Gateway in front of REST, and A2A
  (a data part with an `action`). With the console on, for admins and tokens with the new permission.
- Token permissions: `cx:spaces` creates spaces and connects sources on spaces the agent may write to, and `cx:*`
  grants every permission. The Connect page sets a token's permissions (Search, Read, Write, Create spaces, All), and
  the Tokens and Agents pages show them.
- Each agent's daily token limit can be set on the Agents page: no limit by default, its own limit, or the gateway's
  `tokens_per_day`. `limits.agent_tokens_per_day` sets them in values.yaml, and `PUT /admin/console/agents/limit`
  from the console.
- The Agents page shows what each agent may read and write, space by space, with the groups its tokens carry, and
  can search as the agent to test its access, spending none of its quota. `POST /admin/console/agents/access`.

### Changed
- `ingest` takes `text/csv` and `text/html` as well as markdown and plain text, so a CSV is indexed row by row with its
  column names instead of as plain text.
- The identity provider badge names the provider, such as Asgardeo, or
  `identity.provider.name` when set, and marks only agents still live there.
- The agent side panel matches the others: one-line figures, a quieter Forget all, and forgetting one memory asks
  first.
- The header's documentation and theme buttons use icons drawn like the menu's.
- "AI Gateway" with a capital G on the Connect page.

## [0.2.4] - 2026-12-10

### Added
- An "Identity provider" badge marks an agent the console created at your identity provider, beside its name on
  the Tokens list and on the Agents page's cards, table and side panel. `/admin/console/agents` returns each
  agent's `source`.

### Changed
- The console sign-in page and the docs show `cx token me --group admins`; the first argument is only the token's
  subject, so any name works.
- Dependency tiles on Overview no longer open a popup on hover, and no longer highlight or take focus, since they do
  nothing when clicked.
- Graph and diagram lines, the graph's arrowheads and the legend swatch use the logo's blue and green instead of the
  five-colour gradient.

### Fixed
- Icons of healthy dependencies were invisible at phone width: the gradient they are drawn with was defined only by
  the sidebar, which a small screen does not render. It is now defined once for the whole console.
- A space, a document, a space's edit form and a plugin page showed their raw id, often in lowercase, before the
  real name loaded, so the title and breadcrumb changed case when opened. A placeholder holds their place instead,
  and the browser tab keeps its title until the name arrives.

## [0.2.3] - 2026-12-10

### Fixed
- Issuing an agent token through the identity provider failed with "Unsupported client authentication mechanism":
  the agent's sign-in request now authenticates with the application's client, as a confidential client must.
- Guardrail cards are wider, so an identity provider's issuer URL fits on one line.

## [0.2.2] - 2026-12-10

### Changed
- The console creates agents at your identity provider as agent identities, not OAuth clients. With the client of
  a standard OpenID Connect application at Asgardeo or another provider under `identity.provider`, Issue token
  creates the agent with the IdP's Agents API, signs it in with its agent ID and secret through the application
  (app-native authentication, then the authorization code grant with PKCE), and shows one `GATEWAY_TOKEN`, as the
  default issuer does. The agent secret is never stored. Renew sets a new agent secret, issues a new token and
  refuses the earlier ones; revoke deletes the agent at the IdP. New keys: `redirect_uri`, `owner`, and optionally
  `authorize_url`, `authn_url` and `scim_url`; `registration_url` is gone. Agents registered as OAuth clients by
  0.2.1 still authenticate and can be revoked. IDENTITY.md has the steps for Asgardeo.
- The IdP's tokens may carry the application's client id as `aud`.
- Guardrail cards give a long setting, such as an issuer URL, the card's whole row, so it is no longer clipped or
  squeezed into half the card.
- A dependency's tooltip on Overview names its kind and latency only, without the host name.

### Fixed
- The token verification guardrail described only the gateway's own key set; it checks the key set of the issuer
  the token names.

## [0.2.1] - 2026-12-10

### Added
- Your identity provider beside the default issuer. `identity.provider` names an IdP (Asgardeo, Keycloak, Okta or
  any OpenID Connect provider) that is trusted as well as the gateway's own key set, so `cx token`, earlier agents and
  existing admin tokens keep working. Each token is checked against the issuer it names, with that issuer's keys, so
  one issuer's token never passes as the other's.
- With the IdP's admin client under `identity.provider`, the console issues agent tokens through the IdP: Issue
  token registers an OAuth client for the agent there (Dynamic Client Registration), gets its token with the client
  credentials grant, and shows the agent's client id and secret once so it renews its own tokens. A token from that
  client is that agent, with the groups and scopes chosen in the console; revoking deletes the client at the IdP and
  refuses its tokens at once. IDENTITY.md has the steps for Asgardeo.
- The deploy workflow passes `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET` from repository secrets to the gateway.

### Changed
- Identity (issuer, audience, key set, identity provider) is set in `values.yaml` only. The console shows it and
  no longer changes it, so it cannot lock anyone out; identity saved from the console before is ignored. Admin grants,
  policy and limits are still edited in the console.

## [0.2.0] - 2026-12-10

Marketplace modules now work with Context Gateway 0.1 and 0.2 (`requires_contextgw = ">=0.0.1,<0.3"`), and every
module has a new patch version built for it. A 0.2.0 gateway refuses module builds made for 0.1 only, so publish the
new builds to your marketplace (`make modules`) before upgrading; if you do not, the gateway updates them itself.

### Fixed
- An upgrade no longer stops the gateway when an installed module was built for the previous version. At startup it
  updates each such module to the newest version that fits, from the configured marketplace or else from the
  modules the image ships. Whatever still cannot load falls back instead of stopping the start: keyword search for a
  blocked embedder, no reranking, approximate token counts, and files of a blocked parser keep their last indexed
  copy. A blocked guardrail still stops the start.
- Choosing an embedding model of another size in the console no longer stops the gateway at the restart that
  applies it. The Qdrant collection, whose vectors come from PostgreSQL, is rebuilt at the new size and every chunk
  is embedded again in the background; meanwhile search uses keywords. Without the console the mismatch is still
  refused, with how to fix it. A model chosen in the console that cannot load (a failed download, a wrong ID) starts
  the gateway with keyword search or no reranking, and the console shows what runs instead.
- Issuing a token from the console never replaces a key set that has no private key beside it (an identity
  provider's keys): it used to write its own over it, which locked everyone out. Such a gateway no longer offers to
  issue tokens.
- A sync that fails part way drops the version it was building, so later syncs and writes start clean, and one
  failing space no longer stops the others. Rows left by a sync that was cut off (a crash, a restart) are cleared
  before the next build instead of making every later sync of that space fail.
- Deleting a space removes every version and its version history, so a space made later with that id starts empty
  and unpinned.
- The startup sync runs after the console applies its spaces, so a space removed in the console is not indexed
  again at every start.
- Saving runtime settings keeps the result cache working (it was switched off until the next restart) and keeps
  Valkey when configured. Deletes over NATS clear cached results, and a search that finishes after a write no longer
  caches its stale answer.
- The version map no longer reads as empty for a moment while it reloads, which could return no results.
- Secrets redaction cannot be removed from the guardrail chain in the console; it can still move.
- With quarantine on, guardrail changes in the console apply to ingest and re-index.
- After an embedding model change, memories are embedded again too. Creating or deleting a space while requests are
  running no longer risks a failed request. Dependency checks guard every redirect hop. The chat passthrough closes
  its connection when the provider or the caller goes away.

### Changed
- Reading the audit log no longer holds up requests: it reads from the end of the file without the write lock and
  stops at the limit, and writing a record no longer reads the file back.
- Outbound calls (embedders, LLM, guardrails, connectors) reuse pooled connections instead of opening one per call,
  and remote guardrail verdicts are cached.
- Faster ingest and search: chunks are written in one statement per table per batch, a single push looks up one
  document instead of the whole space, related documents stop loading once enough are found, and diversity (MMR)
  reranking is quadratic instead of cubic.
- The console loads each page on demand and keeps its libraries in a separate chunk cached across releases (first
  load 826 kB to 56 kB of the console's own code plus the shared libraries), and its hashed files are cached for a
  year.
- Removed unused icons, CSS rules overridden by later ones, and component options nothing used.

### Added
- Overview shows the services the gateway relies on in one row at the bottom: PostgreSQL and Qdrant, and Valkey,
  NATS, the blob bucket, the identity key set, the language model, the marketplace and docling-serve when
  configured. The gateway times a light check of each every 15 seconds, all at once with a 5-second limit, and each
  shows a drawing, its state and its latest round trip, with where it is, its p95 and any failure on hover. The
  checks are also at `GET /cx/v1/admin/console/dependencies`, and NATS is now timed with a real round trip.
- IDENTITY.md: how to take tokens from Asgardeo or any OpenID Connect provider instead of the built-in key set, and how
  to issue agent tokens through it.
- Uploaded files can be viewed and downloaded from a space's Files tab, and an uploaded document has a Download button.
  The download is the file as uploaded, for admins only, and audited.
- A document's Chunks tab shows each chunk's text (after the guardrails, like the content), with a copy button, and
  long chunks fold open.
- The Models page offers more marketplace models, all int8 ONNX on the CPU and pinned to a revision: embedders Arctic
  Embed S and M, bge-base, bge-large, mxbai-embed-large and the multilingual bge-m3; rerankers Jina Reranker Tiny,
  MiniLM L12, mxbai-rerank xsmall and base, bge-reranker base and the multilingual bge-reranker v2 m3.

### Changed
- Loading skeletons match the view: cards on Spaces, Agents and Tables when they show cards.
- The graph's zoom controls are one column of plus, minus and fit-to-view buttons.
- The graph's document panel and the agent panel have a header with the title, a row of counts, and each group in its
  own framed list with its count; an agent with no memories says how they appear.
- Table pagination is one quiet row: a small rows-per-page select and borderless page buttons.
- No more middle-dot separators: lists read with commas, and a space's Read, Write and Chunking show their hint on a
  line of its own.
- Install, Update and Uninstall buttons in the marketplace have no icons.

## [0.1.9] - 2026-12-10

### Fixed
- Dark mode buttons and controls have proper colours. Red buttons are a strong red instead of a pale pink with white
  text, and the switch thumb, checkbox tick, chosen chip and current page number show on the white fill instead of
  vanishing into it. Every colour keeps a strong shade in dark mode; only the main action turns white.
- A button that is loading keeps its own look, so its spinner shows: primary buttons stay filled, outlined ones keep
  their edge, in light and dark.

### Changed
- Loading skeletons take the shape of what is coming: rows for lists and tables, labelled fields for forms, bars for
  the requests chart, a feed for recent activity, a header and text for detail pages, cards for guardrails, nodes for
  the graph and the gate path for an access check. They are one quiet tone a step off the card in each scheme and
  breathe together, instead of grey blocks and plain bars.
- The sidebar has a little more room: taller rows with a gap between them and more space between groups, and its icons
  are drawn with a 1.5px line.

## [0.1.8] - 2026-12-10

### Changed
- Every empty page in the console has its own picture: the page's object in the middle, with what can fill it on dotted
  orbits, drawn in the sidebar's hand and gradient, with a + where you can create, a ? where nothing matched and a red
  x where something is blocked. The pictures are still: nothing in them moves.

## [0.1.7] - 2026-12-10

### Changed
- The console has a new look: neutral black and white with hairline borders, a near-black dark theme, larger and
  tighter headings, pill buttons (the main action filled, the rest outlined), round icon buttons, softer fields, and a
  quiet edge on hover instead of the gradient. The top bar's search, Connect agent, documentation, theme and account
  controls are pills to match. The sidebar keeps its layout.
- A failed action shows as one quiet line under the page title instead of a banner, and a success adds no message,
  since the page already shows it.
- Errors never show Python internals. A guardrail that needs settings says which, in plain words ("The remote guardrail
  needs url before it can run"), and the console's catalogue shows those settings and does not offer to add it until
  they are set in values.yaml. Model and source errors are plain too.

## [0.1.6] - 2026-12-10

### Changed
- With `BLOB_URL` set, the start copies the bucket 16 files at a time and logs its progress (`blob: copying N files`),
  so a data directory with installed modules no longer holds the gateway back silently for many minutes.
- The containerd deploy gives each container its own PID namespace, so tini runs as PID 1 without a warning.
- The image build retries a PyPI request that times out while it locks the bundled modules' dependencies.
- The containerd deploy sets each pod's cgroup parent to match containerd's cgroup driver (`contextgw.slice` with systemd,
  `/contextgw` with cgroupfs), so crictl no longer warns that `cgroup_parent is not set`.

## [0.1.5] - 2026-12-10

### Changed
- Everything except the `cx` command and the API is named `contextgw`: the Python distribution and package
  (`pip install "contextgw[conformance]"`, `from contextgw.core import ...`), `ContextgwError`, loggers, spans, the OPA
  policy package (`/v1/data/contextgw/allow`), the console's storage keys and the `CONTEXTGW_MODULES` build argument.
  The API keeps `cx`: `/cx/v1` paths, `X-CX-*` headers, `cx:*` scopes, `cx://` resource URIs, the `cx` token audience and
  the NATS subjects.
- The PostgreSQL tables are `contextgw_content`, `contextgw_members` and `contextgw_access`. The gateway renames the
  `cx_*` tables of an existing database on its first start, so no data is lost.
- The data directory is `.contextgw/`; `.cx/` paths in `values.yaml` still resolve against `DATA_DIR`.
- Marketplace modules are `contextgw-module-*`, with their code in the `modules` package and their plugins in
  `contextgw.plugins`. Every module has a new version: publish them with `make modules`, then reinstall installed
  modules from the console, since the old `cx-module-*` ones no longer load.
- The containerd deploy runs the gateway through `crictl` in a pod on the host network, instead of `ctr`. The host needs
  `crictl`, `jq` and containerd's CRI plugin; `deploy/containerd/README.md` has the commands to install them. A container
  started by the old `ctr` deploy must be removed by hand first, since it holds the same ports.
- A containerd deploy whose image does not start or does not pass its health check rolls back to the last good image and
  its configuration, and the run fails. The previous gateway image (n-1) is kept on the host for that rollback.

## [0.1.4] - 2026-12-10

### Changed
- The console follows one design: every card has the same surface, edge and corner, with its title in a bar across the top.
  Buttons, inputs and navigation share one corner radius, and text uses fewer sizes and weights.
- "Connect agent" is the same solid blue as every other main button.
- Navigation icons are one set, in the sidebar, the phone menu, the search palette and the empty pages. Models and
  Settings have new icons.
- The sidebar keeps every page in the same place whether it is open or collapsed. The collapse button is at its foot, and
  Models, Runtime and Settings have their own icons instead of a System flyout.
- The "Requests by operation" chart has flat bars, a y-axis title, a total in the tooltip and its legend underneath. An
  operation keeps its color when the counts change.

### Removed
- The traffic map on the Overview. The request count stays in the summary.

### Fixed
- On a phone, the search button sits with the other top-bar buttons instead of floating in the middle, and the summary
  figures line up in two columns.

## [0.1.3] - 2026-12-10

### Changed
- The Marketplace is a list: a plugin and a module share one row, with an icon, the name, what it does, its state and its
  buttons. Install, update and uninstall happen in the row, with their progress and result on the row itself. Rows keep
  their size and place while a module installs. Uninstall asks in the row, and a module in use says where it is used.
- No more popup notifications. The result of an action is one message at the top of the page; an error stays until it is
  closed.
- Buttons are redrawn: pill shaped, a solid blue main action, neutral outlines for the rest, red only where something is
  removed, one 16px icon size and a soft focus ring. Inputs, icon buttons, segmented controls and menus follow.
- The refresh buttons are gone from the lists and the Overview; pages reload after an action.
- The sidebar text is smaller, in the expanded menu and on a phone.
- Unused code is removed from the console: the notifications package, the styles of the old Marketplace cards, an unused
  icon and unused exports.
- Every `deploy` starts clean: the previous container and its log are removed, the new container starts, and older gateway
  images are deleted. A deploy no longer leaves a container running when the image and configuration are unchanged. The
  downloaded models stay in `/var/lib/contextgw/cache` on the host, and the health check waits up to ten minutes.

### Fixed
- Adding a guardrail that needs settings, such as the safety classifier without a URL and model, answers with a clear error
  in the console instead of failing with a server error.

## [0.1.2] - 2026-12-09

### Changed
- Notifications have a colored edge, a plain colored icon, a bold title, a thin bar that counts down to closing and
  pauses while the pointer is over it, and they slide in. They respect reduced motion.
- Buttons are one family: solid for the main action, quiet outlines for the rest, and a destructive action is an outline
  that turns red. Every button has the same corner radius, a hover state, a pressed state and a visible keyboard focus ring.
- Disabled buttons fade instead of changing color.
- Dialogs, menus and popovers share one corner radius.

## [0.1.1] - 2026-12-09

### Changed
- Notifications are calmer: a small tinted icon, a bold title (Done, or Something went wrong, unless the message has its own),
  readable text and a small close button.
- Installing or updating a module from the Marketplace or the Modules page starts at once, with the button showing
  progress, and ends in a notification. There is no dialog to confirm first.
- The desktop menu expands and collapses with a round handle on its edge, and the expanded menu uses the same icons as the
  collapsed rail.

### Added
- A module's page in the Marketplace has an Uninstall module button; it asks before it removes anything.

### Fixed
- Uninstall looked dead when the module was in use. It now says where the module is used and what to remove it from first.
- A failed install or update is reported as an error notification instead of leaving the page unchanged.

## [0.1.0-1] - 2026-12-09

### Changed
- The browser tab of the home pages reads Context Gateway, without CXT2.

## [0.1.0] - 2026-12-09

### Added
- On a phone or a narrow window the rail becomes a hamburger menu: one drawer with every section and its pages.
- On a desktop a round handle on the menu's edge expands the rail into the full menu, with every section and page named,
  and collapses it again. The choice is remembered.
- `GATEWAY_VALUES` holds a file or the text of `values.yaml` itself.
- The `deploy` workflow passes the repository variable `PORT` to the gateway, and its health check follows it.

### Changed
- Notifications open at the top right, below the header, with a colored icon, a title and a close button. Errors stay
  for ten seconds. On a phone they use the full width.
- Buttons and inputs share one size on every page, and compact buttons are only for rows of a table.
- The Overview map no longer animates.
- Pages fit a phone: page headers and toolbars stack, tabs scroll sideways, and a wide table scrolls inside itself, so the
  page never scrolls sideways.
- The `deploy` workflow takes no input: run it from a release tag and it deploys that release's image.
- The configuration file is `values.yaml`, was `cx.yaml`, and its variable is `GATEWAY_VALUES`, which replaces
  `GATEWAY_CONFIG` and the `CX_CONFIG` of 0.0.9. No old name is read: rename a mounted file, the variable that points at it,
  and the repository variable of the `deploy` workflow.
- Modules declare support for Context Gateway 0.0.1 up to, not including, 0.2, so they install on 0.1; every module has a
  new version.
- The spaces and settings saved in the console are `spaces.yaml`, was `console-spaces.yaml`, and the record of installed
  modules is `modules.json`, was `cx-modules.json`, in the data volume and the bucket. A gateway
  moves the old files when it starts.
- The Python line budget for the core is 3500 until 1.0, up from 3000.

### Fixed
- A toast container could cover the page on a phone and swallow taps.

## [0.0.9] - 2026-12-09

### Added
- `CX_CONFIG`: the text of `cx.yaml` as an environment variable, used when `-c` and `GATEWAY_CONFIG` are not given.
- `cx check` reads the configuration and exits.
- The `deploy` workflow applies the repository variable `CX_CONFIG`: it checks the text in a throwaway container, passes
  it to the gateway, and replaces the running container when the image or the configuration changed.

### Changed
- Every console popup shares one dialog: icon and title, a summary of what will happen, the error and a Retry inside the
  dialog, and no closing while it works. The module install, update and uninstall dialogs say what a module adds and needs.
- Console text no longer says "CXT2 runs" or mentions pip.

### Fixed
- A module installed on a new data volume was not importable until the gateway restarted. The folder modules install
  into is made and searched before the first install, and the record of installed modules is written into it.
- Installing a module reports an error, instead of success, when the gateway cannot load it afterwards.

## [0.0.8] - 2026-12-09

### Added
- A Traces icon on the console rail.
- A manual `deploy` workflow that runs the image on a containerd host through a self-hosted runner and sends an admin
  token, valid for ten years, to Google Chat.

## [0.0.7] - 2026-12-09

### Changed
- Defaults match what the shipped `cx.yaml` used to set: `auto` embedder, reranker and tokenizer, the five-guardrail
  chain, `sync_interval: 300`, `memory_on_flag: reject`, `golden: examples/eval/golden.yaml` and the console enabled.
- `VALKEY_URL`, `NATS_URL`, `OTLP_ENDPOINT` and `OPA_URL` fill `limits.rate_store`, `limits.cache_store`, `events.nats`,
  `telemetry.otlp_endpoint` and `policy` when `cx.yaml` does not set them. A value in the file wins.
- Relative paths that do not exist beside the configuration file resolve against the working directory (`/app` in the
  image), so a `cx.yaml` mounted elsewhere works without absolute paths.
- The shipped `cx.yaml` sets only `identity`, `admin` and `spaces`.

## [0.0.6] - 2026-12-09

### Fixed
- Dropping a throwaway schema (`cx eval`, tests) retries when a write still running there deadlocks with the drop.

## [0.0.5] - 2026-12-09

### Added
- `GET /cx/v1/health/live` and `GET /cx/v1/health/ready`. Readiness answers 503 while PostgreSQL or Qdrant is
  unreachable; the Kubernetes probes and the Compose health check use them.
- `cx store check` compares Qdrant with PostgreSQL: vectors with no row, rows with no vector and vectors with the wrong
  spaces or grants. `--repair` fixes them, and rebuilds a lost Qdrant collection from PostgreSQL.
- `/data` can live in an S3-compatible bucket (Amazon S3, Cloudflare R2, MinIO, Google Cloud Storage): set
  `BLOB_URL`, `BLOB_ACCESS_KEY` and `BLOB_SECRET_KEY`. The bucket holds `contextgw/data/` and `contextgw/modules/`
  (modules installed from the console). The container copies it in at start and each change back within seconds.
- The image carries every marketplace module, built and locked when the image is built, so the console installs
  modules with no marketplace to set up. A configured `console.marketplace` still takes precedence.

### Changed
- The new mark, two circles and the lens where they meet, in the console header, sign-in page, Overview and favicon.

## [0.0.4] - 2026-12-09

### Added
- A Traces page in the console: recent requests with their operation, agent, status and duration, and each one's spans
  as a waterfall with their attributes. Each gateway keeps its latest 5,000 spans in memory. Audit records link to
  their trace.
- Spans for the store's keyword search, the Qdrant vector search, the row lookup, writes and the result cache, as
  children of each operation's span.
- The OpenTelemetry Collector in the image. With `OTLP_ENDPOINT` set it runs on 127.0.0.1, receives the gateway's
  traces and audit events, and forwards them; its configuration is `/etc/contextgw/otel/collector.yaml`.

### Removed
- Jaeger from the Compose file: traces are in the console.

## [0.0.3] - 2026-12-09

### Added
- One self-contained image, `ghcr.io/context2/contextgw`, for linux/amd64 and linux/arm64. Valkey, NATS and Open Policy
  Agent run inside it on 127.0.0.1. It runs as a non-root user with a read-only root filesystem, and exits when any of
  its processes does.
- `DB_DSN`, `QDRANT_URL`, `QDRANT_API_KEY` and `QDRANT_COLLECTION` (default `contextgw`) take precedence over `cx.yaml`.
- `DATA_DIR`: paths under `.cx/` resolve against it. In the image it is `/data`, which holds files only, so a blob
  storage CSI volume works on Kubernetes.
- Search results can be cached in Valkey (`limits.cache_store`), shared by replicas and cleared on any change. A Valkey
  outage counts as a cache miss.
- Health reports PostgreSQL and Qdrant.
- Console admins can install and uninstall modules by default (`console.allow_install: false` turns it off). In the
  image, modules installed from the console go to `/data`, so installs and uninstalls outlast restarts.
- Boolean settings given through `env:` accept true, 1, yes and on.

### Changed
- The store is PostgreSQL and Qdrant together, both required. PostgreSQL holds content, grants, versions and keyword
  search; Qdrant holds the vectors. Vector writes share the PostgreSQL transaction. pgvector is no longer needed.
- `psycopg` is a core dependency and Qdrant is reached over its REST API, so the `postgres` and `qdrant` marketplace
  modules are gone.
- `cx eval` scores on a throwaway schema and collection.
- Compose runs the image with PostgreSQL and Qdrant under the `local` profile and Jaeger under `tracing`. Kubernetes
  runs one container with a Secret and a ReadWriteMany volume.
- The image is built on Python 3.14, since ONNX Runtime has no Python 3.15 wheels.

### Removed
- SQLite storage, and the `storage.backend` and `storage.db` settings.
- The bundled OpenTelemetry Collector and Jaeger: set `OTLP_ENDPOINT` to export traces.

## [0.0.2] - 2026-12-09

### Changed
- Redesigned the web console: new header and sidebar, light and dark themes, a live traffic map on Overview, an interactive
  knowledge graph, a guardrail layer diagram, card views, and new plugin and interface icons.
- Recoloured the logo and documentation site to match.
- Connector module code moved from `marketplace/modules` to `modules/connectors`.
- The documentation site is a hub: an index of every page on the home page, a sidebar per area, and a Marketplace with a
  page per plugin that takes in the Connectors page. Diagrams are drawn in the site's own style. It moves to contextgw.cxt2.xyz.
- Headline figures on Overview, Agents and Graph share one summary card.
- Browser tabs show the page name only; the home pages show CXT2 Context Gateway.
- Connect shows the official MCP and A2A marks.
- The console sidebar is an icon rail with page names on hover; the system pages share one menu.
- Lines in the knowledge graph and guardrail diagram carry a moving gradient; the traffic map shows it on hover.

### Removed
- The gateway status pill in the console header. Settings still shows the gateway's status.

### Fixed
- The connection method tiles on Connect wrapped their text unevenly.
- Hovering a card drew a second ring inside its border.
- Guardrail layer descriptions wrapped early on wide screens.
- A space's Guardrails tab showed a loading placeholder forever when the space had no overrides.

### Dependencies
- Minimum versions raised for PyYAML, SQLAlchemy, OpenTelemetry SDK, pypdfium2, datasets and d3-force.

## [0.0.1] - 2026-12-08

First release.

### Added
- Context over MCP, REST and A2A, implementing the Context Interface Specification (CXI).
- Access enforced inside every store query, document access lists, delegation as the intersection of agent and user,
  Open Policy Agent, and token scopes.
- Hybrid retrieval with reranking, a knowledge graph, per-agent memory, versioned spaces and table queries.
- Guardrails for secrets, personal data, prompt injection, hidden text and exfiltration links.
- A hash-chained audit log, OpenTelemetry traces, rate limits and quotas.
- Folders and uploads built in; further connectors and optional parts as signed marketplace modules.
- SQLite, PostgreSQL and Qdrant storage.
- A web console, a Docker image, Compose stacks and Kubernetes manifests.

[Unreleased]: https://github.com/context2/contextgw/compare/v0.24.0...HEAD
[0.24.0]: https://github.com/context2/contextgw/compare/v0.23.0...v0.24.0
[0.22.1]: https://github.com/context2/contextgw/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/context2/contextgw/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/context2/contextgw/compare/v0.20.2...v0.21.0
[0.20.2]: https://github.com/context2/contextgw/compare/v0.20.1...v0.20.2
[0.20.1]: https://github.com/context2/contextgw/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/context2/contextgw/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/context2/contextgw/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/context2/contextgw/compare/v0.17.1...v0.18.0
[0.17.1]: https://github.com/context2/contextgw/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/context2/contextgw/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/context2/contextgw/compare/v0.15.3...v0.16.0
[0.15.3]: https://github.com/context2/contextgw/compare/v0.15.2...v0.15.3
[0.15.2]: https://github.com/context2/contextgw/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/context2/contextgw/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/context2/contextgw/compare/v0.14.13...v0.15.0
[0.14.13]: https://github.com/context2/contextgw/compare/v0.14.12...v0.14.13
[0.14.12]: https://github.com/context2/contextgw/compare/v0.14.11...v0.14.12
[0.14.11]: https://github.com/context2/contextgw/compare/v0.14.10...v0.14.11
[0.14.10]: https://github.com/context2/contextgw/compare/v0.14.9...v0.14.10
[0.14.9]: https://github.com/context2/contextgw/compare/v0.14.8...v0.14.9
[0.14.8]: https://github.com/context2/contextgw/compare/v0.14.7...v0.14.8
[0.14.7]: https://github.com/context2/contextgw/compare/v0.14.6...v0.14.7
[0.14.6]: https://github.com/context2/contextgw/compare/v0.14.5...v0.14.6
[0.14.5]: https://github.com/context2/contextgw/compare/v0.14.4...v0.14.5
[0.14.4]: https://github.com/context2/contextgw/compare/v0.14.3...v0.14.4
[0.14.3]: https://github.com/context2/contextgw/compare/v0.14.2...v0.14.3
[0.14.2]: https://github.com/context2/contextgw/compare/v0.14.1...v0.14.2
[0.14.1]: https://github.com/context2/contextgw/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/context2/contextgw/compare/v0.13.5...v0.14.0
[0.13.5]: https://github.com/context2/contextgw/compare/v0.13.4...v0.13.5
[0.13.4]: https://github.com/context2/contextgw/compare/v0.13.3...v0.13.4
[0.13.3]: https://github.com/context2/contextgw/compare/v0.13.2...v0.13.3
[0.13.2]: https://github.com/context2/contextgw/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/context2/contextgw/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/context2/contextgw/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/context2/contextgw/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/context2/contextgw/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/context2/contextgw/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/context2/contextgw/compare/v0.9.5...v0.10.0
[0.9.3]: https://github.com/context2/contextgw/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/context2/contextgw/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/context2/contextgw/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/context2/contextgw/compare/v0.8.0...v0.9.0
[0.7.7]: https://github.com/context2/contextgw/compare/v0.7.6...v0.7.7
[0.7.6]: https://github.com/context2/contextgw/compare/v0.7.5...v0.7.6
[0.7.5]: https://github.com/context2/contextgw/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/context2/contextgw/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/context2/contextgw/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/context2/contextgw/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/context2/contextgw/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/context2/contextgw/compare/v0.6.3...v0.7.0
[0.6.3]: https://github.com/context2/contextgw/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/context2/contextgw/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/context2/contextgw/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/context2/contextgw/compare/v0.5.2...v0.6.0
[0.5.2]: https://github.com/context2/contextgw/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/context2/contextgw/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/context2/contextgw/compare/v0.4.9...v0.5.0
[0.4.9]: https://github.com/context2/contextgw/compare/v0.4.8...v0.4.9
[0.4.8]: https://github.com/context2/contextgw/compare/v0.4.7...v0.4.8
[0.4.7]: https://github.com/context2/contextgw/compare/v0.4.6...v0.4.7
[0.4.6]: https://github.com/context2/contextgw/compare/v0.4.5...v0.4.6
[0.4.5]: https://github.com/context2/contextgw/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/context2/contextgw/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/context2/contextgw/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/context2/contextgw/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/context2/contextgw/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/context2/contextgw/compare/v0.3.30...v0.4.0
[0.3.30]: https://github.com/context2/contextgw/compare/v0.3.29...v0.3.30
[0.3.29]: https://github.com/context2/contextgw/compare/v0.3.28...v0.3.29
[0.3.28]: https://github.com/context2/contextgw/compare/v0.3.27...v0.3.28
[0.3.27]: https://github.com/context2/contextgw/compare/v0.3.26...v0.3.27
[0.3.26]: https://github.com/context2/contextgw/compare/v0.3.25...v0.3.26
[0.3.25]: https://github.com/context2/contextgw/compare/v0.3.24...v0.3.25
[0.3.24]: https://github.com/context2/contextgw/compare/v0.3.23...v0.3.24
[0.3.23]: https://github.com/context2/contextgw/compare/v0.3.22...v0.3.23
[0.3.22]: https://github.com/context2/contextgw/compare/v0.3.21...v0.3.22
[0.3.21]: https://github.com/context2/contextgw/compare/v0.3.20...v0.3.21
[0.3.20]: https://github.com/context2/contextgw/compare/v0.3.19...v0.3.20
[0.3.19]: https://github.com/context2/contextgw/compare/v0.3.18...v0.3.19
[0.3.18]: https://github.com/context2/contextgw/compare/v0.3.17...v0.3.18
[0.3.17]: https://github.com/context2/contextgw/compare/v0.3.16...v0.3.17
[0.3.16]: https://github.com/context2/contextgw/compare/v0.3.15...v0.3.16
[0.3.15]: https://github.com/context2/contextgw/compare/v0.3.14...v0.3.15
[0.3.14]: https://github.com/context2/contextgw/compare/v0.3.13...v0.3.14
[0.3.13]: https://github.com/context2/contextgw/compare/v0.3.12...v0.3.13
[0.3.12]: https://github.com/context2/contextgw/compare/v0.3.11...v0.3.12
[0.3.11]: https://github.com/context2/contextgw/compare/v0.3.10...v0.3.11
[0.3.10]: https://github.com/context2/contextgw/compare/v0.3.9...v0.3.10
[0.3.9]: https://github.com/context2/contextgw/compare/v0.3.8...v0.3.9
[0.3.8]: https://github.com/context2/contextgw/compare/v0.3.7...v0.3.8
[0.3.7]: https://github.com/context2/contextgw/compare/v0.3.6...v0.3.7
[0.3.6]: https://github.com/context2/contextgw/compare/v0.3.5...v0.3.6
[0.3.5]: https://github.com/context2/contextgw/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/context2/contextgw/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/context2/contextgw/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/context2/contextgw/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/context2/contextgw/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/context2/contextgw/compare/v0.2.9...v0.3.0
[0.2.9]: https://github.com/context2/contextgw/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/context2/contextgw/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/context2/contextgw/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/context2/contextgw/compare/v0.2.5...v0.2.6
[0.2.5]: https://github.com/context2/contextgw/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/context2/contextgw/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/context2/contextgw/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/context2/contextgw/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/context2/contextgw/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/context2/contextgw/compare/v0.1.9...v0.2.0
[0.1.9]: https://github.com/context2/contextgw/compare/v0.1.8...v0.1.9
[0.1.8]: https://github.com/context2/contextgw/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/context2/contextgw/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/context2/contextgw/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/context2/contextgw/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/context2/contextgw/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/context2/contextgw/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/context2/contextgw/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/context2/contextgw/compare/v0.1.0-1...v0.1.1
[0.1.0-1]: https://github.com/context2/contextgw/compare/v0.1.0...v0.1.0-1
[0.1.0]: https://github.com/context2/contextgw/compare/v0.0.9...v0.1.0
[0.0.9]: https://github.com/context2/contextgw/compare/v0.0.8...v0.0.9
[0.0.8]: https://github.com/context2/contextgw/compare/v0.0.7...v0.0.8
[0.0.7]: https://github.com/context2/contextgw/compare/v0.0.6...v0.0.7
[0.0.6]: https://github.com/context2/contextgw/compare/v0.0.5...v0.0.6
[0.0.5]: https://github.com/context2/contextgw/compare/v0.0.4...v0.0.5
[0.0.4]: https://github.com/context2/contextgw/compare/v0.0.3...v0.0.4
[0.0.3]: https://github.com/context2/contextgw/compare/v0.0.2...v0.0.3
[0.0.2]: https://github.com/context2/contextgw/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/context2/contextgw/releases/tag/v0.0.1
