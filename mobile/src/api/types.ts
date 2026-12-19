/** Response and request shapes of the OOP-AI backend (see backend/app/schemas). */

export type Ref = { id: string; slug: string; name: string };
export type TopicPath = { topic: Ref; group: Ref; category: Ref };

export type Topic = Ref & { description: string | null; sort_order: number; is_active: boolean; prerequisite_ids: string[] };
export type TopicGroup = Ref & {
  description: string | null;
  sort_order: number;
  is_active: boolean;
  topic_count: number;
  topics: Topic[];
};
export type Category = Ref & {
  description: string | null;
  sort_order: number;
  is_active: boolean;
  group_count: number;
  topic_count: number;
  groups: TopicGroup[];
};
export type TopicTree = { category_count: number; group_count: number; topic_count: number; categories: Category[] };
export type Selection = { category_ids?: string[]; group_ids?: string[]; topic_ids?: string[] };
export type SelectionSummary = {
  topic_count: number;
  topic_ids: string[];
  categories: { id: string; slug: string; name: string; selected_topic_count: number; total_topic_count: number }[];
  topics: TopicPath[];
};

export type QuestionType = 'mcq' | 'theory' | 'code_analysis' | 'code_writing';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type ExamDifficulty = Difficulty | 'mixed';
export type DifficultyMix = { easy: number; medium: number; hard: number };
export type Section = { question_type: QuestionType; count: number; marks_each: number };

export type Template = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  exam_type: string;
  difficulty: ExamDifficulty;
  difficulty_mix: DifficultyMix;
  duration_minutes: number;
  sections: Section[];
  question_count: number;
  total_marks: number;
  sort_order: number;
  is_active: boolean;
};
export type TemplateInput = {
  name: string;
  description?: string | null;
  difficulty: ExamDifficulty;
  difficulty_mix: DifficultyMix;
  duration_minutes: number;
  sections: Section[];
  sort_order?: number | null;
  is_active?: boolean;
};

export type ExamStatus = 'pending' | 'generating' | 'ready' | 'failed';
export type SittingStatus = 'in_progress' | 'submitted';
export type ExamSummary = {
  id: string;
  title: string;
  status: ExamStatus;
  failure_reason: string | null;
  exam_type: string;
  difficulty: ExamDifficulty;
  duration_minutes: number;
  total_marks: number;
  question_count: number;
  topic_count: number;
  /** The first few selected topics, in syllabus order. */
  topics_preview: TopicPath[];
  template_id: string | null;
  created_at: string;
  generated_at: string | null;
  sitting_status?: SittingStatus | null;
};
export type Paged<T> = { total: number; items: T[] };

export type McqContent = { options: string[] };
export type Question = {
  id: string;
  position: number;
  question_type: QuestionType;
  difficulty: Difficulty;
  marks: number;
  topic: Ref;
  chapter: Ref;
  category: Ref;
  stem: string;
  /** mcq: {options}; code_analysis: {code}; code_writing: {starter_code}; theory: {}. */
  content: { options?: string[]; code?: string; starter_code?: string };
};
export type Exam = ExamSummary & {
  instructions: string[];
  difficulty_mix: DifficultyMix;
  sections: Section[];
  topics: TopicPath[];
  questions: Question[];
};
export type ExamCreate = {
  topics: Selection;
  template_id?: string | null;
  title?: string | null;
  difficulty?: ExamDifficulty | null;
  difficulty_mix?: DifficultyMix | null;
  duration_minutes?: number | null;
  sections?: Section[] | null;
};

/** mcq: {choice}; theory and code_analysis: {text}; code_writing: {code}. */
export type Answer = { choice?: number; text?: string; code?: string };
export type ResponseOut = { question_id: string; answer: Answer | null; flagged: boolean; seq: number; saved_at: string };
export type ResponseSave = { question_id: string; answer?: Answer | null; flagged?: boolean; seq: number };
type Clock = { status: SittingStatus; server_time: string; deadline_at: string; remaining_seconds: number };
export type SaveResult = Clock & { responses: ResponseOut[] };
export type Sitting = Clock & {
  id: string;
  exam_id: string;
  started_at: string;
  submitted_at: string | null;
  submit_reason: 'student' | 'time_expired' | null;
  duration_minutes: number;
  total_marks: number;
  question_count: number;
  answered_count: number;
  flagged_count: number;
  topics: TopicPath[];
  questions: Question[];
  responses: ResponseOut[];
};
export type RunStatus = 'ok' | 'compile_error' | 'runtime_error' | 'timeout' | 'output_limit' | 'unavailable';
export type RunOut = {
  status: RunStatus;
  compile_output: string;
  stdout: string;
  stderr: string;
  exit_code: number | null;
  truncated: boolean;
  duration_ms: number;
  has_main: boolean;
};
export type Execution = Partial<Pick<RunOut, 'status' | 'compile_output' | 'stdout' | 'stderr' | 'exit_code' | 'has_main'>>;

