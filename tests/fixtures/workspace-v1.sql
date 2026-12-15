-- A version 1 workspace as the version 1 code wrote it, dumped as text so no database file is committed.
PRAGMA application_id = 1380077387;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL CHECK (origin IN ('catalog', 'private')),
  prompt TEXT NOT NULL,
  roles TEXT NOT NULL,
  topics TEXT NOT NULL,
  stages TEXT NOT NULL,
  companies TEXT NOT NULL DEFAULT '[]',
  source TEXT,
  license TEXT,
  retired INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE answers (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE diagrams (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  scene TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE processes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL,
  UNIQUE (company_id, role)
) STRICT;
CREATE TABLE process_rounds (
  id TEXT PRIMARY KEY,
  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own'))
) STRICT;
CREATE TABLE process_round_questions (
  process_round_id TEXT NOT NULL REFERENCES process_rounds(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  PRIMARY KEY (process_round_id, question_id)
) STRICT;
CREATE TABLE postings (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT,
  url TEXT,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  remote INTEGER NOT NULL,
  description TEXT NOT NULL,
  posted_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_checked_at TEXT NOT NULL,
  availability TEXT NOT NULL CHECK (availability IN ('open', 'closed', 'unverified')),
  triage TEXT NOT NULL CHECK (triage IN ('new', 'reviewing', 'interested', 'dismissed')),
  search_id TEXT
) STRICT;
CREATE TABLE positions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  posting_id TEXT UNIQUE REFERENCES postings(id),
  title TEXT NOT NULL,
  role TEXT NOT NULL,
  location TEXT NOT NULL,
  url TEXT,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE status_events (
  id INTEGER PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
CREATE TABLE rounds (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own'))
) STRICT;
CREATE TABLE round_questions (
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  practiced_at TEXT,
  PRIMARY KEY (round_id, question_id)
) STRICT;
CREATE TABLE position_notes (
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (position_id, question_id)
) STRICT;
CREATE TABLE practice_log (
  id INTEGER PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  company TEXT NOT NULL,
  round TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
CREATE TABLE files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE resumes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('general', 'tailored')),
  position_id TEXT UNIQUE REFERENCES positions(id),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE resume_versions (
  id TEXT PRIMARY KEY,
  resume_id TEXT NOT NULL REFERENCES resumes(id),
  number INTEGER NOT NULL,
  body TEXT NOT NULL,
  parent_id TEXT REFERENCES resume_versions(id),
  file_id TEXT REFERENCES files(id),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (resume_id, number)
) STRICT;
CREATE TABLE criteria (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL,
  weight INTEGER NOT NULL CHECK (weight BETWEEN 1 AND 10)
) STRICT;
CREATE TABLE match_reviews (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  resume_version_id TEXT NOT NULL REFERENCES resume_versions(id),
  method TEXT NOT NULL CHECK (method IN ('manual', 'local-ai')),
  model TEXT,
  prompt TEXT,
  description TEXT NOT NULL,
  results TEXT NOT NULL,
  points INTEGER NOT NULL,
  out_of INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE submissions (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id),
  resume_version_id TEXT REFERENCES resume_versions(id),
  file_id TEXT NOT NULL REFERENCES files(id),
  submitted_on TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE prompts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('match', 'edit')),
  name TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;
CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL,
  custom INTEGER NOT NULL,
  enabled INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX postings_by_source ON postings (source, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX postings_by_url ON postings (url) WHERE url IS NOT NULL;
CREATE TRIGGER resume_versions_frozen BEFORE UPDATE ON resume_versions
BEGIN SELECT RAISE(ABORT, 'A saved résumé version cannot be changed'); END;
CREATE TRIGGER files_frozen BEFORE UPDATE ON files
BEGIN SELECT RAISE(ABORT, 'A stored document cannot be changed'); END;
CREATE TRIGGER submissions_frozen BEFORE UPDATE ON submissions
BEGIN SELECT RAISE(ABORT, 'A submission record cannot be changed'); END;
INSERT INTO meta (key, value) VALUES ('catalog_version', '1');
INSERT INTO companies (id, name, created_at) VALUES ('842c6340-2362-4460-890c-69ec309a0acf', 'Alder Labs', '2026-12-15T20:36:32.779Z');
INSERT INTO companies (id, name, created_at) VALUES ('046e4eb1-0406-4ecb-a23c-69db59043bb2', 'Reed Health', '2026-12-15T20:36:32.790Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('behavioral-disagreement', 'catalog', 'Describe a disagreement with a colleague about the right approach. How was it settled?', '["Any role"]', '["conflict","collaboration"]', '["behavioral"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.757Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('behavioral-mistake', 'catalog', 'Tell me about a mistake that affected other people. What did you do next?', '["Any role"]', '["accountability"]', '["behavioral"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.758Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('behavioral-unclear-goal', 'catalog', 'Describe a time the goal was unclear. How did you decide what to do first?', '["Any role"]', '["ambiguity"]', '["behavioral"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.758Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('coding-log-top-errors', 'catalog', 'Read a log too large for memory and report the ten most frequent error messages.', '["Backend Engineer","Data Engineer","Platform Engineer","Software Engineer"]', '["streaming","counting"]', '["coding"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.758Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('coding-dependency-order', 'catalog', 'Given tasks and the tasks each one depends on, return an order in which they can run, or report the cycle that prevents it.', '["Backend Engineer","Data Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]', '["graphs"]', '["coding"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.758Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('coding-sessionize-events', 'catalog', 'Group a stream of user events into sessions that end after thirty minutes without activity.', '["Data Engineer","Machine Learning Engineer","Data Scientist","Backend Engineer"]', '["streaming","time windows"]', '["coding"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('data-event-stream-model', 'catalog', 'Design the model for an event stream that analysts and product features both read.', '["Data Engineer","Machine Learning Engineer","Data Scientist"]', '["events","schemas"]', '["data-modeling"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('data-late-arrivals', 'catalog', 'Daily totals change when records arrive late. Design tables and jobs that keep reports correct.', '["Data Engineer","Data Scientist"]', '["pipelines","corrections"]', '["data-modeling"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('data-slowly-changing', 'catalog', 'Customers change plans and addresses. Model the history so any past report can be reproduced.', '["Data Engineer","Data Scientist","Backend Engineer"]', '["history","warehousing"]', '["data-modeling"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('screen-owned-project', 'catalog', 'Describe a project you owned from the first decision to the result.', '["Any role"]', '["ownership"]', '["screen"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('screen-why-this-role', 'catalog', 'Which part of this role matches work you have already done, and which part would be new to you?', '["Any role"]', '["motivation"]', '["screen"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('screen-recent-impact', 'catalog', 'What changed for users or for your team because of your most recent piece of work?', '["Any role"]', '["impact"]', '["screen"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('design-webhook-delivery', 'catalog', 'Design a webhook delivery service.', '["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]', '["queues","reliability","retries"]', '["system-design"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('design-notification-service', 'catalog', 'Design a service that sends email, text and push notifications and respects each person''s preferences.', '["Backend Engineer","Software Engineer","Full-stack Engineer","Mobile Engineer"]', '["queues","preferences"]', '["system-design"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('design-job-scheduler', 'catalog', 'Design a scheduler that runs millions of delayed and recurring jobs on time.', '["Backend Engineer","Platform Engineer","Software Engineer"]', '["scheduling","reliability"]', '["system-design"]', '[]', '{"kind":"original","name":"Interview Roundbook"}', 'CC0-1.0', 0, '2026-12-15T20:36:32.759Z');
INSERT INTO questions (id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at) VALUES ('own:15f7814f-b1c4-4778-bb10-d5376702c3f8', 'private', 'How do you test a queue?', '["Any role"]', '[]', '["coding"]', '[]', NULL, NULL, 0, '2026-12-15T20:36:32.795Z');
INSERT INTO answers (question_id, body, updated_at) VALUES ('design-webhook-delivery', 'Queue, worker, dead letters', '2026-12-15T20:36:32.793Z');
INSERT INTO diagrams (question_id, scene, updated_at) VALUES ('design-webhook-delivery', '{"type":"excalidraw","version":2,"source":"roundbook","elements":[{"id":"queue","type":"rectangle","x":10,"y":20,"width":120,"height":60,"text":"private-queue-box"}],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}', '2026-12-15T20:36:32.793Z');
INSERT INTO processes (id, company_id, role) VALUES ('df6a8b6d-dae6-4b78-b59a-1ea8cdf8e83f', '842c6340-2362-4460-890c-69ec309a0acf', 'Data Engineer');
INSERT INTO processes (id, company_id, role) VALUES ('074ea92e-f7ac-46ea-93aa-48ed21869e7a', '046e4eb1-0406-4ecb-a23c-69db59043bb2', 'Data Engineer');
INSERT INTO processes (id, company_id, role) VALUES ('0e22c182-2ab0-4e2d-809f-d7e33778a7d9', '842c6340-2362-4460-890c-69ec309a0acf', 'Backend Engineer');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('770fd84b-da05-4500-8437-c8491f5b6b58', 'df6a8b6d-dae6-4b78-b59a-1ea8cdf8e83f', 0, 'Screen', 'screen', 'suggested');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('c97454e1-1d0f-4060-ada5-687f9017448d', 'df6a8b6d-dae6-4b78-b59a-1ea8cdf8e83f', 1, 'Data modeling', 'data-modeling', 'suggested');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('773b7af2-2d86-4458-b6c6-2eff7157f5e7', 'df6a8b6d-dae6-4b78-b59a-1ea8cdf8e83f', 2, 'Team interview', 'behavioral', 'suggested');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('9ec3ee59-9bfc-46dc-9470-102670725ebc', '074ea92e-f7ac-46ea-93aa-48ed21869e7a', 0, 'Intro Call', 'screen', 'employer');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('1e4546c8-2e1c-4100-a736-6f04f8959647', '074ea92e-f7ac-46ea-93aa-48ed21869e7a', 1, 'Data Modeling Exercise', 'data-modeling', 'employer');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('245c1527-0ca8-4041-b3fa-0ce45effbdce', '074ea92e-f7ac-46ea-93aa-48ed21869e7a', 2, 'Technical Deep Dive', 'coding', 'employer');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('13b41d48-b386-4d94-a5d5-cebad4a677e3', '074ea92e-f7ac-46ea-93aa-48ed21869e7a', 3, 'Team Interview', 'behavioral', 'employer');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('a472cdef-84d1-474a-b38e-ee7edb5b514c', '0e22c182-2ab0-4e2d-809f-d7e33778a7d9', 0, 'Screen', 'screen', 'suggested');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('9f317ae3-b7bf-4cab-8800-75f33e9002a0', '0e22c182-2ab0-4e2d-809f-d7e33778a7d9', 1, 'System design', 'system-design', 'suggested');
INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES ('0b515f41-7a45-462b-b794-39394c6a5623', '0e22c182-2ab0-4e2d-809f-d7e33778a7d9', 2, 'Collaboration', 'behavioral', 'suggested');
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('770fd84b-da05-4500-8437-c8491f5b6b58', 'screen-owned-project', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('770fd84b-da05-4500-8437-c8491f5b6b58', 'screen-why-this-role', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('770fd84b-da05-4500-8437-c8491f5b6b58', 'screen-recent-impact', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('c97454e1-1d0f-4060-ada5-687f9017448d', 'data-event-stream-model', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('c97454e1-1d0f-4060-ada5-687f9017448d', 'data-late-arrivals', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('c97454e1-1d0f-4060-ada5-687f9017448d', 'data-slowly-changing', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('773b7af2-2d86-4458-b6c6-2eff7157f5e7', 'behavioral-disagreement', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('773b7af2-2d86-4458-b6c6-2eff7157f5e7', 'behavioral-mistake', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('773b7af2-2d86-4458-b6c6-2eff7157f5e7', 'behavioral-unclear-goal', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('9ec3ee59-9bfc-46dc-9470-102670725ebc', 'screen-owned-project', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('9ec3ee59-9bfc-46dc-9470-102670725ebc', 'screen-why-this-role', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('9ec3ee59-9bfc-46dc-9470-102670725ebc', 'screen-recent-impact', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('1e4546c8-2e1c-4100-a736-6f04f8959647', 'data-event-stream-model', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('1e4546c8-2e1c-4100-a736-6f04f8959647', 'data-late-arrivals', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('1e4546c8-2e1c-4100-a736-6f04f8959647', 'data-slowly-changing', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('245c1527-0ca8-4041-b3fa-0ce45effbdce', 'coding-log-top-errors', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('245c1527-0ca8-4041-b3fa-0ce45effbdce', 'coding-dependency-order', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('245c1527-0ca8-4041-b3fa-0ce45effbdce', 'coding-sessionize-events', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('13b41d48-b386-4d94-a5d5-cebad4a677e3', 'behavioral-disagreement', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('13b41d48-b386-4d94-a5d5-cebad4a677e3', 'behavioral-mistake', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('13b41d48-b386-4d94-a5d5-cebad4a677e3', 'behavioral-unclear-goal', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('a472cdef-84d1-474a-b38e-ee7edb5b514c', 'screen-owned-project', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('a472cdef-84d1-474a-b38e-ee7edb5b514c', 'screen-why-this-role', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('a472cdef-84d1-474a-b38e-ee7edb5b514c', 'screen-recent-impact', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('9f317ae3-b7bf-4cab-8800-75f33e9002a0', 'design-webhook-delivery', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('9f317ae3-b7bf-4cab-8800-75f33e9002a0', 'design-notification-service', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('9f317ae3-b7bf-4cab-8800-75f33e9002a0', 'design-job-scheduler', 2);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('0b515f41-7a45-462b-b794-39394c6a5623', 'behavioral-disagreement', 0);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('0b515f41-7a45-462b-b794-39394c6a5623', 'behavioral-mistake', 1);
INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('0b515f41-7a45-462b-b794-39394c6a5623', 'behavioral-unclear-goal', 2);
INSERT INTO postings (id, source, external_id, url, company, title, location, remote, description, posted_at, first_seen_at, last_checked_at, availability, triage, search_id) VALUES ('3f50561d-335a-4e1a-b9b4-558676786bef', 'pasted', NULL, NULL, 'Alder Labs', 'Senior Backend Engineer', 'Remote', 1, '', NULL, '2026-12-15T20:36:32.776Z', '2026-12-15T20:36:32.776Z', 'open', 'interested', NULL);
INSERT INTO postings (id, source, external_id, url, company, title, location, remote, description, posted_at, first_seen_at, last_checked_at, availability, triage, search_id) VALUES ('e50e9236-e252-4bc7-9826-37932050d239', 'pasted', NULL, NULL, 'Alder Labs', 'Data Engineer', 'Remote', 1, '', NULL, '2026-12-15T20:36:32.786Z', '2026-12-15T20:36:32.786Z', 'open', 'interested', NULL);
INSERT INTO postings (id, source, external_id, url, company, title, location, remote, description, posted_at, first_seen_at, last_checked_at, availability, triage, search_id) VALUES ('d527343e-2805-47fa-86fe-18eac9f95b51', 'pasted', NULL, NULL, 'Reed Health', 'Data Engineer - EU', 'Remote', 1, 'Reed Health keeps clinic records in step.

INTERVIEW PROCESS

We want you to show your best work. The steps are, in order:

1. Intro Call (30m) - Talk through the role and your questions.

2. Data Modeling Exercise (1h) - Shape a small set of clinic events.

3. Technical Deep Dive (1h) - Walk us through a pipeline you own.

4. Team Interview (45m) - Meet two future colleagues.

BENEFITS

- Paid leave

- Equipment budget', NULL, '2026-12-15T20:36:32.789Z', '2026-12-15T20:36:32.789Z', 'open', 'interested', NULL);
INSERT INTO positions (id, company_id, posting_id, title, role, location, url, description, status, created_at, updated_at) VALUES ('9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', '842c6340-2362-4460-890c-69ec309a0acf', '3f50561d-335a-4e1a-b9b4-558676786bef', 'Senior Backend Engineer', 'Backend Engineer', 'Remote', NULL, '', 'Applied', '2026-12-15T20:36:32.781Z', '2026-12-15T20:36:32.845Z');
INSERT INTO positions (id, company_id, posting_id, title, role, location, url, description, status, created_at, updated_at) VALUES ('12a2cec4-689f-47ec-8a66-8e2c6c712834', '842c6340-2362-4460-890c-69ec309a0acf', 'e50e9236-e252-4bc7-9826-37932050d239', 'Data Engineer', 'Data Engineer', 'Remote', NULL, '', 'Interested', '2026-12-15T20:36:32.787Z', '2026-12-15T20:36:32.787Z');
INSERT INTO positions (id, company_id, posting_id, title, role, location, url, description, status, created_at, updated_at) VALUES ('858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', '046e4eb1-0406-4ecb-a23c-69db59043bb2', 'd527343e-2805-47fa-86fe-18eac9f95b51', 'Data Engineer - EU', 'Data Engineer', 'Remote', NULL, 'Reed Health keeps clinic records in step.

INTERVIEW PROCESS

We want you to show your best work. The steps are, in order:

1. Intro Call (30m) - Talk through the role and your questions.

2. Data Modeling Exercise (1h) - Shape a small set of clinic events.

3. Technical Deep Dive (1h) - Walk us through a pipeline you own.

4. Team Interview (45m) - Meet two future colleagues.

BENEFITS

- Paid leave

- Equipment budget', 'Applied', '2026-12-15T20:36:32.791Z', '2026-12-15T20:36:32.797Z');
INSERT INTO status_events (id, position_id, status, at) VALUES (1, '9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', 'Interested', '2026-12-15T20:36:32.781Z');
INSERT INTO status_events (id, position_id, status, at) VALUES (2, '12a2cec4-689f-47ec-8a66-8e2c6c712834', 'Interested', '2026-12-15T20:36:32.787Z');
INSERT INTO status_events (id, position_id, status, at) VALUES (3, '858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', 'Interested', '2026-12-15T20:36:32.791Z');
INSERT INTO status_events (id, position_id, status, at) VALUES (4, '858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', 'Applied', '2026-12-15T20:36:32.797Z');
INSERT INTO status_events (id, position_id, status, at) VALUES (5, '9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', 'Applied', '2026-12-15T20:36:32.845Z');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('d3bc2796-642b-46bc-8ada-a6847a19d99a', '9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', 0, 'Screen', 'screen', 'suggested');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('e5bae599-ffcd-4e22-a8a6-928ddc9ea130', '9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', 1, 'System design', 'system-design', 'suggested');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('42644adb-6068-49cb-8812-80f659e4906c', '9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', 2, 'Collaboration', 'behavioral', 'suggested');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('c67127c3-efb3-40d7-a62e-1b141cb5b7c8', '12a2cec4-689f-47ec-8a66-8e2c6c712834', 0, 'Screen', 'screen', 'suggested');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('a70f106c-6e6d-4e6f-bee5-f3be01d57ed1', '12a2cec4-689f-47ec-8a66-8e2c6c712834', 1, 'Data modeling', 'data-modeling', 'suggested');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('9c5535dc-b55c-4d82-a292-1de26790190c', '12a2cec4-689f-47ec-8a66-8e2c6c712834', 2, 'Team interview', 'behavioral', 'suggested');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('14eb449e-2160-4810-90eb-9157c147222c', '858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', 0, 'Intro Call', 'screen', 'employer');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('ae301cb4-95eb-48e5-88b6-1e506268a559', '858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', 1, 'Data Modeling Exercise', 'data-modeling', 'employer');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('f9603b27-84d6-4bea-823e-bef356a818e7', '858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', 2, 'Technical Deep Dive', 'coding', 'employer');
INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES ('a42affd4-a6ce-424a-9a3e-cc8b097f15ae', '858a6e8a-79ea-48b9-a8e2-e24cf7ebb0b5', 3, 'Team Interview', 'behavioral', 'employer');
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('d3bc2796-642b-46bc-8ada-a6847a19d99a', 'screen-owned-project', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('d3bc2796-642b-46bc-8ada-a6847a19d99a', 'screen-why-this-role', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('d3bc2796-642b-46bc-8ada-a6847a19d99a', 'screen-recent-impact', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('e5bae599-ffcd-4e22-a8a6-928ddc9ea130', 'design-webhook-delivery', 0, '2026-12-15T20:36:32.795Z');
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('e5bae599-ffcd-4e22-a8a6-928ddc9ea130', 'design-notification-service', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('e5bae599-ffcd-4e22-a8a6-928ddc9ea130', 'design-job-scheduler', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('42644adb-6068-49cb-8812-80f659e4906c', 'behavioral-disagreement', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('42644adb-6068-49cb-8812-80f659e4906c', 'behavioral-mistake', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('42644adb-6068-49cb-8812-80f659e4906c', 'behavioral-unclear-goal', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('c67127c3-efb3-40d7-a62e-1b141cb5b7c8', 'screen-owned-project', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('c67127c3-efb3-40d7-a62e-1b141cb5b7c8', 'screen-why-this-role', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('c67127c3-efb3-40d7-a62e-1b141cb5b7c8', 'screen-recent-impact', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('a70f106c-6e6d-4e6f-bee5-f3be01d57ed1', 'data-event-stream-model', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('a70f106c-6e6d-4e6f-bee5-f3be01d57ed1', 'data-late-arrivals', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('a70f106c-6e6d-4e6f-bee5-f3be01d57ed1', 'data-slowly-changing', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('9c5535dc-b55c-4d82-a292-1de26790190c', 'behavioral-disagreement', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('9c5535dc-b55c-4d82-a292-1de26790190c', 'behavioral-mistake', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('9c5535dc-b55c-4d82-a292-1de26790190c', 'behavioral-unclear-goal', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('14eb449e-2160-4810-90eb-9157c147222c', 'screen-owned-project', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('14eb449e-2160-4810-90eb-9157c147222c', 'screen-why-this-role', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('14eb449e-2160-4810-90eb-9157c147222c', 'screen-recent-impact', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('ae301cb4-95eb-48e5-88b6-1e506268a559', 'data-event-stream-model', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('ae301cb4-95eb-48e5-88b6-1e506268a559', 'data-late-arrivals', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('ae301cb4-95eb-48e5-88b6-1e506268a559', 'data-slowly-changing', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('f9603b27-84d6-4bea-823e-bef356a818e7', 'coding-log-top-errors', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('f9603b27-84d6-4bea-823e-bef356a818e7', 'coding-dependency-order', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('f9603b27-84d6-4bea-823e-bef356a818e7', 'coding-sessionize-events', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('a42affd4-a6ce-424a-9a3e-cc8b097f15ae', 'behavioral-disagreement', 0, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('a42affd4-a6ce-424a-9a3e-cc8b097f15ae', 'behavioral-mistake', 1, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('a42affd4-a6ce-424a-9a3e-cc8b097f15ae', 'behavioral-unclear-goal', 2, NULL);
INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES ('14eb449e-2160-4810-90eb-9157c147222c', 'own:15f7814f-b1c4-4778-bb10-d5376702c3f8', 3, NULL);
INSERT INTO position_notes (position_id, question_id, body, updated_at) VALUES ('9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', 'design-webhook-delivery', 'They run on one region', '2026-12-15T20:36:32.794Z');
INSERT INTO practice_log (id, question_id, company, round, at) VALUES (1, 'design-webhook-delivery', 'Alder Labs', 'System design', '2026-12-15T20:36:32.795Z');
INSERT INTO files (id, name, mime, sha256, bytes, created_at) VALUES ('d2f85042-8e47-4f67-b4f5-29a3c8d5ab98', 'General-v1.pdf', 'application/pdf', '69c7cb430cb38b8dd59621d5b22bbcbfbd00a3b8043920fe826d75edc21caa64', X'255044462d312e330a25ffffffff0a372030206f626a0a3c3c0a2f54797065202f506167650a2f506172656e742031203020520a2f4d65646961426f78205b30203020363132203739325d0a2f436f6e74656e74732035203020520a2f5265736f75726365732036203020520a2f55736572556e697420310a3e3e0a656e646f626a0a362030206f626a0a3c3c0a2f50726f63536574205b2f504446202f54657874202f496d61676542202f496d61676543202f496d616765495d0a2f466f6e74203c3c0a2f46322038203020520a2f46332039203020520a3e3e0a2f436f6c6f725370616365203c3c0a3e3e0a3e3e0a656e646f626a0a352030206f626a0a3c3c0a2f4c656e677468203738350a2f46696c746572202f466c6174654465636f64650a3e3e0a73747265616d0a789cd5564d6fdb300cbdfb57e80f4413298992802087761fc00e03b6e636ecd0383130601d3014d8fefe48994a1cc7eb7a69bba1501deb83e4239f1e0dc6f1df0af85f2a68fabbeed5ebc3cfaffde1d3bb2bd3df77ce822bd9f982102913a6100dcf610cc541219772f0e093cc05804421b99833fae8cd7dffbdfbd1c18583abad4e8289c12448962261345bf6fd160d82d90edde7b5730e78e0c6005972ecde1b99f41b93ad77ec19ea3bf2083c220fd2f7b431e86dc1d836651e6563dc17b37ddfbdd9761f2f60fa064fe132225f816069c00465988096243c1225956263220f7984e90dbf5fe00c96029bce0d67b01c41067f8e93b1a10de48a6e6ca0c54a52ac928cc2e396c74ed77a1e7b7d1e36265a9fb8b6a1da903dc38601442ba5588f27aa29360dfc02f2f4e371e038203e98ce27660d25e04073a4d0680327da34d00d30177e45d687c43cab680fba3028ccfd191436cf915a8721f1febb2ec63c9df8c6e8c8fc9a22bebee1b974ce16c696a74471c2a83c219864c6dc5c7fe86e9e3d79813836efa91c93e74e6c9462b7ecd44c65e552d0d40e2319eadaa07b35cd8476240f9317d9a65cd291bd61644dbb882bc8d61105570b225c5a812dd183928f390de9e403b29a28e39af8ab95a3f965e08d70fb57763ee56577c1068e95ab21794e0901cac2a56f10eb93468867732f2757c9b050d9983dc4d02207770cfcf6c52e3e13f6c1c8762a57bd4a96635aa98662d3d0b628125969dc8fb486bdcaa6fc3ecc69c59641d542cec821049d13035908acf29d8ef229bb44d7a75c171ff5e85e554a4c1f348e61deeca25a126d2e368d8d72ad4ec5922af254a5abdbc0968e5ade70d7db31fcc18fd30d121036d32f4a420610b28f21fe73247c203224ed9578ce314c0bfd3c2b1f516be4b44e3be5e822374f5517824f59d1ba5e65423f96119a54e6f96568468ece176ecb891433023a85f808963c71378b998b0111325d7e0ad424d2d847441deae8e7dd9e15daa2e7ba44edf69389ffbfdbf337927529785a226b3ef5ecca87a4b2d2be1d17752729539bf62c7c4c0a2de6ec14362e2a8f7843f686bbb3cafc063ea6a3c40a656e6473747265616d0a656e646f626a0a31312030206f626a0a28496e7465727669657720526f756e64626f6f6b290a656e646f626a0a31322030206f626a0a28496e7465727669657720526f756e64626f6f6b290a656e646f626a0a31332030206f626a0a28443a32303236313231353230333633325a290a656e646f626a0a31342030206f626a0a2847656e6572616c207631290a656e646f626a0a31302030206f626a0a3c3c0a2f50726f6475636572203131203020520a2f43726561746f72203132203020520a2f4372656174696f6e44617465203133203020520a2f5469746c65203134203020520a3e3e0a656e646f626a0a31352030206f626a0a3c3c0a2f4c656e67746820323637360a2f46696c746572202f466c6174654465636f64650a3e3e0a73747265616d0a789c6d57095453571abef7bd97045982d9b530e82390800b4b429222011f50cbea822cb207501611101796445b4011daf414172ce3a15440c10e8e3ab69c5aad5da876baa83367d056ed393d533b9df64c5b7b8a75c6512137f3bf245af54c4efef7ee7df77ff7fecbf77f7fb27573532512210e5128aaa6b27c1d727fb683186be08167fe264848ddc6b50fe657413aebcb5b1bdd535c0897f98d9b2b1fcc6d701155d759ab3cf30e847cd6d4d46f6d75cf7dafc3a51d61b8322849736dd6058bbff93f88f672adfea3b97b8fe7fedabdcf1d45f2a35edfc294061bf937404413448a9062ebbdcfef6c8155f4c467bee77e0594cb10a218902a8f4cc2464f8180a7f44538de072416641021810aa4076404e4578484a023bc0fa7f581fc01212f014826483f42b302417a11f21681e48080e7deff062ffd4096f0deba6c9d8f3a912f6a8408e3c72c84f969ecdc7592791979e3545246df1571e0a01f9220056291164523038a43290825b212162b5883da6460157a5ac24a446a831ec35dadd01bf40ab541cbaf2a42f919afa290c0baeb997bc5f394beeb58459d245e98bb768d4c5cbf8e396e62c289303701030e664e34d14e26da39ae1d73ed1398dbb3874c349232af1b7711c7b52572b81db44107f36fa176d069e76e0cb573431c5786e797713738987065f085658898f0a2e0325a8cd016b03f8856a9136813065f24310994412fa645588d2368ad3e885648faf03e1ce01faa55fb1a7dd5da50319e837bc91d8a6164f2c888707ff2f3b7e407fff0c848951233342db83ce35cd83df04aecd3bdafbdb088c6f723a8a9a817060653578ebeba6381633635b5a0adfff5ace4d70ebea473cc06d0643a7f60c44c1d441512bd2c58a331800d2630c310a3d1a8838542913681d2eb82283e746a31a5d5198d06039828a61472a5129fab3d5a91623db0badc16bb680d9768318b6fb1f60f1a570e77adbee73d774d8722ab29d12f3e236dee92524374ae6a795f83657bbac6cb67768846605a1e1ec68546afede042f3f7373a14fd9159d11f72eb133abda5626fda2b2431262a311802a625794c0f538a009ad92695d2683441b4644aa54a0d43198bc5943a58d3163f2fae38c16f3629c4ca4b211181cf041843ae6019991f5cb5bfd25442365df4f2f74be652980ac750ddd5c6c66b1ba8b26969415b121f856ae74dc10782ef913f9ac747218432c44843f43a46aa90538ccb654f34789f69f947e4c2f838367e741e1bc6c7c9c5f3d6b3b5b567adb677376c78577e0ae74dddc26b4e9d2263b7a6c8d85bbf587f1afbe34f56db4f47c77eb4018ced504f6d907d21f2466280b0448f5948b78487b209e3d670dc8ba389d448d23083cf907d27f11d5c86e3f079c7978ecf0497ef4760c7694706d82c8722658473604b1825029a659218a351af53aa442e5b1512eaaa23e12f25839665b5730d9268366d29537ae9d2f421e6b3c6fd19ca5917043ea949d3fc4e0580812ec080c77b0def3dbf11efbdf049efa98d87a776ee9c3a3cc25f478aac7171d6a2a296b8b816d55e4c1f3b8105501bd3278e11c7de2b1547aaaa8f54548cd6541da9803482e7b480a947321ef77a85de6dacc2b3b5c43ee31bd457a634ca66a7aa53b72432a567cbd733f42f02af84fa144783bb6e980a889c8fab6e14ac47fae84f1dc9d48b8e16ea43c1e56f48c3df49d937a0ad03ed22004d0068631166551ebc98586cc0ac56a3d1ea01dc221d1ec7641d0edaac5b1156b72043df8ce790523c4efe69d7ad0cab0b4bd3d9a9c317a85defe71ecacc389cfbbea3e5cf8eaa1bb943696943b93720747652ca1c81d0299106c0c97bc5578b3b72004a8d562dc14f04d04e24f2f4b6b53bfeb6ad757297a53d53ee839935cde6b8e6fcbce6f8f816522a4467c28a933b89f39dd38474271687398e53eb2ca33535874b0a87ebeb478ac03b3e6555aeb27d246150a4000356f4e030fe343d9c6e528929aa75ecf6ce8e9f87aaceecce9a69a025b6255bf2f25a97a6eec88b2d7946f24bc08ef3aa1e4cfde938667a93ec5ff4ae7e23a674f7aaacee6c5bedbe74363132bab03bc3e9444dd034468473851af43b206a210aba83dc898550f3410038b312bd4ced4aad52c1339acb14dc4366ee308ac8532f6e396621335bab96d52550bb1d9b98527273efde8a77bb1db1d46063bb798bc7b51cd82df471d754a208fa4108f53ae02895987e80c592a1e773a5b77dc2cd2b228b5acde6d6a2a895f10bbc6f4b73db861fa232aa68c76afdc2145d40f9e8faea23e58131e98bf5399d253a38d102277e01d5af7333a0960da2f49ea469b53c23badd51b1bf2551a5026e960b85d4f071e71e21168972ec39f9dd99c9d6acb1b3933d770606a7ba69e2f0febd35c79ab8bcc9fc52f6c073e95d33aababff6aea8d11bcbb9259906f9a2a873073b3fae6f38b7bd6cbd3e3f366155947f883ca9724ff9ce4f36f255499e655a5c7130405c79bb4c2ebb0c3c0dab831fb10b9a9b046ca19facd4baae4fda02bf922e5d9f65dda794a53f57de3eb96dfb64c75ac09cd8f9c2cd57729b13e29bf3f25bcc80ba679f694a5f392f69e1a6d62b61b94bacbf9e3a4d3a934ac2ce4c0fbe72de421dc8eadf503b5850325855dd9f0b38b0910efc35fa8a11a179ce6bd3deeee2143c07c519e0696a944a1d41195cac16414127a3f84e1641d1f353576882443e02ec4f2649e4a215859c46e82d82b67551df31589ef3c6a0891643d3fa36c57e625bfdf9fe4847204f75ce5bd409410d509dcc4375ac44ce43dba412f26566002ced1ac44c4c9c344e1abeb0307cf8184f75d87bfa4a7cec2ce6333f9fa1fd1e9c16838d1e9cc2af84ff87538c02789c1eb790e98738155c76b43e89d34550002f01c1a8112ae7db9114e8456a92e91f8e58ccd2bcef624a44632b19c7d286b9e60036202170d3dd8680f840362036a001cbc99be4de4eb926441a250d0d95ef849248af23e4603fa637e25324bd9e38065ec5148ca70fe14f971d1ccdcc1c1d4a264fbb78fb26d3e4f247f3186f032278e71eb6eb4731a1e99c6cdd36d9beae2d4306bce39c2d5ffefc533c0e5a72f39bcde6167937a64ebf837167727118b5f87ec41b61c589578b46eaeb870b4b0ed7d48c5ac071be597641b9843eda2a21e1ec1305ca8a695af211b9f4e638369cb37df17a9d94dcf65b5ada9c6c7b6f43dd7badc9cd16ce178bfd2b47be7cd83497ed9ab02557a5846e839ef9636b684a75d286b33dabf8d4397f658a21d84acf8f14890700467ea4a681caa9599032cc3441cae2b1e0bfb43cf2b4b8e2bd2eea134739246ceb2a6a37c44fbe6f8f1b07b807e246bb71c0279d6facf004a37ce0020954dd420f17985c140a217c8c093c1d560e3c00f0e17920bae3e336d96d5593a56c53faf20f0e0e6cbed8d5f6f626e5bf64eb8ab237a6e7be3fd86ffb5295de5319919db53c366aa9243c78605bcd819cd48e3511715969b1d19c342cb8afb976b8e8817de02cedaa25891d334ce9f42158686366f009e15cbe0302218035600c9c8e95090505094b0b0a98999c25e6ececb8b81c501ea15b282fb797d932961ec9c7be27e051916354c0e1545139ea630ea04ce62da4e5ff0300a557333dc84e072239f3352aa017233b731d745e463a86c0f82c2aa0e6a026e63b188fa102410cb20880aca997914d28437dd41578ef7b6417be8d16817e81e03bd80fe6f08e9da944f9fc1d5a461b558846fe071374a58f0a656e6473747265616d0a656e646f626a0a31362030206f626a0a3c3c0a2f54797065202f466f6e7444657363726970746f720a2f466f6e744e616d65202f435a5a5a5a5a2b496e7465722d53656d69426f6c640a2f466c61677320340a2f466f6e7442426f78205b2d3737312e343834333735202d3333302e35363634303620323538332e30303738313320313131302e3833393834345d0a2f4974616c6963416e676c6520300a2f417363656e74203936382e37350a2f44657363656e74202d3234312e3231303933370a2f436170486569676874203732372e3533393036330a2f58486569676874203534352e3839383433380a2f5374656d5620300a2f466f6e7446696c6532203135203020520a3e3e0a656e646f626a0a31372030206f626a0a3c3c0a2f54797065202f466f6e740a2f53756274797065202f434944466f6e7454797065320a2f42617365466f6e74202f435a5a5a5a5a2b496e7465722d53656d69426f6c640a2f43494453797374656d496e666f203c3c0a2f5265676973747279202841646f6265290a2f4f72646572696e6720284964656e74697479290a2f537570706c656d656e7420300a3e3e0a2f466f6e7444657363726970746f72203136203020520a2f57205b30205b31333434203932322e333633323831203537342e3231383735203538382e333738393036203235312e393533313235203736382e353534363838203536392e333335393338203338382e363731383735203630382e383836373139203339362e393732363536203630352e3436383735203536382e383437363536203632342e303233343338203539312e333038353934203236312e3731383735203631312e383136343036203538322e353139353331203635302e333930363235203632352e343838323831203331382e383437363536203735392e323737333434203335332e303237333434203631322e333034363838203833392e333535343639203632342e303233343338203733362e383136343036203631322e333034363838203236312e3731383735203534392e3331363430365d5d0a2f434944546f4749444d6170202f4964656e746974790a3e3e0a656e646f626a0a31382030206f626a0a3c3c0a2f4c656e677468203239340a2f46696c746572202f466c6174654465636f64650a3e3e0a73747265616d0a789c5d51cb6e833010bcf3157b4c0f118110d34a08a94a2f1cfa50694f550e60af91a5625bc61cf8fb1a2f4daa5a82d1ceec2c78363d374f8d561ed23767788b1ea4d2c2e16466c7117a1c944eb21c84e27eabe29b8f9d4dd2606e97c9e3d86869a0aa1280f43dc893770bec1e85e9f16ee55e9d40a7f400bbcf731b9976b6f61b47d41e0e495d834019c63d77f6a51b11d268dd3722e8ca2ffbe0ba757c2c16218f7546bfc48dc0c9761c5da7074caa43387525c3a913d4e29fbc997af9b71b0264bc86af5b5988082c8b503e44c8374d92d613300222cb9c5a4e54dd13908f11c968184382638413012be9439ca6504b5990b60da316466441be721b4dbef2585fd6bbffde728d615dd935623e3b17d28d7b8db1ae812a8dd7d55b6357577c7e00eb549bd50a656e6473747265616d0a656e646f626a0a382030206f626a0a3c3c0a2f54797065202f466f6e740a2f53756274797065202f54797065300a2f42617365466f6e74202f435a5a5a5a5a2b496e7465722d53656d69426f6c640a2f456e636f64696e67202f4964656e746974792d480a2f44657363656e64616e74466f6e7473205b3137203020525d0a2f546f556e69636f6465203138203020520a3e3e0a656e646f626a0a31392030206f626a0a3c3c0a2f4c656e67746820333538340a2f46696c746572202f466c6174654465636f64650a3e3e0a73747265616d0a789c85580b585357b6de7b9f930411a2813cf0010ac14460a44208a1d647b0105eca439097f21434f21284085220f111a40a18d2ce0858293ae35bd04ab423566066aad7dbafed7468453b5fe756dbaf7e4e5b7b7bed74da0173b8eb9c0445e7de193ed639d9e7b1d7dafffad7639f9aed866224405a44d0527d71411172fc358084ebe182737c11c4bf6cdba6a9f118c8bbe50575958e21ee86c3c2caedc553e3413808b694eddcec1cff0ea1d93a7d794d9d63ec2180c308c270a4d16acdbd6643deace53f22ca85bbfbc58e7d16e7f9c8b8cc5e263ee3f21718526023fb06886084f1404852332efb490f77d1737f4b9de78fe1e17890ef10228930412ac87ba07209c8719011906f11e2e5825c77ca6d84f872904d20a7417e046da5208d20f0ac4b1cc85984664841142043203f21e4ba17045070fd0aa199412006908308b9f1404c08b9d3206083fbd7080955201520568466c11cb3ce83bc0ff2005022207359b4b8b52e457b911baa040fe1675608e3dfe249f305ba0db9e258269ffa59a00580dc910849902f52a210a4462fa11884227d45be58e2ab966bd4be121525f21509e46a1586b35ca252ab2472b592bd2b59c48ed8472422b8cf5d73dc715ea57eb627930b8c0bd6debecd8cdcb983b5da91914984b523f0430ba349346262464c5aad096b4d23586bb13023954cbecbdd9f91566b8cd462133c0dcf60f62d6482674cdabbbd266daf569b8f17e66bef6a61a0cd877fb8dd03c817d1db510042d522954cbe92a842a5ce93142c148529e47e7cfef45f3de7b150b6c91c5b7f48ea252e399455d09b676bc94e287fc9d6901759ada373c737d42eff557d5afdeab433bbed42f270a77e55458c5d412673b6afa8cbb2b321903d799fba4b97017e2f2214eda750a8c35612cd4aa2568729383502256b820f6141920b8932343c5cad165202219188a5527cbba46ff31a63776251d38a307d62f2f6188fbe20eb85f48883e68cb7dc3cd39ab545fb6367c6e765cd8dac8a5aae9f9bdc5d915f17ede7ea2ef40be0eb0ac24213942f6eae5e3a2ff9c81efb824e656ac49b898d5187dd25b367522eca04edb2c4c5004d38934ec7d1b9084892aa9149c3c3351aacf294023af0d353858544eea7680df6d464c7ce5bc8acbffe9d22cc7bb5b77ad1f7ef3212bfbca6a4a53aa6f40d9ed07d4d720e5d64dfaa7f3f3fff832de4d0f84456b5460818d433068196d783e25016b0c7cf5f41d4611ee1feaa505aea211173b32b94723e5fcec1131ece3a06a823124b552c1a0094bfdc8fe603201e529abda4910909e5bcc5b90a90a2c59f33a7bea9abff2b4efce443ac192d9146bf5a13569f33c3656e7395796043e9d5dafc5df35c7b5ed6c625faa49e9a447de79847ef1416fe1ecf1f4ceeaaf30e0aee38de5350ab595e9bb1ae6665682563a8ff06677c760baf7bd868fe92f9a2b3f4f640f9c2f895da82bdf7da9a3f7945a748b3972fcf2efae8d70d7f1d2cdf7a93b977f9b7ccbdeb9b7d16b9b67a2ae690b8c4233beaf669d6b7a56d3cb60940d64f3ea0751c11581a7008706e8780f0154cad835dc8d40249cdb16f8c0d5f7666f5b5a53d7e83a2d2a25b8a8b2d6bd20f6f5e5d9628e99fdbf0b697059373e730fff597f68c1d4ee88ca8385bb0e9cd0dc50d7d598ab52f2e4d33c582da484848dee0db79407b2cc02a99d3ad1a155663b912805701070591f80a66f2460f842705e606c568da3f6472f0a53ffd46bd36202f40177e82ecd94f8a3f4db3464559d33eb5bf66b6ef9f58d71619d9b66e02dcdbc3e4d24db0322982cc932a5249545c50816b09dfe15a117ece593dfd62cf285379ebad9d75b75a4b76eb3c8538626b5b8caead644b6b4c6c1b93cb47033e1b625b19fb5b1799c7ed71390bec6f91a0aa6143cdd50afd958686a1524744e375bc5148522812a216afb3f146c783e10246bd933fe07e8cd14c0e6ce014d82311f3b13222292902c49d3b82381d130ce62f7ad6313241303565ae2a14625626a44871e75726d3579d2996da74599f5b68cc464da545a7b35446e4c685ba9d9366d459c127f4b9f39867094caa8e0b098a557b1b862a2baed5f868d62c094930a4060160acc622d0380b2d98aed38198f239a8a67476dd3799ee775559753a6b15a7f489260b3371fe1cf3d872b4e65ac5b6618343dfe424ea252b703f95c017a01950ade261a93620433f00246373a02f9bf7c4107540c0299dbe221b66faef9597dfed670ee1fc1d96c8c88e5ae63ddea871cc6cbe633a99d29699792079fc96037d728bae409e5c3e95a81c612b514ce5ce7eb7056f168935b35db4fec9c6583af7dcfa2d045f222e2f1bd6d8a30004f1e42362e0e9c17b3043244481a733e035322e13a849ba7de8946d458c482d5d343f46de718cceedeec6ae138309d12e74a7ab6bd7ab0e2be8f91cf7380ea83ce59c1dd3123ad0a20fcf515d33569dc9b3ed33249be2498fbd90ce65fee7f0ee9cabedf665e4ed5d565db3d32db1800ec7e3696e816424524dcbced39d137960ac6ee7d8817253b487d0d62ff688d995bcb93536a6754b499b2ea6ddab1dd317dfc2546bec061fa21c0fee5b901377b474a8a1e18abee26a8d61b80abc6462baf009f4112d40bf98bc3bceb0e972f25bde6f78f7a7e8e1cfdac1264b961e3458e0a10e23ac055c3ea4660f33b72009040d0fe3c0b36799b161f36da3f1b6b9f98ed178477c05677cfb10670c0e32a71f7ecb9cbe72611f160c8d60c1be16e61fc343cc780ba86349f18023c5bcff9f16be58859f52a314b7ee38b87ab505a841ba99ce315cc11badfdc86c7ebffa74b431236b4fdcf82df2a6bd00fc03fd0b9d046b819554ab3194bd29f0e4614e47812a017413926efcdfa91511f14dc9eb1ba32ed78f9acd1f189659f73283e4fcab644e76cb2bd189db574437a6edbdb96ddb3b8694aedfb732c7dd4e3ad0a2ad4fd1faa7607a062dd27ce2eb86c6af8f1fffa6e195af4f9677262777967347b10dafffe1114ebf7c9939f3e81173c676a21dcfbc3684dddb0f327f1bbac6fcd80eae42e4751a51cbf87cb404953a5537806a3fa472d4764eb7833272e73a55ce060396f9943c8eda4e9a7306bb36261c7ccfd878a3c963704e6bcdf6e3996e8b2bf7af357d626cf8a233db9296d29e1d65c80c59671147f5628f0fafe3908fcb8b2e1a0a7637db075666bdd0f4b9e5c097fb4e661fcad9f0cb4c754e6d64e6a11c04690f7b5026ca0a9040b57d5252391b8836d39a9e6ecdccea484fefc01e53bfb2e0aa233ff09b810a4b3822601f0afa234a837dd960820ca882b604cb7130a554f95012481542bccddd77919f7ba0d00f8eb804cfba8a290acf96bcb064b1901938cef40b154b96cef1201421bcd1c769be9b6aaa4382ab0c9bfda873e3c1546af08eddcdaba20f9a2bfc1ff751a9f2d23d1d7111bbcdaf843cee03b461c3806bf9145f8182a13de5a317087206bc3717a48e8017fd5f016f5bc0c6fbd9bc4b4fe29d376a6f7c36de296e2a36def9c81509613ae86155b03c98d3176b308ef1c5fff5b97d42cc586d64169366229ed8fa397e687f68bfc4d6192237da735983261f710556ea6cef444ffa16d63811545732074cb1b518928df197fabdc2868539efb4911bf63830635f1ee9993886671d313933c17b7420ad746602366fcfa702d80a0b99a9695a6682922a61d73eadd0fe53663ace965571bf4df8a4d09e9c5661bda0a4f601289f4eabb2479fabaf3a401d9a5c047b9782e9fde0b4ce504e0513a54a480414ee62fa865be66b172cf059e9dd3cb277fe0a9f850b5779b70c337d031dd2c0c592c5e280406907e45daf227b6f1753821f305e5bec470edbb7e20700c1f8dade5319e9a78f25307c505d36f980fa18d27a9073b91aae2d82f529954ff92c1370cb85d5ca644e76cfad1ea8119ff53217190ea4a40e76be5e76b5b6fa68f19c5fcb4acb8accd985a73baddbfec3ebe5bdf9011bd38ba297adf5fc85ffa11df9afa546ef4c0a5c5eb851b73241b6d8ff50756157265ba020dec7f85e4014b1b340899cbda953af889cb0577cb6c19aa24d13870a972852d7b0156ae218fd43c1eed59219dd3cb7f529136ab6b0303a3a9eeb30d48e88546a7c08bb1eb6a44c6b7a9d5d2f9fff7c6f4b36355caa935bbd62761636f7893ca37795358f35d4df3e50b64be7293abffb2f6dce9ad31e13dbcee856e957e42e4cd498f6df5d98f9b2f16fe7fb265b6336fa0c4c982d6fa793b29cf3f5b597b6945faeacbeb0096c0b830d6a0a508bdde74187c80680b327c49eb04b0b23de9f11ff9bccbbde6b35fee14973990f74c4ced29faa59f7e3d0c83fd63c6ec5bd274eb09b0888267613e1fe1c5b30bec76d19d4dc96e1bbebcc7a3ad7be75cb078e3dc2c43178b5105ebd0936c0163e1574b2e9a690decc2c19e2059e3a353ec60b84676a26ef43eb721f853a19a1e210e4507a8613f2a7a8c96490a55856741c7dd83ce30f2e855d19c54773539a936db69b2d0f2caf7db1871e74bf6cceef482e3087ff7279c7def5c64773f5571bd3cad5abeb9262b3974955aaa1d79baee9f50355e5b5abca758979ea5901b323720eeaebdfdd0ebca89face10ab5006a27b4f5912a99cc53ae540afe4dc926a3374e04fe7ce358e0d0bf28dd78f4cfcb98cb7f8ee8fef725dcd1d7f903803cae1713f94a6c43e4227869ec14db0b5387f10d479b9ceaa9a27a333f7c833a4c34f6ff643f0090001a913f722d34309c468f61c4b9936baec19d9463ca1e1b9dcbf9aa9e27c1063ec576d6a9d33aeb9f54f1f1aab0f8789e4417121a1d1d1aa2e36971ac005217dd84b269230a170ca27afa0cd2c39c91f47dd483bf473d2411f5d256b8f63ed2132df749a597371fd92848cea40789e94178ff3edc4b4426be0fe856201b7d0f4164c15cec979ebfc3d984916019b2c17c0df45578be0804cea40499583dfc56a4a35f4465e4ef30df03a4e79951186b0fb0aa90e7876ad879e966642352b085fd16f43dbb7654ffbf4b4e6d730a656e6473747265616d0a656e646f626a0a32302030206f626a0a3c3c0a2f54797065202f466f6e7444657363726970746f720a2f466f6e744e616d65202f445a5a5a5a5a2b496e7465722d526567756c61720a2f466c61677320340a2f466f6e7442426f78205b2d3733382e373639353331202d3332322e32363536323520323538332e30303738313320313130372e3931303135365d0a2f4974616c6963416e676c6520300a2f417363656e74203936382e37350a2f44657363656e74202d3234312e3231303933370a2f436170486569676874203732372e3533393036330a2f58486569676874203534352e3839383433380a2f5374656d5620300a2f466f6e7446696c6532203139203020520a3e3e0a656e646f626a0a32312030206f626a0a3c3c0a2f54797065202f466f6e740a2f53756274797065202f434944466f6e7454797065320a2f42617365466f6e74202f445a5a5a5a5a2b496e7465722d526567756c61720a2f43494453797374656d496e666f203c3c0a2f5265676973747279202841646f6265290a2f4f72646572696e6720284964656e74697479290a2f537570706c656d656e7420300a3e3e0a2f466f6e7444657363726970746f72203230203020520a2f57205b30205b31333434203837352e393736353633203536312e353233343338203536322e303131373139203936352e383230333133203538332e303037383133203534352e383938343338203631322e333034363838203234322e31383735203238382e303835393338203537312e323839303633203539392e363039333735203238312e3235203238382e303835393338203633382e363731383735203337362e343634383434203332372e313438343338203539302e383230333133203631322e333034363838203238382e303835393338203736342e363438343338203634332e353534363838203630392e383633323831203633302e38353933373520353030203632302e313137313838203536322e35203930332e333230333133203234322e31383735203539312e333038353934203534382e383238313235203539312e333038353934203330312e373537383133203631322e333034363838203831382e333539333735203532372e383332303331203337302e313137313838203631332e3238313235203638392e393431343036203536322e303131373139203634352e353037383133203634312e363031353633203736342e363438343338203536352e3432393638385d5d0a2f434944546f4749444d6170202f4964656e746974790a3e3e0a656e646f626a0a32322030206f626a0a3c3c0a2f4c656e677468203332370a2f46696c746572202f466c6174654465636f64650a3e3e0a73747265616d0a789c5d52cb6e833010bcf3157b4c0f11e1dd4a08a94a2f1cfa50694f550e602f115231962107febec6e32655916034b33bf6e07578ac9f6a352c14be994934bc503f2869789e2e4630757c1e5410c52407b178e6be626c75105a73b3ce0b8fb5ea272acb80287cb7e579312bed1ee5d4f1dda6bd1ac9665067da7d1e1ba73417adbf7964b5d021a82a92dcdbe59e5bfdd28e4ca1b3ee6b69ebc3b2eeadebd6f1b16aa6d8f10891c42479d6ad60d3aa3307e5c13e55d9dba70a58c97f656feafabfdd6421ee2afabad15c022207c58383d4d73288f7002f0a2cc36009a0878896ae70908115312045a7f781c5582c853d4367e261b3c787083b24b963316aa94f8db83902e61d3642ea042cf7bb2352e1e3e60088a9ff7788199265e8cc504b4575da0ef9f738b7f3deeec67596e2628c1da3bb406e7edbe406c5d73ba627bdb9dcfb039b85b13e0a656e6473747265616d0a656e646f626a0a392030206f626a0a3c3c0a2f54797065202f466f6e740a2f53756274797065202f54797065300a2f42617365466f6e74202f445a5a5a5a5a2b496e7465722d526567756c61720a2f456e636f64696e67202f4964656e746974792d480a2f44657363656e64616e74466f6e7473205b3231203020525d0a2f546f556e69636f6465203232203020520a3e3e0a656e646f626a0a342030206f626a0a3c3c0a3e3e0a656e646f626a0a332030206f626a0a3c3c0a2f54797065202f436174616c6f670a2f50616765732031203020520a2f4e616d65732032203020520a3e3e0a656e646f626a0a312030206f626a0a3c3c0a2f54797065202f50616765730a2f436f756e7420310a2f4b696473205b37203020525d0a3e3e0a656e646f626a0a322030206f626a0a3c3c0a2f4465737473203c3c0a20202f4e616d6573205b0a5d0a3e3e0a3e3e0a656e646f626a0a787265660a302032330a303030303030303030302036353533352066200a30303030303130363233203030303030206e200a30303030303130363830203030303030206e200a30303030303130353631203030303030206e200a30303030303130353430203030303030206e200a30303030303030323438203030303030206e200a30303030303030313331203030303030206e200a30303030303030303135203030303030206e200a30303030303035323437203030303030206e200a30303030303130333933203030303030206e200a30303030303031323436203030303030206e200a30303030303031313035203030303030206e200a30303030303031313433203030303030206e200a30303030303031313831203030303030206e200a30303030303031323137203030303030206e200a30303030303031333336203030303030206e200a30303030303034303836203030303030206e200a30303030303034333532203030303030206e200a30303030303034383830203030303030206e200a30303030303035333935203030303030206e200a30303030303039303533203030303030206e200a30303030303039333138203030303030206e200a30303030303039393933203030303030206e200a747261696c65720a3c3c0a2f53697a652032330a2f526f6f742033203020520a2f496e666f203130203020520a2f4944205b3c32613562643137373536636232623166323632333039343165616363363438353e203c32613562643137373536636232623166323632333039343165616363363438353e5d0a3e3e0a7374617274787265660a31303732370a2525454f460a', '2026-12-15T20:36:32.845Z');
INSERT INTO resumes (id, name, kind, position_id, created_at) VALUES ('8055a386-2ccc-47c4-8342-88aa244d670c', 'General', 'general', NULL, '2026-12-15T20:36:32.771Z');
INSERT INTO resume_versions (id, resume_id, number, body, parent_id, file_id, note, created_at) VALUES ('294cec1f-ac49-472d-8ec5-c923fb0dac8e', '8055a386-2ccc-47c4-8342-88aa244d670c', 1, '# Maya Okafor
maya@example.com · Portland, OR

## Experience
### Senior Engineer, Northwind Checkout | 2022–2026
- Maintained checkout; built webhook retries and failure logs.
- Added validation checks to nightly data loads.

## Skills
TypeScript, PostgreSQL', NULL, NULL, '', '2026-12-15T20:36:32.771Z');
INSERT INTO submissions (id, position_id, resume_version_id, file_id, submitted_on, note, created_at) VALUES ('9ab0a654-7bc6-4f75-8b42-dee0684f7718', '9e0c4c6d-44d4-4d8a-b1f3-e12328e68fe4', '294cec1f-ac49-472d-8ec5-c923fb0dac8e', 'd2f85042-8e47-4f67-b4f5-29a3c8d5ab98', '2026-12-10', 'Sent by email', '2026-12-15T20:36:32.845Z');
INSERT INTO prompts (id, kind, name, body) VALUES ('8f824570-97cd-457e-ad65-d7d5f1d88719', 'match', 'Strict evidence', 'Award points only for work the résumé describes directly. A listed skill with no example earns at most half of the points.');
INSERT INTO prompts (id, kind, name, body) VALUES ('1d7cf81b-e5ee-4ae4-979b-876962884fc2', 'match', 'Transferable experience', 'Accept closely related work as partial evidence, and say in the gap what is still missing.');
INSERT INTO prompts (id, kind, name, body) VALUES ('0f321d2a-7828-4e40-93cb-1ce8594417bc', 'edit', 'Lead with the closest experience', 'Reorder and tighten the wording so the experience closest to this posting comes first. Keep every fact unchanged.');
INSERT INTO prompts (id, kind, name, body) VALUES ('7af48242-ac71-402a-a389-78e1b208f46f', 'edit', 'Shorter, stronger bullets', 'Make each bullet one line that starts with a verb and states the outcome already written there.');
INSERT INTO prompts (id, kind, name, body) VALUES ('f750a98e-fa42-4095-a4d0-b49acea1f1f6', 'edit', 'Match the posting''s vocabulary', 'Where the résumé and the posting describe the same thing in different words, use the posting''s words.');
PRAGMA user_version = 1;
