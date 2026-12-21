export const STAGES = {
  screen: "Screen",
  coding: "Coding",
  "system-design": "System design",
  "data-modeling": "Data modeling",
  "role-depth": "Role depth",
  behavioral: "Behavioral",
  "take-home": "Take-home",
  presentation: "Presentation",
  final: "Final conversation",
} as const;
export type Stage = keyof typeof STAGES;

export const BEHAVIORAL_CATEGORIES = [
  "Leadership & Ownership",
  "Collaboration & Influence",
  "Problem Solving & Judgment",
  "Execution & Results",
  "Failure & Growth",
  "Innovation & Strategy",
  "Values & Motivation",
] as const;
export type BehavioralCategory = typeof BEHAVIORAL_CATEGORIES[number];

export const QUESTION_TYPES = {
  behavioral: "Behavioral",
  "system-design": "System Design",
  coding: "Coding",
  "ai-coding": "AI Coding",
  unclassified: "Unclassified",
} as const;
export type QuestionType = keyof typeof QUESTION_TYPES;

// A broad or conflicting interview stage does not identify the kind of question.
export function legacyQuestionType(stages: readonly string[]): QuestionType {
  if (stages.length === 1 && (stages[0] === "behavioral" || stages[0] === "system-design" || stages[0] === "coding")) return stages[0];
  return "unclassified";
}

export const ANY_ROLE = "Any role";

export const STATUSES = [
  "Interested",
  "Applied",
  "Interviewing",
  "Offer",
  "Rejected",
  "Withdrawn",
] as const;
export type Status = (typeof STATUSES)[number];

/** The only fields a published question may carry. */
export interface CatalogQuestion {
  id: string;
  prompt: string;
  roles: string[];
  topics: string[];
  stages: Stage[];
  type?: QuestionType;
  source: { kind: "original" | "licensed"; name: string; url?: string };
  license: string;
  companies: { name: string; stage: Stage; sourceUrl: string }[];
}

export interface Catalog {
  format: 1;
  version: number;
  questions: CatalogQuestion[];
}

/** employer: named in the posting. suggested: a role template. own: added or confirmed by the person. */
export type RoundOrigin = "employer" | "suggested" | "own";

export interface QuestionSummary {
  category?: BehavioralCategory | null;
  id: string;
  origin: "catalog" | "private";
  type: QuestionType;
  prompt: string;
  roles: string[];
  topics: string[];
  stages: Stage[];
  companies: { name: string; stage: Stage; sourceUrl: string }[];
  source: { kind: string; name: string; url?: string } | null;
  license: string | null;
  retired: boolean;
  hasAnswer: boolean;
  hasDiagram: boolean;
  usedIn: { positionId: string; company: string; title: string; roundId: string; round: string; practicedAt: string | null; note: string }[];
  /** Companies that hold this question, with or without a job, and the process rounds that place it. */
  heldBy: { companyId: string; company: string; practicedAt: string | null; note: string; rounds: { roundId: string; round: string; roles: string }[] }[];
}

/** The system design parts written as a checklist of requirements, stored as a JSON list. */
export const DESIGN_LISTS = ["functional", "non-functional", "out-of-scope"] as const;
export const DESIGN_TEXTS = ["entities", "api", "flow", "high-level", "deep-dives"] as const;
export const DESIGN_PARTS = [...DESIGN_LISTS, ...DESIGN_TEXTS] as const;
export type DesignPart = (typeof DESIGN_PARTS)[number];

export interface Requirement {
  id: string;
  text: string;
  /** Checked off once the design answers it. */
  done: boolean;
}

export interface QuestionDetail extends QuestionSummary {
  /** Each part as saved, empty when nothing is. */
  design: Record<DesignPart, string>;
  drawings: { architecture: boolean; flow: boolean };
  answer: string;
  answeredAt: string | null;
  practiced: { at: string; company: string; round: string }[];
}

export interface RoundQuestion {
  category?: BehavioralCategory | null;
  type?: QuestionType;
  id: string;
  prompt: string;
  origin: "catalog" | "private";
  stages: Stage[];
  retired: boolean;
  hasAnswer: boolean;
  hasDiagram: boolean;
  practicedAt: string | null;
  note: string;
}

/** passed: the person moved on from this round. ended: the process stopped here. */
export type RoundResult = "passed" | "ended";

export interface Round {
  id: string;
  name: string;
  stage: Stage;
  origin: RoundOrigin;
  result: RoundResult | null;
  /** The day the result was recorded for, as YYYY-MM-DD. */
  resultOn: string | null;
  /** true when the round has no result of its own and counts as passed because a later round has one. */
  implied: boolean;
  questions: RoundQuestion[];
}

