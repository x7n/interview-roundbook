# Interview Roundbook

A workspace for a job search that runs on your own computer. Find openings on public job pages, compare your
résumé with each one, tailor and record what you sent, then practice for that company's interview rounds with
written answers and architecture diagrams.

Your work is kept in one private folder on your computer. There is no account and no hosted service.

## Install and run on an Apple Silicon Mac

Build from a clean checkout of the reviewed source. The build needs Git, [Node.js](https://nodejs.org) 24.2 or later,
npm and a C compiler. No administrator access is needed. Review the [desktop build advisories](#desktop-build-advisories)
before installing dependencies or packaging the app.

```shell
git clone https://github.com/x7n/interview-roundbook.git
cd interview-roundbook
npm ci
npm run desktop:personal
```

Copy `out/Interview Roundbook-darwin-arm64/Interview Roundbook.app` into your own Applications folder. Open it from
Finder and create an empty profile or choose an existing one. Starting the app does not require a terminal, a separate
Node.js installation or a local model. If macOS refuses to open it, stop; do not disable security
protections to force it open. The app has no published installer, notarization or automatic update.

The personal app's application menu offers **Check for updates…**, including at the profile chooser.
**Notify me about new versions** is off by default; when enabled, the app checks public GitHub release metadata
on launch or foreground at most once per 24 hours. GitHub receives normal connection information. Checks send no
workspace information or credentials. **Later** suppresses automatic notices for that release; a manual check can
still show it. **View release** opens the version's GitHub page; downloading and replacing the app remain your choice.
No app-managed download or installation occurs. A locally installed build without this feature needs one manual
replacement before it can show notices.

To update manually, finish pending saves and quit. Keep the previous verified app and a compatible backup in a
private location. Build the newer reviewed source in a clean checkout using the commands above, then replace the app
in Applications with the new build. Open it and verify your work. The app keeps a compatible snapshot before opening
a profile with a different release. If recovery is needed, choose a retained snapshot in the profile chooser and
recover a copy; keep newer generations and use a compatible app to reopen them. Never overwrite later edits with an
older backup. Backups are unencrypted. Schema and catalog migrations stage and verify a copy before switching the
active generation under the writer lock; an older app that cannot read the new schema should open a compatible
snapshot as a copy instead of downgrading the active database.

### Local release checklist

This checklist is preparation only; signing and the first publication require separate approval. Before any future
release, confirm distribution rights (the public source currently has no code license). Bump the stable package
version and review the exact commit; tag that commit only when publication is approved. Build the personal arm64 app
from a clean checkout. Before signing, [verify the notices in the actual app bundle](release/notices-review.md) and
resolve every distribution blocker. For distribution, obtain an approved Developer ID Application signature, enable Hardened
Runtime, notarize and staple the applicable ticket. Package the personal Apple Silicon DMG as
`Interview-Roundbook-Personal-<version>-darwin-arm64.dmg`; fixture packages and source archives do not qualify.
Record release notes, supported macOS requirements, source commit and final asset SHA-256. Verify the quarantined
download on a clean Mac with Gatekeeper enabled before promoting the complete stable release. Stop if macOS refuses
it; do not bypass Gatekeeper. A checksum alone does not identify the publisher.

The Mac app and browser workspaces are separate and do not sync. To move a copy, finish browser saves, export a fresh
backup from Workspace and keep the original privately. Import a copy into a new Mac profile, then verify important
records, diagrams and attachments. The backup is unencrypted. Source/browser use remains available for development and
recovery; see [Develop](#develop).

## Where things are

A menu on the left, at every width, has seven places: **Goal**, **Openings**, **Applications**, **Companies**, **Question bank**,
**Résumé** and **Workspace**. It never lists company names. On a narrow window it becomes a slim column of icons and
names.

- **Companies** lists every company from A to Z with a box to find one by name or role. Each company opens on one page.
  Readiness counts distinct practiced questions for all interests or one role. Add roles to generate editable
  suggested stages, group interviews that can happen in any order, and check a résumé excerpt for each role.
  Stage completion is separate from question practice. Open a question to practice and return with Back or
  Complete practice. Search connected boards in Openings, save a listing, then choose Mark applied to track
  an application locally. The application cards include status, stage, next action and dated history.
  Optional company research previews browser searches before
  opening them; it does not fetch publisher pages. Review official value labels, reference links and your own or
  permitted questions locally, then import only what you select. Sourced values stay separate from typed culture;
  newly linked research questions wait outside rounds until you place them. Remove a saved research record without
  removing its linked question. Closing the research panel keeps its draft on the company page. Importing, canceling,
  leaving the company page or reloading clears the draft. Links and provenance are kept in the workspace backup.
- **Question bank**: browse one question type at a time, or search across types and narrow the search with the scope
  switch. Open a question to edit its answer across the workspace; Back, Previous and Next keep the result context.
  Behavioral questions are grouped by one optional primary category. Filter by category or Uncategorized,
  and use the selector beside a question to reassign it. Categories stay private, including for catalog
  questions. Changing type hides the assignment until the question returns to Behavioral.
  A private question's type can be changed without changing its stage, ID or saved work. Add a question and link it
  to as many companies as you like. Find them by typing, or type a new name to add that company. Companies, Goal and the question bank offer saved names and a [directory of 1,000 tech employers](US-TECH.md)
  ranked by active participants in US 401(k) plans, plus six additional connected-board names. These suggestions work offline and typing does not search the web or create a company. Choose a name or type your own,
  then save explicitly.
- **Applications** follows every job from the first match to the offer. Four counts (Applied, Past the first screen,
  Still going, Offers) sit above one row per kind of round with how many jobs moved on, are there now and ended
  there. Pressing a count or a stage lists exactly those jobs. On each job, **Heard back**, **Passed** and **Ended**
  move it, and **Undo** takes the last move back unless the job has changed since. After the last round passes, the row offers Offer, Rejected or Withdrawn; after a round ends, it offers Rejected or Withdrawn. A job still waiting for an answer can be Rejected or Withdrawn without crediting a round. A job closed as Rejected or Withdrawn counts as applied only if it has a submission, a recorded round result, or was once Applied, Interviewing or Offer. A job already marked Interviewing reads *Stage not set* until you
  pick its round. Jobs not applied for yet have their own list with the next step. The filters by company, role and
  status apply to all of it, and **Find openings** opens from the page. Counts and lists come from your own jobs;
  there are no sample jobs. The position board keeps its steps and rounds views at `#/board`.
- **Goal** sets target companies and positions, and by when: **Anytime**, with no deadlines on the steps (a date you give a step of your own still shows), or **By a start date**, with a countdown to it and a date for each step but Offer. Its timeline reads research, practice and application progress from the existing pages, and links to the next actions. You can add your own steps and mark a goal reached. Without a goal, the page keeps the next application steps and companies with no job; **Not now** folds setup until you choose **Set a goal**. The old `#/today` address still opens Goal. Searching for openings, adding a company and writing a résumé can be done in any order.

## The seven steps

1. **Résumé**. Edit basic information, jobs, education and skills in fields, and use one achievements and responsibilities
   box for each job. Enter starts a bullet; Enter on an empty bullet removes it. Use the version menu to switch versions,
   **Preview** to show the live PDF-style view, and **More** to edit the saved text directly or request local-model
   suggestions. Edits stay a draft until **Save as version N**; **Discard edits** returns to the saved version. Upload a PDF
   or Markdown file (`.md` or `.markdown`) as a draft of the next version. Older, sent and tailored versions show locked
   fields and offer **Start from this one**. See [Markdown résumés](#markdown-résumés).
2. **Find openings** (Openings in the menu, or the button on Applications). Search one company or your editable company list by role, place and keyword. Use the separate discovery action for supported job feeds, or preview one posting by address or text. Results are temporary until you save them or mark them Interested.
3. **Interest.** Mark an opening Interested to add it to the position board with a set of interview rounds.
4. **Match.** Give points for each thing the posting asks for, backed by passages quoted from your résumé.
   The total shows what your résumé covers. It does not predict an offer.
5. **Tailor.** Save a version for that position. The general résumé stays as it is.
6. **Submit.** Roundbook never applies for you. Send the PDF yourself, then record the date. The exact file is
   kept and cannot change later.
7. **Practice by round.** Open a round, answer its questions and draw on an
   [Excalidraw](https://github.com/excalidraw/excalidraw) canvas. A system design question is answered in
   [steps](#system-design-questions).

The position board shows every opening on one row with its next step marked, and filters by company, role and
status. Its Rounds view lists the interview rounds of each job. A company's own interview process, which needs no
job, lives on its page under Companies; a job starts from a copy of it.

A job starts with a copy of rounds, taken from the first of these that exists:

1. The rounds the employer lists in the posting. They belong to that job only and never replace the company's;
   questions the company prepared for the same kind of round come along, and a question still waiting for a round
   joins the round of a kind it suits.
2. The rounds the company saved for the job's role.
3. The rounds the company saved for "Any role".
4. A common starting point for the role, labeled "Suggested · not employer-confirmed" until you confirm or edit
   it. It is saved as that role, and gets suggested questions for the job where it holds none.

"Reuse" on a job saves its rounds as the company's for that role. That replaces the rounds of every role sharing
the process, so it asks first, naming those roles, whenever the company's rounds hold anything you prepared or
changed. Only a role still showing its unedited starting point is replaced without asking. If the rounds or roles
change before you answer, it asks again.

An answer, design steps and diagrams belong to the question, so they appear at every company that asks it. Each
position also has its own note for what to adapt.

## System design questions

A system design question has six steps on one page in place of the single answer box. The steps and suggested
times follow [Hello Interview's delivery framework](https://www.hellointerview.com/learn/system-design/in-a-hurry/delivery);
the prompts are Roundbook's own. Every step is optional and saves as you type.

1. **Requirements**: functional and non-functional requirements as checklists. Edit or remove a line, and tick it
   once your design answers it. An out-of-scope list can be added.
2. **Core entities**
3. **API**
4. **Data flow**: optional. Add it to get a text box and a drawing of its own.
5. **High-level design**: the architecture diagram. Notes written here before remain readable above the steps under **Earlier design notes**.
6. **Deep dives**: with your non-functional requirements above.

An answer written before the steps existed stays whole above them, as **Your earlier answer**. A question moved to
another type gets that type's answer box and diagram; its design steps stay below, under **Saved design steps**.
An unclassified older question keeps its existing stage-based editor until it is classified.

## Résumé review

Use **Paste résumé**, upload Markdown or a selectable PDF, or start with the outline.
Review the original and any unplaced lines before saving. The structured editor orders basic information,
summary, employer groups, education, technical skills and additional sections. Education notes and dates
remain in the underlying text but are omitted from the generated sheet and exports.

Customize **Resume Roundbook** across versions. **Evaluate resume** and **Evaluate this experience**
send the chosen scope to Codex only on request. Annotated shows passages alongside findings.
Guided steps through one finding at a time. Switch views during review, check evidence in context,
edit suggestions, apply or skip, and undo before saving a new version. Review progress is temporary.
A changed draft, missing quote or ambiguous match blocks replacement. Verify any claims yourself.
Posting scores describe evidence in the selected scope only.

## Markdown résumés

Roundbook converts a Markdown file on your computer into its own résumé text and shows it for you to check before
you save a version. Once a file is converted, the file itself is stored in your workspace, so a backup includes it
even if you never save. A file that is refused is not stored. After you save, it opens from the version's **Original file** link. It is never recorded as
the PDF you sent.

- Front matter (`name`, `email`, `phone`, `location`, `website`, `title`) fills the top of the résumé.
- `#` is the name, `##` or an underlined heading is a section, `###` is a job or project with `| dates`, and deeper
  headings become bold lines. A document with one `##` headline and several familiar `###` sections is also recognized;
  under Experience, an employer heading followed by an emphasized role and date range can become a dated job.
- Bullets (`-`, `*`, `+`), numbered lists and wrapped lines become bullets. Tables become `label: value` bullets.
- Links show their address in brackets, `__bold__` and `**bold**` stay bold, and italics, backticks, rules and
  comments are dropped.
- Images become their alt text and are never fetched.
- Characters the PDF font cannot draw, such as emoji, are named on the check step and checked again as you edit. The
  version still saves, but its PDF will not export until they are removed. A version holds at most 100,000
  characters, so a longer conversion, which is imported and stored, must be trimmed before saving. A file that
  reuses its link references so often that the converted text would dwarf the file is refused instead, and nothing
  is stored.
- Empty files, files that are not UTF-8 text, and other file types are refused with a message.

## What is private and what is public

| Private, saved locally unless you choose to share | Public, in this repository |
| --- | --- |
| Answers, design steps, diagrams, notes and your own questions | The question catalog in [`catalog/`](catalog/README.md) |
| Résumés, sent PDFs, match scores and prompts | The app's code |
| Positions, statuses and saved openings | |

- The server listens on `127.0.0.1` only, so other computers cannot reach it. The desktop app uses a session-bound
  connection; the source/browser server may be opened by another user on the same computer while it is running.
- The Mac app keeps its profiles in a separate owner-only application data folder. The source/browser workspace is
  outside the source folder; its Workspace page shows where, and `ROUNDBOOK_HOME` chooses another browser location.
- In the source/browser workflow, `npm start -- --profile <name>` opens a separate workspace. Profiles share the
  public questions and nothing else.
- **Back up** from the Workspace page. The backup is one file with everything in it. It is not encrypted, so keep
  it somewhere private. Restoring keeps a copy of the work it replaces. When a new Roundbook has to change how
  the workspace is saved, it first writes a `before-upgrade-…` copy of the file beside it, and a backup made by an
  older Roundbook is upgraded the same way when you restore it.

Roundbook uses the network only when you ask it to:

| When you | It contacts | It sends |
| --- | --- | --- |
| Search, check or mark an opening Interested, or preview a public address | The selected job pages below, or the address you entered | The page address. A separate Himalayas discovery search also receives the role and keywords you typed |
| Open a company research search or source link | The search provider or source site in your browser | The displayed query (company, selected topics and any role or level), or the source URL; the site also receives ordinary browser metadata |
| Refresh the question catalog | This repository | The page address |
| Check for updates, or enable personal Mac notices | GitHub's release API | A metadata request and ordinary connection information; no workspace data or credentials |
| Use the local model | Ollama on this computer | Your résumé and the posting, to this computer only |
| Connect Codex | OpenAI sign-in in your browser, then OpenAI through your Codex CLI | Browser and sign-in information for authentication, then one short test message with none of your work |
| Request research, a résumé check or answer evaluation | OpenAI through Codex, with web search for company research | The fields shown beside the action, detailed below |

## Agent connection

Agent-powered features require a connected agent; other workspace features remain available without one. The Workspace
page can connect the installed [Codex CLI](https://developers.openai.com/codex/cli) using your ChatGPT subscription.
If sign-in is needed, **Codex (default browser)** opens Codex's OpenAI sign-in in the default browser; a valid
ChatGPT session skips that step. The managed browser protocol is supported by Codex CLI 0.179.0 and later compatible
releases; earlier compatible releases may also work. An unsupported CLI needs an update, not a reinstall by Roundbook.

After sign-in, connecting runs one short `codex exec` test, with `OPENAI_API_KEY` and `CODEX_API_KEY` removed so it
cannot bill an API key. The test contains none of your workspace's work. Roundbook never reads or stores Codex's
sign-in. Switching from another sign-in can change the CLI's shared session. **Cancel** stops the workspace connection
but cannot undo sign-in already completed in the browser. **Disconnect** removes the choice from the workspace and
leaves the CLI logged in. Company research sends the company name for public web research only when requested.
Review and edit the preview before appending to the runbook. Résumé checks send the selected excerpt, role,
stage names and runbook. Answer evaluation sends question and answer text with relevant runbooks and, for design,
saved design text. Behavioral evaluation uses all linked companies, falling back to general STAR, ownership,
impact and reflection criteria where values are missing. Evaluating never marks a question practiced.

Résumé evaluation sends the selected draft passages, version label, current résumé rules and target
context (role, company guidance and posting when selected). The basic information block is omitted.
Check other text for identifying information before sending. Imports and paste use local parsing.

## Where openings come from

Roundbook reads public pages when you request a search, check, public-address preview or mark an opening Interested, at most one request a second per site, and follows each
site's `robots.txt`. It never signs in or applies. A company search checks that company's connected board; a list search checks the connected boards on your list. Discovery searches the enabled job indexes separately.

- Job indexes: [Himalayas](https://himalayas.app), [Arbeitnow](https://www.arbeitnow.com) and
  [Jobicy](https://jobicy.com).
- Employers' own careers pages on Greenhouse, Lever and Ashby. Thirty employers are included, and you can add
  others by their careers address under Sources.

The company list starts once from enabled employer boards. Add or remove entries without deleting saved companies, goals or applications; entries without a connected board are manual only. Each preview names its source, original link and last successful check. Save for later keeps a selected opening; Mark Interested creates a job in Applications without applying. A saved opening is marked closed when its employer confirms expiry or a fresh, complete employer board no longer lists it. A failed board read marks its open saved openings unverified; a fresh listing marks them open again.

No search covers every job. For anything else, paste the posting.

## Optional local model

Everything works without one. With a model on your computer, Roundbook can propose match scores and résumé
edits. A score without a passage found in your résumé earns no points, and each edit changes your text only when
you accept it.

1. Install [Ollama](https://ollama.com/download).
2. Turn off its cloud features: set `"disable_ollama_cloud": true` in `~/.ollama/server.json`, then restart it.
3. Run `ollama pull qwen3:8b`. The download is about 5.2 GB.

When you reopen the scoring or editing tool, it shows the model as ready. Roundbook talks to `127.0.0.1` only and never offers a model
that Ollama would run on its hosted service. There is no cloud fallback.

## Add a question to the catalog

Edit a file in `catalog/source/`, run `npm run catalog` and commit the result. Write your own wording, or use text
whose license permits redistribution and link to it. A company-specific stage needs a public source.

The build accepts a fixed list of public fields and stops at anything else, so an answer or note cannot be
published by accident. `npm run check:public` refuses databases, backups, PDFs and drawings among the files Git
would publish.

## Develop

For the source/browser workflow, run `npm ci` in a checkout and then `npm start`. Open the shown loopback address in
a browser, keep the terminal open, and press Control-C to stop. `npm start -- --help` lists profiles and options.

```shell
npm run dev        # rebuild the interface as it changes; run npm start beside it
npm run check      # types, catalog, private files and unit tests
npm run test:e2e   # the seven steps in your installed Chrome
npm run desktop:personal # build the Apple Silicon personal app
npm run desktop:package  # build an Apple Silicon fixture app
npm run desktop:make     # build the fixture app and DMG
npm run test:desktop     # run desktop journeys after building both fixture and personal apps
```

`npm test` builds the web interface before running tests because the fixture stage, restore and update checks
verify that the staged app can serve it.

The unit gate and desktop packaging compile a small POSIX SQLite reservation helper and, on macOS, an ACL-check
helper, so they require a C compiler. The packaged apps bundle the helpers and do not require a compiler. Direct database import needs write
permission to reserve SQLite's writer lock but does not write to the source. Use a fresh export for a read-only source
or one in WAL mode.

### Desktop build advisories

The development lockfile has high-severity advisories in the Forge native rebuild and DMG-maker dependency chains.
These tools run when packaging the personal and fixture apps; the production dependency audit is clean. The supplied
dirty development-bundle inventory did not contain the five audited package names, but it is not a final app artifact
and does not establish what a future package contains. Until a supported upstream dependency chain clears the
advisories, build only from trusted source and lockfile inputs, review changes before running install or packaging
commands, and do not use untrusted archives or project sources in the build environment. This is build-tool exposure,
not evidence of a runtime vulnerability in either app; final-artifact reachability remains unverified.

### Fixture pilot

The separate Apple Silicon desktop pilot is fixture-only and unfinished; it is not the personal app. It creates a
separate fixture-only directory on first launch. There is no signed, notarized or published desktop installer.

To use another disposable fixture directory, add a `.roundbook-desktop-fixture` file containing exactly
`roundbook-fixture-only` followed by a newline, and set `ROUNDBOOK_DESKTOP_FIXTURE_HOME` to that directory's absolute
path before starting the packaged app. Do not use a personal workspace as a fixture.

`server/` holds the local server, `ui/` the interface, `shared/` what both use. Tests use invented people and
companies on pages shaped like the real ones, and never contact a job site.

## License

Catalog questions marked CC0-1.0 are free to reuse without asking. The app's code has no license yet.
