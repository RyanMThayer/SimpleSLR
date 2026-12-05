export type SearchFields = {
  title: boolean;
  abstract: boolean;
  keywords: boolean;
  /** Search the entire record (all fields); overrides the three above. */
  fullRecord: boolean;
};

export type SearchGroup = {
  /** Terms OR'd together inside this concept group. */
  terms: string[];
  /** When true, this group is excluded (NOT) instead of required. */
  not?: boolean;
};

export type SearchLimits = {
  languages: string;
  yearFrom: number | null;
  yearTo: number | null;
  pubTypes: string;
  notes: string;
};

export type SearchConfig = {
  groups: SearchGroup[];
  fields: SearchFields;
  limits: SearchLimits;
};

export const EMPTY_SEARCH_CONFIG: SearchConfig = {
  groups: [{ terms: [], not: false }],
  fields: { title: true, abstract: true, keywords: true, fullRecord: false },
  limits: { languages: "", yearFrom: null, yearTo: null, pubTypes: "", notes: "" },
};

export type SourceType = "database" | "register" | "website" | "organization";

export type DatabaseKind = "scopus" | "wos" | "ieee" | "pubmed" | "custom";

export type ProjectDatabase = {
  id: string;
  project_id: string;
  name: string;
  kind: DatabaseKind;
  enabled: boolean;
  raw_hit_count: number | null;
  searched_on: string | null;
  notes: string | null;
  /** PRISMA-S item 1: platform or interface, e.g. "Elsevier Scopus" or
   * "EBSCOhost". Absent before migration 0029. */
  platform?: string | null;
  /** PRISMA-S item 8: the exact search string as run in this database,
   * pasted after the search. Absent before migration 0029. */
  search_string?: string | null;
  /** PRISMA 2020 source type: registers sit beside databases; websites
   * and organizations count under "other methods". Absent before
   * migration 0041 (reads as database). */
  source_type?: SourceType;
  position: number;
  created_at: string;
};

export type BatchOrigin = "database" | "snowball_backward" | "snowball_forward";

export type ImportBatch = {
  id: string;
  project_id: string;
  filename: string | null;
  source_label: string | null;
  record_count: number;
  imported_by: string | null;
  database_id: string | null;
  origin: BatchOrigin;
  seed_record_id: string | null;
  /** New candidates surfaced by the snowball round (before selection). */
  raw_hit_count: number | null;
  created_at: string;
};

export type Project = {
  id: string;
  name: string;
  /** Short summary of the review. Absent before migration 0027. */
  description?: string | null;
  /**
   * Per-project switch for the AI prescreen and AI pass. Absent before
   * migration 0027, which reads as on.
   */
  ai_enabled?: boolean | null;
  /** Who confirmed the AI terms notice, and when; absent before 0028. */
  ai_terms_acked_by?: string | null;
  ai_terms_acked_at?: string | null;
  research_objective: string | null;
  research_question: string | null;
  /** Appraisal instrument name and mode; absent before migration 0025. */
  appraisal_instrument?: string | null;
  appraisal_independent?: boolean | null;
  /** Quality appraisal on/off; absent before migration 0026 (treated as off). */
  appraisal_enabled?: boolean | null;
  /** Data extraction on/off, mode and pilot; absent before migration 0044. */
  extraction_enabled?: boolean | null;
  extraction_mode?: ExtractionMode | null;
  extraction_pilot_closed_at?: string | null;
  extraction_pilot_studies?: number | null;
  inclusion_criteria: string | null;
  exclusion_criteria: string | null;
  include_keywords: string[];
  exclude_keywords: string[];
  // Independent screening: opinions required per record and stage
  // (1 = single screening; absent before migration 0017).
  required_opinions_ta?: number | null;
  required_opinions_ft?: number | null;
  /** Pilot screening round on/off and sample size; absent before
   * migration 0038 (reads as off, 30 records). */
  pilot_enabled?: boolean | null;
  pilot_size?: number | null;
  /** Send every screened record to Zotero or Mendeley, not only those
   * past title and abstract; absent before migration 0043 (on). */
  refs_send_all?: boolean | null;
  /** PRISMA 2020 item 24: registration (registry and number, or a
   * statement that the review was not registered) and protocol link.
   * Absent before migration 0029. */
  registration?: string | null;
  protocol_url?: string | null;
  /** Snowballing stopping rule; absent before migration 0035 (reads as saturation). */
  /** Review updates: studies and reports included in the previous
   * version (PRISMA 2020 "previous studies"); absent before 0041. */
  previous_studies?: number | null;
  previous_reports?: number | null;
  /** Per-box links and hover text for the interactive diagram, keyed by
   * PRISMA2020 CSV data name; absent before 0041. */
  prisma_links?: Record<string, { url?: string; tooltip?: string }> | null;
  snowball_rule?: "fixed" | "saturation" | "manual" | null;
  snowball_rounds?: number | null;
  snowball_done_at?: string | null;
  invite_code: string;
  search_config: Partial<SearchConfig> | null;
  created_by: string;
  created_at: string;
};