export interface StagePrep { parallel: string; done: boolean; minutes: number; notes: string }
export interface CompanyRound {
  prep?: StagePrep;
  id: string;
  name: string;
  stage: Stage;
  origin: RoundOrigin;
  questions: RoundQuestion[];
}

export interface CompanyProcess {
  id: string;
  /** false while the rounds are only a starting guess. */
  prepared: boolean;
  /** The roles that share this process. */
  roleIds: string[];
  rounds: CompanyRound[];
}

export interface CompanyRole {
  check?: { excerpt: string; feedback: string };
  id: string;
  name: string;
  processId: string;
  /** Other roles with the same rounds in the same order but a process of their own. They could share one. */
  sameRoundsAs: string[];
  /** The role is a target of the saved goal, so removing it removes that target. */
  inGoal: boolean;
}

export interface CompanySummary {
  id: string;
  name: string;
  hasCulture: boolean;
  /** Counts up with each company added, so the newest has the highest. */
  added: number;
  roles: string[];
  jobs: number;
  questions: number;
  practiced: number;
}

export interface CompanyDetail {
  id: string;
  name: string;
  culture: string;
  createdAt: string;
  roles: CompanyRole[];
  processes: CompanyProcess[];
  /** Every question the company holds, in a round or not. */
  questions: RoundQuestion[];
  /** The ones no round holds yet. */
  notInRound: RoundQuestion[];
  positions: { id: string; title: string; role: string; status: Status }[];
}

export type StepState = "done" | "now" | "todo" | "skipped";

export interface BoardRow {
  /** A position, or a posting still being considered at step 3. */
  kind: "position" | "posting";
  id: string;
  company: string;
  title: string;
  role: string;
  location: string;
  status: Status | "Discovered";
  stage: 3 | 4 | 5 | 6 | 7;
  steps: Record<"3" | "4" | "5" | "6" | "7", StepState>;
  rounds: { id: string; name: string; stage: Stage; origin: RoundOrigin; total: number; practiced: number }[];
  score: { points: number; outOf: number; version: string } | null;
  tailored: string | null;
  submitted: { on: string; document: string } | null;
  knownCompany: boolean;
  updatedAt: string;
  /** What the person is asked next: the offer after the last round passed, or how it ended after a round ended. */
  ask: "offer" | "ended" | null;
}

export interface Criterion {
  id: string;
  name: string;
  detail: string;
  weight: number;
}

export interface CriterionResult {
  criterionId: string;
  name: string;
  weight: number;
  points: number;
  evidence: string[];
  /** Quotes offered as evidence that do not occur in the résumé; they earn nothing. */
  rejected: string[];
  gap: string;
}

export interface MatchReview {
  id: string;
  resumeVersionId: string;
  version: string;
  method: "manual" | "local-ai";
  model: string | null;
  prompt: string | null;
  results: CriterionResult[];
  points: number;
  outOf: number;
  createdAt: string;
}

export interface Submission {
  id: string;
  submittedOn: string;
  note: string;
  document: string;
  fileId: string;
  sha256: string;
  size: number;
  /** null when the sent PDF was finished outside Roundbook. */
  version: string | null;
  createdAt: string;
}

export interface PositionDetail {
  id: string;
  company: string;
  companyId: string;
  /** The company's culture text, for the behavioral guide above an answer. */
  companyCulture: string;
  title: string;
  role: string;
  location: string;
  url: string | null;
  description: string;
  status: Status;
  createdAt: string;
  stage: BoardRow["stage"];
  steps: BoardRow["steps"];
  statusEvents: { status: Status; at: string }[];
  rounds: Round[];
  /** The round the person picked as where the job is, used only while no round has a result. */
  atRound: string | null;
  /** Changes with every edit to the job; an Undo is refused unless it still matches what the move answered. */
  updatedAt: string;
  /** What the person is asked next: set Offer after the last round passed, or Rejected or Withdrawn after one ended. */
  statusAsk: "offer" | "ended" | null;
  criteria: Criterion[];
  reviews: MatchReview[];
  submissions: Submission[];
  tailored: ResumeVersionSummary[];
  posting: {
    id: string;
    source: string;
    availability: Availability;
    lastCheckedAt: string;
  } | null;
}

/** unverified: the source could not confirm either way. */
export type Availability = "open" | "closed" | "unverified";
export type Triage = "new" | "reviewing" | "interested" | "dismissed";