export type Criterion = { criterion: string; marks: number; awarded: number; comment: string };
export type Breakdown = { key: string; label: string; questions: number; awarded: number; max_marks: number; percentage: number };
export type MarkingStatus = 'pending' | 'marking' | 'marked' | 'failed';
export type CorrectAnswer = {
  correct_option?: number;
  model_answer?: string;
  expected_answer?: string;
  reference_solution?: string;
};
export type QuestionResult = Question & {
  student_answer: Answer | null;
  flagged: boolean;
  awarded: number;
  max_marks: number;
  method: 'auto' | 'ai' | 'none';
  feedback: string | null;
  criteria: Criterion[] | null;
  correct_answer: CorrectAnswer;
  explanation: string | null;
  execution?: Execution | null;
  /** An administrator changed the marks after marking. */
  adjusted?: boolean;
};
export type Result = {
  exam_id: string;
  title: string;
  topics: TopicPath[];
  submitted_at: string;
  submit_reason: string | null;
  marking_status: MarkingStatus;
  marking_error?: string | null;
  marked_at?: string | null;
  score?: number | null;
  total_marks: number;
  percentage?: number | null;
  questions: QuestionResult[];
  by_topic: Breakdown[];
  by_question_type: Breakdown[];
  by_difficulty: Breakdown[];
};
export type ResultSummary = {
  exam_id: string;
  title: string;
  topic_count: number;
  topics_preview: TopicPath[];
  exam_type: string;
  difficulty: ExamDifficulty;
  submitted_at: string;
  submit_reason: string | null;
  marking_status: MarkingStatus;
  marked_at: string | null;
  score: number | null;
  total_marks: number;
  percentage: number | null;
};
export type Mistake = {
  exam_id: string;
  exam_title: string;
  submitted_at: string;
  question: Question;
  student_answer: Answer | null;
  awarded: number;
  max_marks: number;
  feedback: string | null;
  criteria: Criterion[] | null;
  correct_answer: CorrectAnswer;
  explanation: string | null;
  execution: Execution | null;
};
export type TrendPoint = { exam_id: string; title: string; marked_at: string; percentage: number };
export type Analytics = {
  exams_submitted: number;
  exams_marked: number;
  average_percentage: number | null;
  best_percentage: number | null;
  awarded: number;
  max_marks: number;
  trend: TrendPoint[];
  by_category: Breakdown[];
  by_chapter: Breakdown[];
  by_topic: Breakdown[];
  by_question_type: Breakdown[];
  by_difficulty: Breakdown[];
  weakest_topics: Breakdown[];
};

export type Role = 'student' | 'admin';
export type AdminUser = {
  id: string;
  email: string;
  student_id: string | null;
  full_name: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};
export type AdminUserDetail = AdminUser & {
  exams_created: number;
  exams_submitted: number;
  exams_marked: number;
  average_percentage: number | null;
};
export type Attempt = {
  question_type: string;
  attempt_number: number;
  outcome: string;
  error: string | null;
  latency_ms: number;
  input_tokens: number | null;
  output_tokens: number | null;
  created_at: string;
};
export type AdminQuestion = Question & {
  answer: CorrectAnswer;
  marking_guide: {
    rubric?: { criterion: string; marks: number }[];
    key_points?: string[];
    test_cases?: { name: string; description: string; expected: string }[];
    scheme?: string;
  };
  explanation: string | null;
};
export type AdminExam = Omit<Exam, 'questions'> & {
  questions: AdminQuestion[];
  user_id: string;
  provider: string | null;
  model: string | null;
  prompt_version: string | null;
  attempts: Attempt[];
};
export type MarkAdjustment = {
  question_id: string;
  admin_id: string | null;
  admin_name: string | null;
  previous_awarded: number;
  new_awarded: number;
  previous_criteria: number[] | null;
  new_criteria: number[] | null;
  reason: string;
  created_at: string;
};
export type AdminResult = Result & {
  user_id: string;
  student_name: string;
  student_email: string;
  student_id: string | null;
  adjustments: MarkAdjustment[];
};
export type MarkAdjustmentInput = {
  criteria?: number[];
  awarded?: number;
  reason: string;
  /** The marks shown when editing: the server refuses the change if someone else re-marked meanwhile. */
  expected_awarded?: number;
  expected_criteria?: number[];
};
export type SystemStats = {
  users: Record<string, number>;
  exams: Record<string, number>;
  sittings: Record<string, number>;
  marking: Record<string, number>;
  ai_calls_last_24h: Record<string, number>;
  sandbox_mode: string;
  generation_execution: string;
};
export type Readiness = { status: 'ok' | 'unavailable'; checks: Record<string, string> };
