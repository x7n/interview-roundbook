-- A version 4 workspace as the version 4 code wrote it: two jobs, a design answer and drawing, a job note, a behavioral answer and a goal, dumped as text so no database file is committed.
PRAGMA application_id = 1380077387;
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
INSERT INTO meta VALUES('catalog_version','1');
CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL,
  culture TEXT NOT NULL DEFAULT ''
) STRICT;
INSERT INTO companies VALUES('9fdd2826-090b-4bc3-94c7-a8f11bc09bf1','Alder Labs','2026-12-16T15:47:57.112Z','');
INSERT INTO companies VALUES('6642e281-a26b-4b4c-813d-324ac0317363','Finch Works','2026-12-16T15:47:57.120Z','');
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
INSERT INTO questions VALUES('behavioral-disagreement','catalog','Describe a disagreement with a colleague about the right approach. How was it settled?','["Any role"]','["conflict","collaboration"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-mistake','catalog','Tell me about a mistake that affected other people. What did you do next?','["Any role"]','["accountability"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-unclear-goal','catalog','Describe a time the goal was unclear. How did you decide what to do first?','["Any role"]','["ambiguity"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-hard-feedback','catalog','What is the hardest feedback you have received, and what did you change?','["Any role"]','["growth"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-said-no','catalog','Describe a time you said no to a request from someone senior.','["Any role"]','["judgment","communication"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-helped-teammate','catalog','Describe how you helped a teammate do work they could not do before.','["Any role"]','["mentoring"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-missed-deadline','catalog','Tell me about a deadline you knew you would miss. When did you say so, and to whom?','["Any role"]','["planning","communication"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-changed-mind','catalog','What is a strongly held opinion about your work that you changed, and what changed it?','["Any role"]','["learning"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('behavioral-without-authority','catalog','Describe a result you achieved through people who did not report to you.','["Any role"]','["influence"]','["behavioral"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-retry-queue','catalog','Implement a retry queue that runs each job at most a set number of times and waits longer after each failure.','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]','["queues","error handling"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-rate-limiter','catalog','Write a rate limiter that allows each caller a fixed number of requests in any rolling minute.','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]','["rate limiting","data structures"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-merge-intervals','catalog','Given a list of meetings with start and end times, return the gaps when everyone is free.','["Software Engineer","Backend Engineer","Frontend Engineer","Full-stack Engineer","Mobile Engineer","Machine Learning Engineer"]','["intervals","sorting"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-expiring-cache','catalog','Build an in-memory cache whose entries expire after a time limit and whose size never exceeds a maximum.','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer","Mobile Engineer"]','["caching","data structures"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-log-top-errors','catalog','Read a log too large for memory and report the ten most frequent error messages.','["Backend Engineer","Data Engineer","Platform Engineer","Software Engineer"]','["streaming","counting"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-dependency-order','catalog','Given tasks and the tasks each one depends on, return an order in which they can run, or report the cycle that prevents it.','["Backend Engineer","Data Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]','["graphs"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.092Z');
INSERT INTO questions VALUES('coding-typeahead','catalog','Build a search box that suggests results as someone types and never shows an answer to an older query.','["Frontend Engineer","Full-stack Engineer","Mobile Engineer"]','["async","user interface"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('coding-undo-redo','catalog','Add undo and redo to a small text or drawing editor.','["Frontend Engineer","Full-stack Engineer","Mobile Engineer","Software Engineer"]','["state","data structures"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('coding-virtual-list','catalog','Render a list of fifty thousand rows that stays smooth while scrolling.','["Frontend Engineer","Full-stack Engineer","Mobile Engineer"]','["performance","user interface"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('coding-sessionize-events','catalog','Group a stream of user events into sessions that end after thirty minutes without activity.','["Data Engineer","Machine Learning Engineer","Data Scientist","Backend Engineer"]','["streaming","time windows"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('coding-dedupe-records','catalog','Two data sources describe the same customers with small differences. Match the records and explain which matches you are unsure of.','["Data Engineer","Data Scientist","Machine Learning Engineer"]','["data quality","matching"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('coding-offline-sync','catalog','Write the logic that queues changes while a phone is offline and applies them when it reconnects.','["Mobile Engineer"]','["offline","conflicts"]','["coding"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('data-event-stream-model','catalog','Design the model for an event stream that analysts and product features both read.','["Data Engineer","Machine Learning Engineer","Data Scientist"]','["events","schemas"]','["data-modeling"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('data-late-arrivals','catalog','Daily totals change when records arrive late. Design tables and jobs that keep reports correct.','["Data Engineer","Data Scientist"]','["pipelines","corrections"]','["data-modeling"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('data-slowly-changing','catalog','Customers change plans and addresses. Model the history so any past report can be reproduced.','["Data Engineer","Data Scientist","Backend Engineer"]','["history","warehousing"]','["data-modeling"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('data-metric-definition','catalog','Two teams report different numbers of active users. Design one definition and the model behind it.','["Data Engineer","Data Scientist","Product Manager"]','["metrics","governance"]','["data-modeling"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('data-booking-schema','catalog','Design the database for a booking product in which two people must never hold the same slot.','["Backend Engineer","Data Engineer","Software Engineer","Full-stack Engineer"]','["constraints","transactions"]','["data-modeling"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('data-pipeline-quality','catalog','Design the checks that stop bad data from reaching a finance report.','["Data Engineer"]','["data quality","monitoring"]','["data-modeling"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('final-first-ninety-days','catalog','What would you want to learn and deliver in your first ninety days here?','["Any role"]','["planning","motivation"]','["final"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('final-questions-for-us','catalog','Which three questions would you ask this team before accepting an offer?','["Any role"]','["decision making"]','["final"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('final-best-environment','catalog','Describe the working conditions in which you do your best work, and the ones in which you do not.','["Any role"]','["self-awareness"]','["final"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('presentation-past-work','catalog','Present one piece of work in fifteen minutes: the problem, your part in it, the result and what you learned.','["Any role"]','["communication","storytelling"]','["presentation"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('presentation-portfolio-choice','catalog','Which project in your portfolio shows how you make decisions, and why that one?','["Product Designer"]','["portfolio"]','["presentation"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-data-quality-issue','catalog','Describe a data-quality issue you found, how you traced it, and what prevents it now.','["Data Engineer","Data Scientist","Machine Learning Engineer"]','["data quality","debugging"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-production-incident','catalog','Walk through a production incident you handled, from the first signal to the lasting fix.','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer","Data Engineer"]','["incidents","debugging"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-slow-endpoint','catalog','An endpoint became three times slower last week. How do you find out why?','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]','["performance","debugging"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-accessibility','catalog','How do you make sure a new interface works with a keyboard and a screen reader?','["Frontend Engineer","Full-stack Engineer","Mobile Engineer","Product Designer"]','["accessibility"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-page-performance','catalog','A page feels slow to customers but looks fast in your tests. What do you measure first?','["Frontend Engineer","Full-stack Engineer"]','["performance","measurement"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-app-crash','catalog','Crash reports rise after a release and you cannot reproduce the crash. What do you do?','["Mobile Engineer"]','["debugging","releases"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-experiment-reading','catalog','An experiment shows a gain in clicks and a loss in repeat visits. What do you recommend?','["Data Scientist","Product Manager","Machine Learning Engineer"]','["experiments","judgment"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-offline-online-gap','catalog','A model scores better offline and worse in production. List the causes you would check, in order.','["Machine Learning Engineer","Data Scientist"]','["evaluation","debugging"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-cost-reduction','catalog','Infrastructure cost doubled while traffic grew by a fifth. Where do you look?','["Platform Engineer","Data Engineer","Engineering Manager"]','["cost","capacity"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-prioritize-requests','catalog','Five customers ask for five different features. How do you decide what to build next?','["Product Manager","Product Designer"]','["prioritization","discovery"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-product-you-would-change','catalog','Pick a product you use every week. What would you change first, and how would you know it worked?','["Product Manager","Product Designer"]','["product sense","metrics"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-underperformance','catalog','Someone on your team has missed expectations for two months. What do you do, and in what order?','["Engineering Manager"]','["coaching","feedback"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-team-planning','catalog','Your team has three commitments and capacity for two. How do you handle the next planning meeting?','["Engineering Manager","Product Manager"]','["planning","trade-offs"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-hiring-bar','catalog','How do you decide whether to hire a candidate the interviewers disagree about?','["Engineering Manager"]','["hiring","judgment"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('depth-design-critique','catalog','Show a design you changed after feedback. What did the first version get wrong?','["Product Designer"]','["critique","iteration"]','["role-depth"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('screen-owned-project','catalog','Describe a project you owned from the first decision to the result.','["Any role"]','["ownership"]','["screen"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('screen-why-this-role','catalog','Which part of this role matches work you have already done, and which part would be new to you?','["Any role"]','["motivation"]','["screen"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('screen-recent-impact','catalog','What changed for users or for your team because of your most recent piece of work?','["Any role"]','["impact"]','["screen"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('screen-reason-for-moving','catalog','What are you looking for in your next role that your current one does not offer?','["Any role"]','["motivation"]','["screen"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('screen-explain-simply','catalog','Explain the most technical thing you worked on this year to someone outside your field.','["Any role"]','["communication"]','["screen"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('screen-team-shape','catalog','Describe the size and shape of your last team and the part you were responsible for.','["Any role"]','["collaboration"]','["screen"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-webhook-delivery','catalog','Design a webhook delivery service.','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]','["queues","reliability","retries"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-notification-service','catalog','Design a service that sends email, text and push notifications and respects each person''s preferences.','["Backend Engineer","Software Engineer","Full-stack Engineer","Mobile Engineer"]','["queues","preferences"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-job-scheduler','catalog','Design a scheduler that runs millions of delayed and recurring jobs on time.','["Backend Engineer","Platform Engineer","Software Engineer"]','["scheduling","reliability"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-file-storage','catalog','Design a service for uploading, sharing and versioning large files.','["Backend Engineer","Platform Engineer","Software Engineer","Full-stack Engineer"]','["storage","permissions"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-rate-limited-api','catalog','Design the request limits for a public API used by customers of very different sizes.','["Backend Engineer","Platform Engineer","Software Engineer"]','["rate limiting","fairness"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-payment-ledger','catalog','Design the ledger behind a payments product, where a lost or repeated entry costs money.','["Backend Engineer","Software Engineer"]','["consistency","idempotency"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-activity-feed','catalog','Design an activity feed for a product in which some accounts have millions of followers.','["Backend Engineer","Software Engineer","Full-stack Engineer","Mobile Engineer"]','["fan-out","caching"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-collaborative-editor','catalog','Design a document editor that several people can type in at once.','["Frontend Engineer","Full-stack Engineer","Backend Engineer","Software Engineer"]','["real time","conflicts"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-search-catalog','catalog','Design search for an online shop with frequent price and stock changes.','["Backend Engineer","Software Engineer","Data Engineer","Machine Learning Engineer"]','["indexing","freshness"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-deploy-pipeline','catalog','Design a deployment pipeline that can release a change to a small share of traffic and roll it back.','["Platform Engineer","Backend Engineer"]','["deployment","observability"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-metrics-platform','catalog','Design a platform that collects metrics from thousands of services and raises alerts.','["Platform Engineer","Data Engineer"]','["observability","time series"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-multi-region','catalog','A service runs in one region. Plan how it would keep working if that region failed.','["Platform Engineer","Backend Engineer"]','["availability","replication"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-secrets-management','catalog','Design how services receive, rotate and lose access to secrets.','["Platform Engineer"]','["security","rotation"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-recommendation-service','catalog','Design a recommendation service from training data to the request that shows a result.','["Machine Learning Engineer","Data Scientist","Backend Engineer"]','["ranking","serving"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-model-rollout','catalog','Design the process for replacing a model in production without making results worse for anyone.','["Machine Learning Engineer","Platform Engineer"]','["evaluation","deployment"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-retrieval-assistant','catalog','Design an assistant that answers questions from a company''s documents and shows its sources.','["Machine Learning Engineer","Backend Engineer","Software Engineer"]','["retrieval","evaluation"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-component-library','catalog','Design a component library shared by five product teams.','["Frontend Engineer","Full-stack Engineer","Product Designer"]','["interfaces","versioning"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-image-feed-mobile','catalog','Design an image feed for a phone on a slow and unreliable connection.','["Mobile Engineer","Frontend Engineer"]','["caching","networking"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('design-team-migration','catalog','Plan the move from one large application to services while the team keeps shipping.','["Engineering Manager","Backend Engineer","Platform Engineer"]','["migration","planning"]','["system-design"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('takehome-review-plan','catalog','You have four hours for a take-home project. How do you decide what to build, test and leave out?','["Any role"]','["scope","planning"]','["take-home"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
INSERT INTO questions VALUES('takehome-walkthrough','catalog','Walk through a project you built alone. Which decision would you change with another week?','["Any role"]','["trade-offs","communication"]','["take-home"]','[]','{"kind":"original","name":"Interview Roundbook"}','CC0-1.0',0,'2026-12-16T15:47:57.093Z');
CREATE TABLE answers (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
INSERT INTO answers VALUES('design-webhook-delivery',unistr('Accept events through an API and store them. Workers send each one to the customer''s URL and retry on failure.\u000a\u000aKeep a log so customers can see what failed.'),'2026-12-16T15:47:57.123Z');
INSERT INTO answers VALUES('behavioral-disagreement','We disagreed about a rewrite; I proposed a small fix first.','2026-12-16T15:47:57.127Z');
CREATE TABLE diagrams (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  scene TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
INSERT INTO diagrams VALUES('design-webhook-delivery','{"type":"excalidraw","version":2,"source":"roundbook","elements":[{"id":"a","type":"rectangle","x":40,"y":40,"width":160,"height":70,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"#a5d8ff","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"roundness":null,"seed":1,"version":2,"versionNonce":1,"isDeleted":false,"boundElements":[{"id":"a-t","type":"text"}],"updated":1,"link":null,"locked":false,"index":"a0"},{"id":"a-t","type":"text","x":80,"y":62,"width":80,"height":25,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"roundness":null,"seed":2,"version":2,"versionNonce":2,"isDeleted":false,"boundElements":null,"updated":1,"link":null,"locked":false,"index":"a2","fontSize":20,"fontFamily":5,"text":"API","textAlign":"center","verticalAlign":"middle","containerId":"a","originalText":"API","autoResize":true,"lineHeight":1.25},{"id":"b","type":"rectangle","x":320,"y":40,"width":160,"height":70,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"#a5d8ff","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"roundness":null,"seed":1,"version":2,"versionNonce":1,"isDeleted":false,"boundElements":[{"id":"b-t","type":"text"}],"updated":1,"link":null,"locked":false,"index":"a1"},{"id":"b-t","type":"text","x":360,"y":62,"width":80,"height":25,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"roundness":null,"seed":2,"version":2,"versionNonce":2,"isDeleted":false,"boundElements":null,"updated":1,"link":null,"locked":false,"index":"a3","fontSize":20,"fontFamily":5,"text":"Workers","textAlign":"center","verticalAlign":"middle","containerId":"b","originalText":"Workers","autoResize":true,"lineHeight":1.25}],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}','2026-12-16T15:47:57.125Z');
CREATE TABLE processes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  prepared INTEGER NOT NULL DEFAULT 0 CHECK (prepared IN (0, 1))
) STRICT;
INSERT INTO processes VALUES('171a2fdb-5f69-4c50-a375-e379205d3260','9fdd2826-090b-4bc3-94c7-a8f11bc09bf1',0);
INSERT INTO processes VALUES('76595c35-d3c9-489e-9b86-9d910f2cbe0b','6642e281-a26b-4b4c-813d-324ac0317363',0);
CREATE TABLE company_roles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  process_id TEXT NOT NULL REFERENCES processes(id),
  UNIQUE (company_id, name)
) STRICT;
INSERT INTO company_roles VALUES('5a96ccda-5b12-49a8-9369-3c7f98f4d67f','9fdd2826-090b-4bc3-94c7-a8f11bc09bf1','Backend Engineer','171a2fdb-5f69-4c50-a375-e379205d3260');
INSERT INTO company_roles VALUES('17437655-abad-4957-b158-29866c547919','6642e281-a26b-4b4c-813d-324ac0317363','Backend Engineer','76595c35-d3c9-489e-9b86-9d910f2cbe0b');
CREATE TABLE company_questions (
  company_id TEXT NOT NULL REFERENCES companies(id),
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  practiced_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (company_id, question_id)
) STRICT;
CREATE TABLE process_rounds (
  id TEXT PRIMARY KEY,
  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own'))
) STRICT;
INSERT INTO process_rounds VALUES('971f8bd2-5dbd-4cef-9903-6c8cacb5f47b','171a2fdb-5f69-4c50-a375-e379205d3260',0,'Screen','screen','suggested');
INSERT INTO process_rounds VALUES('8c5c1276-2e74-4355-8b7a-439bb4154294','171a2fdb-5f69-4c50-a375-e379205d3260',1,'System design','system-design','suggested');
INSERT INTO process_rounds VALUES('d1f23aa2-679f-4634-a501-93657ecda6c4','171a2fdb-5f69-4c50-a375-e379205d3260',2,'Collaboration','behavioral','suggested');
INSERT INTO process_rounds VALUES('80332663-c4b5-404f-951b-36cff3fc7cb9','76595c35-d3c9-489e-9b86-9d910f2cbe0b',0,'Screen','screen','suggested');
INSERT INTO process_rounds VALUES('480b5e40-c67a-46c0-9f9a-9eda9a0885f1','76595c35-d3c9-489e-9b86-9d910f2cbe0b',1,'System design','system-design','suggested');
INSERT INTO process_rounds VALUES('f51874c4-89c4-4fbf-a5d4-f3a0044d2c40','76595c35-d3c9-489e-9b86-9d910f2cbe0b',2,'Collaboration','behavioral','suggested');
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
INSERT INTO postings VALUES('8191c8e1-07dd-45d3-abf9-547408d730e5','pasted',NULL,NULL,'Alder Labs','Backend Engineer','Remote',1,'',NULL,'2026-12-16T15:47:57.105Z','2026-12-16T15:47:57.105Z','open','interested',NULL);
INSERT INTO postings VALUES('747577fd-dcf8-43c3-bd2e-e6b71e73a509','pasted',NULL,NULL,'Finch Works','Backend Engineer','Remote',1,'',NULL,'2026-12-16T15:47:57.119Z','2026-12-16T15:47:57.119Z','open','interested',NULL);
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
  /** The round the person says the job is at, used only while no round has a result. */
  at_round TEXT REFERENCES rounds(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
INSERT INTO positions VALUES('cf0d7441-2cc3-4351-907f-6e9f70b42b5a','9fdd2826-090b-4bc3-94c7-a8f11bc09bf1','8191c8e1-07dd-45d3-abf9-547408d730e5','Backend Engineer','Backend Engineer','Remote',NULL,'','Interested',NULL,'2026-12-16T15:47:57.115Z','2026-12-16T15:47:57.115Z');
INSERT INTO positions VALUES('0c4aeb1f-c3f6-4135-84ce-ed8bc5ffc0d9','6642e281-a26b-4b4c-813d-324ac0317363','747577fd-dcf8-43c3-bd2e-e6b71e73a509','Backend Engineer','Backend Engineer','Remote',NULL,'','Interested',NULL,'2026-12-16T15:47:57.121Z','2026-12-16T15:47:57.121Z');
CREATE TABLE status_events (
  id INTEGER PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
INSERT INTO status_events VALUES(1,'cf0d7441-2cc3-4351-907f-6e9f70b42b5a','Interested','2026-12-16T15:47:57.115Z');
INSERT INTO status_events VALUES(2,'0c4aeb1f-c3f6-4135-84ce-ed8bc5ffc0d9','Interested','2026-12-16T15:47:57.121Z');
CREATE TABLE rounds (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own')),
  result TEXT CHECK (result IN ('passed', 'ended')),
  result_on TEXT
) STRICT;
INSERT INTO rounds VALUES('5e88515b-bf96-479f-86fd-3b4401371aac','cf0d7441-2cc3-4351-907f-6e9f70b42b5a',0,'Screen','screen','suggested',NULL,NULL);
INSERT INTO rounds VALUES('92f4eb46-bda5-4bb7-826a-08a9c1b5a5e0','cf0d7441-2cc3-4351-907f-6e9f70b42b5a',1,'System design','system-design','suggested',NULL,NULL);
INSERT INTO rounds VALUES('2cba47d6-8ac6-4340-b305-671956ed5c17','cf0d7441-2cc3-4351-907f-6e9f70b42b5a',2,'Collaboration','behavioral','suggested',NULL,NULL);
INSERT INTO rounds VALUES('ad819149-04af-4d4a-9c58-e1e3cdb15a63','0c4aeb1f-c3f6-4135-84ce-ed8bc5ffc0d9',0,'Screen','screen','suggested',NULL,NULL);
INSERT INTO rounds VALUES('506b7d9f-39c7-4896-bafa-f3c89d615209','0c4aeb1f-c3f6-4135-84ce-ed8bc5ffc0d9',1,'System design','system-design','suggested',NULL,NULL);
INSERT INTO rounds VALUES('60334b99-66ca-4ba8-81d0-0fe60ff0550f','0c4aeb1f-c3f6-4135-84ce-ed8bc5ffc0d9',2,'Collaboration','behavioral','suggested',NULL,NULL);
CREATE TABLE round_questions (
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  practiced_at TEXT,
  PRIMARY KEY (round_id, question_id)
) STRICT;
INSERT INTO round_questions VALUES('5e88515b-bf96-479f-86fd-3b4401371aac','screen-owned-project',0,NULL);
INSERT INTO round_questions VALUES('5e88515b-bf96-479f-86fd-3b4401371aac','screen-why-this-role',1,NULL);
INSERT INTO round_questions VALUES('5e88515b-bf96-479f-86fd-3b4401371aac','screen-recent-impact',2,NULL);
INSERT INTO round_questions VALUES('92f4eb46-bda5-4bb7-826a-08a9c1b5a5e0','design-webhook-delivery',0,NULL);
INSERT INTO round_questions VALUES('92f4eb46-bda5-4bb7-826a-08a9c1b5a5e0','design-notification-service',1,NULL);
INSERT INTO round_questions VALUES('92f4eb46-bda5-4bb7-826a-08a9c1b5a5e0','design-job-scheduler',2,NULL);
INSERT INTO round_questions VALUES('2cba47d6-8ac6-4340-b305-671956ed5c17','behavioral-disagreement',0,NULL);
INSERT INTO round_questions VALUES('2cba47d6-8ac6-4340-b305-671956ed5c17','behavioral-mistake',1,NULL);
INSERT INTO round_questions VALUES('2cba47d6-8ac6-4340-b305-671956ed5c17','behavioral-unclear-goal',2,NULL);
INSERT INTO round_questions VALUES('ad819149-04af-4d4a-9c58-e1e3cdb15a63','screen-owned-project',0,NULL);
INSERT INTO round_questions VALUES('ad819149-04af-4d4a-9c58-e1e3cdb15a63','screen-why-this-role',1,NULL);
INSERT INTO round_questions VALUES('ad819149-04af-4d4a-9c58-e1e3cdb15a63','screen-recent-impact',2,NULL);
INSERT INTO round_questions VALUES('506b7d9f-39c7-4896-bafa-f3c89d615209','design-webhook-delivery',0,NULL);
INSERT INTO round_questions VALUES('506b7d9f-39c7-4896-bafa-f3c89d615209','design-notification-service',1,NULL);
INSERT INTO round_questions VALUES('506b7d9f-39c7-4896-bafa-f3c89d615209','design-job-scheduler',2,NULL);
INSERT INTO round_questions VALUES('60334b99-66ca-4ba8-81d0-0fe60ff0550f','behavioral-disagreement',0,NULL);
INSERT INTO round_questions VALUES('60334b99-66ca-4ba8-81d0-0fe60ff0550f','behavioral-mistake',1,NULL);
INSERT INTO round_questions VALUES('60334b99-66ca-4ba8-81d0-0fe60ff0550f','behavioral-unclear-goal',2,NULL);
CREATE TABLE position_notes (
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (position_id, question_id)
) STRICT;
INSERT INTO position_notes VALUES('cf0d7441-2cc3-4351-907f-6e9f70b42b5a','design-webhook-delivery','Ask about ordering.','2026-12-16T15:47:57.126Z');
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
INSERT INTO prompts VALUES('9fbe6a11-84bb-4116-8159-bc0c08aab5fc','match','Strict evidence','Award points only for work the résumé describes directly. A listed skill with no example earns at most half of the points.');
INSERT INTO prompts VALUES('8d48de9a-32f5-4677-a412-f17f9b4d70c5','match','Transferable experience','Accept closely related work as partial evidence, and say in the gap what is still missing.');
INSERT INTO prompts VALUES('bdd14927-7e04-44e4-96b8-d8d8ef5d5b5e','edit','Lead with the closest experience','Reorder and tighten the wording so the experience closest to this posting comes first. Keep every fact unchanged.');
INSERT INTO prompts VALUES('2a1130b3-5ead-4a77-a385-c301e7fb9b0b','edit','Shorter, stronger bullets','Make each bullet one line that starts with a verb and states the outcome already written there.');
INSERT INTO prompts VALUES('9b7ee53a-2d40-4a20-8be7-1b5e126e9d2a','edit','Match the posting''s vocabulary','Where the résumé and the posting describe the same thing in different words, use the posting''s words.');
CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL,
  custom INTEGER NOT NULL,
  enabled INTEGER NOT NULL
) STRICT;
CREATE TABLE goal (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  set_on TEXT NOT NULL,
  offer_by TEXT NOT NULL,
  start_by TEXT NOT NULL,
  research_by TEXT,
  apply_by TEXT,
  practice_by TEXT,
  interview_by TEXT,
  reached_on TEXT
) STRICT;
INSERT INTO goal VALUES(1,'2026-12-16','2027-03-01','2027-04-01',NULL,NULL,NULL,NULL,NULL);
CREATE TABLE goal_targets (
  role_id TEXT PRIMARY KEY REFERENCES company_roles(id) ON DELETE CASCADE,
  goal_id INTEGER NOT NULL DEFAULT 1 REFERENCES goal(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL
) STRICT;
INSERT INTO goal_targets VALUES('5a96ccda-5b12-49a8-9369-3c7f98f4d67f',1,0);
CREATE TABLE goal_steps (
  id TEXT PRIMARY KEY,
  goal_id INTEGER NOT NULL DEFAULT 1 REFERENCES goal(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  step TEXT NOT NULL CHECK (step IN ('research', 'apply', 'practice', 'interview', 'offer', 'start')),
  due TEXT NOT NULL,
  done_on TEXT
) STRICT;
CREATE TRIGGER resume_versions_frozen BEFORE UPDATE ON resume_versions
BEGIN SELECT RAISE(ABORT, 'A saved résumé version cannot be changed'); END;
CREATE TRIGGER files_frozen BEFORE UPDATE ON files
BEGIN SELECT RAISE(ABORT, 'A stored document cannot be changed'); END;
CREATE TRIGGER submissions_frozen BEFORE UPDATE ON submissions
BEGIN SELECT RAISE(ABORT, 'A submission record cannot be changed'); END;
CREATE UNIQUE INDEX postings_by_source ON postings (source, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX postings_by_url ON postings (url) WHERE url IS NOT NULL;
COMMIT;
PRAGMA user_version = 4;