export interface PostingSummary {
  id: string;
  source: string;
  url: string | null;
  company: string;
  title: string;
  role: string;
  location: string;
  remote: boolean;
  postedAt: string | null;
  firstSeenAt: string;
  lastCheckedAt: string;
  availability: Availability;
  triage: Triage;
  inLatestSearch: boolean;
  positionId: string | null;
  knownCompany: boolean;
}

export interface PostingDetail extends PostingSummary {
  description: string;
  employerRounds: string[];
  sourceReferences: { source: string; url: string | null; checkedAt: string | null }[];
}

export interface Source {
  id: string;
  kind: "index" | "greenhouse" | "lever" | "ashby";
  name: string;
  home: string;
  enabled: boolean;
  custom: boolean;
}

export interface SearchQuery {
  role: string;
  location: string;
  keywords: string;
  roles?: string[];
}

export interface ResumeVersionSummary {
  id: string;
  resumeId: string;
  number: number;
  label: string;
  note: string;
  parent: string | null;
  fileId: string | null;
  createdAt: string;
  submissions: number;
}

/** Where one version was sent, oldest first. */
export interface SentTo { positionId: string; company: string; title: string; submittedOn: string }

export interface Resume {
  nextNumber?: number;
  role?: string;
  id: string;
  name: string;
  kind: "general" | "tailored";
  positionId: string | null;
  versions: ResumeVersionSummary[];
}

export interface Prompt {
  id: string;
  kind: "match" | "edit";
  name: string;
  body: string;
}

export interface SuggestedEdit {
  find: string;
  replace: string;
  reason: string;
  /** Names and figures in the replacement that appear nowhere in the résumé. */
  unsupported: string[];
}

export interface AiStatus {
  state: "ready" | "no-model" | "not-running";
  port: number;
  model: string | null;
  models: { name: string; size: number }[];
  /** Models the runtime would forward to a hosted service. Never used. */
  hosted: string[];
  recommended: string;
}

/** `other-sign-in` is a sign-in that is not a ChatGPT subscription, such as an API key. */
export type AgentSignIn = "not-installed" | "not-logged-in" | "other-sign-in" | "logged-in";
export type AgentAttemptState = "checking" | "waiting" | "testing" | "connected" | "failed" | "cancelled";
export interface AgentAttempt {
  id: string;
  state: AgentAttemptState;
  error?: string;
}

export interface AgentStatus {
  signIn: AgentSignIn;
  /** This workspace chose Codex and its test answered. Usable only while `signIn` is `logged-in`. */
  added: boolean;
}

export interface Workspace {
  profile: string;
  dataDir: string;
  catalogVersion: number;
  catalogCount: number;
  privateQuestions: number;
  lastSearch: SearchQuery | null;
}

export const GOAL_STEPS = ["research", "apply", "practice", "interview", "offer", "start"] as const;
export type GoalStep = (typeof GOAL_STEPS)[number];

/** Whether the goal is for any time, or to start a job by a date. */
export type GoalTiming = "anytime" | "start";

export interface GoalDate {
  /** Year-month-day. null when there is none: the Offer step, and suggestions before a start date was ever saved. */
  date: string | null;
  /** false while the date is still a suggestion that moves with the start date. */
  edited: boolean;
}

export interface GoalTarget {
  roleId: string;
  companyId: string;
  company: string;
  role: string;
}

export interface GoalOwnStep {
  id: string;
  text: string;
  step: GoalStep;
  due: string | null;
  doneOn: string | null;
}

/** The one saved job goal. Counts for each step are read from the pages they come from, never saved here. */
export interface GoalDetail {
  setOn: string;
  timing: GoalTiming;
  /** Kept while the timing is Anytime, so choosing a start date again brings it back. */
  startBy: string | null;
  reachedOn: string | null;
  /** Saved dates, or suggestions for steps not edited. Read a step's due date with dueDate in shared/goal.ts, which hides these for Anytime. */
  dates: Record<GoalStep, GoalDate>;
  /** In the order they were added. */
  targets: GoalTarget[];
  ownSteps: GoalOwnStep[];
}

/** One job that has been applied for, with what the Applications page needs to place it. */
export interface ApplicationJob {
  id: string;
  companyId: string;
  company: string;
  title: string;
  role: string;
  status: Status;
  /** The day the résumé was sent, as YYYY-MM-DD. */
  appliedOn: string | null;
  /** The résumé version or document that was sent. */
  sent: string | null;
  rounds: { id: string; name: string; stage: Stage; result: RoundResult | null }[];
  atRound: string | null;
  updatedAt: string;
}

export interface Applications {
  /** Jobs applied for, newest first. */
  applied: ApplicationJob[];
  /** Jobs not applied for yet: Interested ones and postings still being considered. */
  notApplied: BoardRow[];
}
