import { request } from './client';
import { authed } from './session';
import type {
  AdminExam,
  AdminResult,
  AdminUser,
  AdminUserDetail,
  Analytics,
  Exam,
  ExamCreate,
  ExamStatus,
  ExamSummary,
  MarkAdjustmentInput,
  Mistake,
  Paged,
  QuestionType,
  Readiness,
  Result,
  ResultSummary,
  ResponseSave,
  Role,
  RunOut,
  SaveResult,
  Selection,
  SelectionSummary,
  Sitting,
  SystemStats,
  Template,
  TemplateInput,
  TopicTree,
  Difficulty,
} from './types';

const exam = (id: string) => `/exams/${encodeURIComponent(id)}`;

export const topicsApi = {
  tree: () => authed<TopicTree>('/topics'),
  selection: (body: Selection) => authed<SelectionSummary>('/topics/selection', { method: 'POST', body }),
};

export const examsApi = {
  templates: () => authed<Template[]>('/exams/templates'),
  list: (limit = 50, offset = 0) => authed<Paged<ExamSummary>>('/exams', { query: { limit, offset } }),
  get: (id: string) => authed<Exam>(exam(id)),
  create: (body: ExamCreate, idempotencyKey: string) =>
    authed<Exam>('/exams', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
  retry: (id: string) => authed<Exam>(`${exam(id)}/retry`, { method: 'POST' }),
  remove: (id: string) => authed<null>(exam(id), { method: 'DELETE' }),
};

export const sittingApi = {
  start: (id: string) => authed<Sitting>(`${exam(id)}/sitting`, { method: 'POST' }),
  get: (id: string) => authed<Sitting>(`${exam(id)}/sitting`),
  save: (id: string, responses: ResponseSave[]) =>
    authed<SaveResult>(`${exam(id)}/sitting/responses`, { method: 'PUT', body: { responses } }),
  submit: (id: string, responses: ResponseSave[]) =>
    authed<Sitting>(`${exam(id)}/sitting/submit`, { method: 'POST', body: { responses } }),
  run: (id: string, question_id: string, code: string, stdin = '') =>
    authed<RunOut>(`${exam(id)}/sitting/run`, { method: 'POST', body: { question_id, code, stdin } }),
};

export const resultsApi = {
  get: (id: string) => authed<Result>(`${exam(id)}/result`),
  retry: (id: string) => authed<Result>(`${exam(id)}/result/retry`, { method: 'POST' }),
};

export type MistakeFilters = {
  topic_id?: string;
  category_id?: string;
  question_type?: QuestionType;
  difficulty?: Difficulty;
};

export const meApi = {
  results: (limit = 50, offset = 0) => authed<Paged<ResultSummary>>('/me/results', { query: { limit, offset } }),
  mistakes: (filters: MistakeFilters, limit = 20, offset = 0) =>
    authed<Paged<Mistake>>('/me/mistakes', { query: { ...filters, limit, offset } }),
  analytics: () => authed<Analytics>('/me/analytics'),
};

export type UserFilters = { q?: string; role?: Role; is_active?: boolean };

export const adminApi = {
  stats: () => authed<SystemStats>('/admin/stats'),
  users: (filters: UserFilters, limit = 30, offset = 0) =>
    authed<Paged<AdminUser>>('/admin/users', { query: { ...filters, limit, offset } }),
  user: (id: string) => authed<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`),
  updateUser: (id: string, body: { role?: Role; is_active?: boolean }) =>
    authed<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  exams: (status: ExamStatus | undefined, limit = 30, offset = 0) =>
    authed<Paged<ExamSummary>>('/admin/exams', { query: { status, limit, offset } }),
  exam: (id: string) => authed<AdminExam>(`/admin/exams/${encodeURIComponent(id)}`),
  result: (id: string) => authed<AdminResult>(`/admin/exams/${encodeURIComponent(id)}/result`),
  adjustMark: (id: string, questionId: string, body: MarkAdjustmentInput) =>
    authed<AdminResult>(`/admin/exams/${encodeURIComponent(id)}/marks/${encodeURIComponent(questionId)}`, { method: 'PATCH', body }),
  templates: () => authed<Template[]>('/admin/exam-templates'),
  createTemplate: (body: TemplateInput) => authed<Template>('/admin/exam-templates', { method: 'POST', body }),
  updateTemplate: (id: string, body: Partial<TemplateInput>) =>
    authed<Template>(`/admin/exam-templates/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  topicTree: () => authed<TopicTree>('/admin/topics/tree'),
  updateNode: (kind: 'categories' | 'groups' | 'topics', id: string, body: { is_active?: boolean; name?: string }) =>
    authed<unknown>(kind === 'topics' ? `/admin/topics/${encodeURIComponent(id)}` : `/admin/topics/${kind}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    }),
  /** Public probes: `ready` answers 503 with the failing checks when the database or migrations are not ready. */
  health: () => request<{ status: string }>('/health'),
  ready: () => request<Readiness>('/ready'),
};