/** "partly" arrives with migration 0026 (Kitchenham and Charters scale). */
export type AppraisalVerdict = "yes" | "partly" | "no" | "unclear" | "na";

export type AppraisalQuestion = {
  id: string;
  project_id: string;
  label: string;
  guidance: string | null;
  position: number;
  created_at: string;
};

export type AppraisalJudgment = {
  id: string;
  project_id: string;
  record_id: string;
  question_id: string;
  /** Null = the shared team appraisal; a uuid = that reviewer's own. */
  appraiser_id: string | null;
  verdict: AppraisalVerdict;
  updated_at: string;
};

export type AppraisalNote = {
  id: string;
  project_id: string;
  record_id: string;
  appraiser_id: string | null;
  note: string;
  updated_at: string;
};

/** How a team extracts data (Kitchenham and Charters 2007, 6.4.3). */
export type ExtractionMode = "single" | "checker" | "independent";

export type ExtractionFieldKind =
  | "text"
  | "long_text"
  | "single"
  | "multi"
  | "number"
  | "yes_no";

export type ExtractionField = {
  id: string;
  project_id: string;
  label: string;
  definition: string | null;
  kind: ExtractionFieldKind;
  options: string[];
  position: number;
  created_at: string;
};

/** A string, a list of strings, a number or a boolean, by field kind. */
export type ExtractionValueData = string | string[] | number | boolean | null;

export type ExtractionValue = {
  id: string;
  project_id: string;
  record_id: string;
  field_id: string;
  /** Null = the team's final value; a uuid = that reviewer's own. */
  extractor_id: string | null;
  value: ExtractionValueData;
  not_reported: boolean;
  updated_by: string | null;
  updated_at: string;
};

export type ExtractionStep = "extracted" | "checked" | "resolved";

export type ExtractionStatus = {
  id: string;
  project_id: string;
  record_id: string;
  user_id: string;
  step: ExtractionStep;
  created_at: string;
};

export type ExtractionLogEntry = {
  id: string;
  project_id: string;
  record_id: string;
  field_id: string | null;
  kind: "correction" | "resolution";
  before: unknown;
  after: unknown;
  changed_by: string | null;
  changed_at: string;
};

export type Profile = {
  id: string;
  email: string | null;
  display_name: string | null;
};

export type ProjectMember = {
  project_id: string;
  user_id: string;
  role: "owner" | "member";
  joined_at: string;
  profiles?: Profile;
};

export type RecordRow = {
  id: string;
  project_id: string;
  batch_id: string | null;
  title: string;
  authors: string | null;
  year: number | null;
  venue: string | null;
  abstract: string | null;
  doi: string | null;
  url: string | null;
  source_label: string | null;
  status: "active" | "duplicate" | "prescreen_excluded";
  duplicate_of: string | null;
  assigned_to: string | null;
  ft_assigned_to: string | null;
  retrieval_status: "not_retrieved" | null;
  fulltext_path: string | null;
  norm_title: string | null;
  norm_doi: string | null;
  created_at: string;
  /** Open access status from OpenAlex by DOI; absent before migration 0028. */
  oa_is_oa?: boolean | null;
  oa_status?: string | null;
  oa_license?: string | null;
  oa_url?: string | null;
  oa_checked_at?: string | null;
};

export type ExclusionReason = {
  id: string;
  project_id: string;
  label: string;
  /** Custom hotkey; empty means a free digit 1-9 is assigned by order. */
  hotkey: string;
  position: number;
};

