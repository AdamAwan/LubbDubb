// → docs/spec/roadmap.md

export type RoadmapStatus = 'done' | 'started' | 'proposed' | 'later';

export interface RoadmapFeature {
  name: string;
  status: RoadmapStatus;
  what: string;
  why: string;
  spec: string | null;
}

export interface RoadmapStage {
  n: number;
  title: string;
  status: RoadmapStatus;
  line: string;
  why: string;
  features: RoadmapFeature[];
}

export const STATUS_LABEL: Record<RoadmapStatus, string> = {
  done: 'Done',
  started: 'Started',
  proposed: 'Proposed',
  later: 'Not started',
};

export const ROADMAP: RoadmapStage[] = [
  {
    n: 1,
    title: 'Work through the list',
    status: 'done',
    line: 'delivers agreed work, gated by a person at each step',
    why: 'Before the harness could decide anything, it had to deliver reliably: take a ticket to a merged, checked change without a person doing the steps in between.',
    features: [
      {
        name: 'The pulse',
        status: 'done',
        what: 'A heartbeat that reads the tracker, pull requests and CI, decides what to do, dispatches it and records why.',
        why: 'An always-running loop is what turns agents from a tool you drive into a fleet that keeps going without you.',
        spec: 'dispatch',
      },
      {
        name: 'Two trackers',
        status: 'done',
        what: 'GitHub and Azure DevOps, with one watch label deciding what is acted on.',
        why: 'The work lives where the team already tracks it; nothing outside the watch label is touched.',
        spec: 'integrations',
      },
      {
        name: 'The funnel',
        status: 'done',
        what: 'Goal appraisal, a plan with risks and scope-outs, plan approval, parts as stacked pull requests, assessment and a retrospective.',
        why: 'Each gate is a point where a person validates the direction before effort is spent on it.',
        spec: 'planning',
      },
      {
        name: 'Pull requests',
        status: 'done',
        what: 'Failing checks handled one by one, conflicts resolved, review threads answered, and the fleet’s own review before a person reads.',
        why: 'Chasing CI and review is the overhead that eats a day; review is triaged so a person reads what matters.',
        spec: 'pull-requests',
      },
      {
        name: 'Agents',
        status: 'done',
        what: 'Pooled worktrees, a typed tool channel, a permission backstop, crash recovery and models per kind of work.',
        why: 'Many agents at once need isolation, a safe way to report back, and a bounded set of things they may do.',
        spec: 'execution',
      },
      {
        name: 'After the merge',
        status: 'done',
        what: 'Environments, arrivals, validation and a post-deploy watch.',
        why: 'Work is not done because it merged; it is done when there is evidence it works.',
        spec: 'environments',
      },
      {
        name: 'Knowledge',
        status: 'done',
        what: 'One store for what agents learn, lessons the repository keeps, and a pool shared across fleets.',
        why: 'An agent that forgets what the last one learned repeats the same mistakes.',
        spec: 'repo-lessons',
      },
    ],
  },
  {
    n: 2,
    title: 'Decide how',
    status: 'started',
    line: 'decides how each goal is delivered and proven',
    why: 'Rules only handle the case they were written for. A supervisor per goal can handle the rest, so fewer things become questions for a person.',
    features: [
      {
        name: 'A supervisor per goal',
        status: 'done',
        what: 'One saved conversation per goal that wakes on news and picks each move from what the rules offer.',
        why: 'Gives each piece of work an owner with judgement, inside the same guard rails.',
        spec: 'supervisor',
      },
      {
        name: 'Proof, not completion',
        status: 'done',
        what: 'A proof plan per goal, run on the branch before merge (with video) and after release, looking for good and usage as well as harm.',
        why: 'The harness’s obligation is to show the work did what it should, not just that nothing broke.',
        spec: 'post-merge',
      },
      {
        name: 'Project knowledge',
        status: 'started',
        what: 'How to test, watch and prioritise a product lives in the product’s own skills, usable without LubbDubb. LubbDubb runs the starting set on itself.',
        why: 'LubbDubb holds no product knowledge, so it works for any product and for teammates who do not run it.',
        spec: 'project-knowledge',
      },
      {
        name: 'Priorities',
        status: 'done',
        what: 'One fleet-wide turn that orders the waiting work from each feature’s and module’s case for it, checked against the signals the project’s skill names: customers, logs, objectives.',
        why: 'The order work is done in should follow what matters to the business, not fixed tiers.',
        spec: 'priorities',
      },
      {
        name: 'The inbox',
        status: 'done',
        what: 'Calls, chats, Teams and screenshots captured, split into items, and placed on the story they belong to.',
        why: 'Most new information arrives in conversations, long before it is a ticket.',
        spec: 'inbox',
      },
      {
        name: 'Reaching you',
        status: 'done',
        what: 'Needs you as the home page, the feed of every decision, shelving, a daily standup, releases and a fleet supervisor.',
        why: 'The overseer’s time is the constraint, so every ask has to be worth it and every decision explainable.',
        spec: 'needs-you',
      },
    ],
  },
  {
    n: 3,
    title: 'Suggest what',
    status: 'started',
    line: 'reads the company and suggests what should change',
    why: 'Agreed work is only as good as the information it was agreed on. Reading the company’s sources lets the harness spot what the tickets missed.',
    features: [
      {
        name: 'Priorities from sources',
        status: 'done',
        what: 'The priorities turn already reads whatever the project’s skill can reach.',
        why: 'The first step of letting company sources shape the work.',
        spec: 'priorities',
      },
      {
        name: 'More sources',
        status: 'started',
        what: 'Company goals and usage logs are standing sources already, through signals, whose entries wake the feature or module they concern when they change. Meeting transcripts come in by pasting them into the inbox. Email into the inbox is still to build.',
        why: 'Every source connected is information the overseer no longer has to carry in their head.',
        spec: 'inbox',
      },
      {
        name: 'Suggested story changes',
        status: 'started',
        what: 'A feature’s supervisor suggests a story’s new description with its source; accepted, the tracker is updated and a comment says why.',
        why: 'Tickets go stale as things change; nobody keeps them up to date by hand.',
        spec: 'feature-supervisor',
      },
      {
        name: 'Concerns and conflicts',
        status: 'later',
        what: 'Stories that pull against each other, a company goal, or what a customer asked for, raised before work starts.',
        why: 'A conflict found before the work is cheap; one found after it ships is not.',
        spec: null,
      },
      {
        name: 'Ideas',
        status: 'later',
        what: 'Work the sources point to that is not on the tracker yet, proposed with its reason.',
        why: 'The harness sees patterns across calls and logs that no one person reads all of.',
        spec: null,
      },
    ],
  },
  {
    n: 4,
    title: 'Owners at every level',
    status: 'started',
    line: 'owns features and modules, not only goals',
    why: 'No ticket holds everything. On a team, people own their part and keep up with it; the harness should too.',
    features: [
      {
        name: 'FeatureBoss',
        status: 'done',
        what: 'The feature supervisor: owns a feature’s requirements and the reasoning for them, hands them to its goals, answers their questions first, and suggests story changes.',
        why: 'Goals in one feature stay consistent, and new information about the feature has somewhere to go.',
        spec: 'feature-supervisor',
      },
      {
        name: 'ModuleBoss',
        status: 'done',
        what: 'The module supervisor: owns a module’s architecture and conventions, read fresh from the module’s document in the repository, hands its notes to its features, answers their questions first, and suggests changes to the document.',
        why: 'Architecture decided once per module keeps every feature in it consistent.',
        spec: 'module-supervisor',
      },
      {
        name: 'Context down, questions up',
        status: 'started',
        what: 'Each boss hands its notes to the ones below; a question goes up before it reaches a person. Built from module to feature to goal.',
        why: 'Only what nobody in the chain knows reaches the overseer.',
        spec: 'module-supervisor',
      },
      {
        name: 'Who owns what',
        status: 'started',
        what: 'Extension slots mapping work to its feature — the parent Feature by default — and a feature to its module, which only a project’s extension answers.',
        why: 'Every company splits its product differently.',
        spec: 'feature-supervisor',
      },
    ],
  },
  {
    n: 5,
    title: 'Close the gaps',
    status: 'started',
    line: 'learns from every correction what it was missing',
    why: 'Agents are capable. When one gets it wrong, it is missing information; fixing that once beats correcting it every time.',
    features: [
      {
        name: 'A correction is a gap',
        status: 'started',
        what: 'A question a boss passes on, a correction in a conversation and a declined plan are recorded with what was missing and where it should have come from; a send-back with why it came back.',
        why: 'Turns a one-off fix into a lasting one.',
        spec: 'insights',
      },
      {
        name: 'Show the gaps',
        status: 'started',
        what: 'Insights finds the same thing missing three times in a week, and where it should have come from a source the fleet cannot read, offers a goal to connect it.',
        why: 'Tells the overseer what to connect next.',
        spec: 'insights',
      },
      {
        name: 'Check a gap is closed',
        status: 'started',
        what: 'Acting on a finding is checked for a fortnight after; if the count did not move, the finding comes back saying what was tried.',
        why: 'A gap that keeps reopening was never closed.',
        spec: 'insights',
      },
    ],
  },
  {
    n: 6,
    title: 'Earn autonomy',
    status: 'started',
    line: 'acts without sign-off where it has proven it can',
    why: 'Full autonomy is the direction, earned on evidence one kind of decision at a time, and always within company policy.',
    features: [
      {
        name: 'Approval by class',
        status: 'started',
        what: 'The overseer lets a sign-off go per kind of work: proof plans, verdicts, and merges a release gate holds from customers, with what went through spot-checked daily.',
        why: 'Sign-off moves to the decisions that matter.',
        spec: 'autonomy',
      },
      {
        name: 'A track record',
        status: 'started',
        what: 'How often each kind of work’s proof plans, merges and verdicts were taken as suggested over six weeks, shown as earned beside its switch.',
        why: 'Widening autonomy is a decision made on evidence, not hope.',
        spec: 'autonomy',
      },
      {
        name: 'Within policy',
        status: 'later',
        what: 'What company policy needs a person to sign off stays signed off.',
        why: 'Autonomy never outruns what the company allows.',
        spec: null,
      },
    ],
  },
];

export function currentStage(stages: RoadmapStage[]): number {
  return stages.find((stage) => stage.status !== 'done')?.n ?? stages.length;
}