/** Optional code attached to include decisions, with a custom hotkey. */
export type InclusionCode = {
  id: string;
  project_id: string;
  label: string;
  hotkey: string;
  position: number;
};

export type Stage = "title_abstract" | "full_text";
export type Decision = "include" | "exclude";

export type ScreeningDecision = {
  id: string;
  project_id: string;
  record_id: string;
  stage: Stage;
  decision: Decision;
  reason_id: string | null;
  inclusion_code_id: string | null;
  note: string | null;
  decided_by: string;
  decided_at: string;
};

/** The team's final verdict on a record whose opinions conflicted. */
export type ScreeningResolution = {
  id: string;
  project_id: string;
  record_id: string;
  stage: Stage;
  decision: Decision;
  reason_id: string | null;
  inclusion_code_id: string | null;
  resolved_by: string;
  resolved_at: string;
};

/** Which seed produced which snowball candidate, per direction. */
export type SnowballLink = {
  id: string;
  project_id: string;
  record_id: string;
  seed_record_id: string;
  direction: "backward" | "forward";
  created_at: string;
};

export type Concept = {
  id: string;
  project_id: string;
  label: string;
  description: string | null;
  /** Rules for assigning the concept (0045), the codebook's "rules
   * for assigning codes". */
  coding_rules?: string | null;
  /** Superordinate concept (0045); null for a top-level concept. */
  parent_id?: string | null;
  position: number;
  created_by: string | null;
  created_at: string;
};

/** The memo uses Bandara et al. (2015, p. 201) list. */
export type MemoKind = "diary" | "definition" | "concept" | "theory";

/** A dated memo (0045): standalone (project diary) or linked to a
 * concept and/or a paper. */
export type ConceptMemo = {
  id: string;
  project_id: string;
  concept_id: string | null;
  record_id: string | null;
  kind: MemoKind;
  body: string;
  author_id: string | null;
  created_at: string;
  updated_at: string;
};

/** Paper-by-concept membership; the cells of the concept matrix. */
export type ConceptTag = {
  id: string;
  project_id: string;
  concept_id: string;
  record_id: string;
  unit: string | null;
  note: string | null;
  tagged_by: string | null;
  created_at: string;
};

/** A pasted evidence passage backing one tag. */
export type ConceptExcerpt = {
  id: string;
  project_id: string;
  concept_id: string;
  record_id: string;
  quote: string;
  page: number | null;
  /** Anchor (0015): offsets into the page's extracted text, plus up to
   * 32 chars of context. All null for pasted (non highlighted) quotes. */
  pos_start: number | null;
  pos_end: number | null;
  prefix: string | null;
  suffix: string | null;
  added_by: string | null;
  created_at: string;
  /** Marked as an example of the concept for the codebook (0045). */
  is_example?: boolean;
};

/** AI concept pass output, quarantined until a member accepts it. */
export type ConceptSuggestion = {
  id: string;
  project_id: string;
  record_id: string;
  run_id: string;
  concept_id: string | null;
  concept_label: string;
  definition: string | null;
  quote: string;
  page: number | null;
  pos_start: number | null;
  pos_end: number | null;
  prefix: string | null;
  suffix: string | null;
  note: string | null;
  status: "pending" | "accepted" | "rejected";
  model: string | null;
  created_by: string | null;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  accepted_excerpt_id: string | null;
};

/** A reference parsed from an uploaded file, before insertion. */
export type ParsedRef = {
  title: string;
  authors: string | null;
  year: number | null;
  venue: string | null;
  abstract: string | null;
  doi: string | null;
  url: string | null;
};

/** One row of the trigger-written history (migration 0029). */
export type AuditEvent = {
  id: number;
  project_id: string;
  record_id: string | null;
  entity:
    | "screening_decision"
    | "screening_resolution"
    | "record_status"
    | "record"
    | "concept";
  action: "insert" | "update" | "delete";
  stage: string | null;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  actor: string | null;
  created_at: string;
};

/** One AI prescreen run, live or validation (migration 0029). */
export type PrescreenRun = {
  id: string;
  project_id: string;
  mode: "live" | "validate";
  models: string[];
  prompt_version: string;
  evaluated: number;
  removed: number;
  failed: number;
  human_included: number | null;
  human_included_removed: number | null;
  stopped_early: boolean;
  started_by: string;
  started_at: string;
  finished_at: string | null;
};
