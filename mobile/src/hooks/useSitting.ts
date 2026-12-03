import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ApiError } from '@/api/client';
import { sittingApi } from '@/api/oopai';
import type { Answer, ResponseSave, Sitting } from '@/api/types';

import { errorMessage } from './useApi';

export type SaveState = 'saved' | 'pending' | 'saving' | 'offline' | 'error';
export type Draft = { answer: Answer | null; flagged: boolean };
type Field = keyof Draft;

const SAVE_DELAY_MS = 1200;
const RETRY_MS = 5000;

const isOffline = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status >= 500;

/**
 * A running exam: server-timed countdown, debounced autosave with growing sequence numbers, review flags and submit.
 * Pending edits are kept on failure and retried, so a dropped connection loses nothing.
 */
export function useSitting(examId: string) {
  const [sitting, setSitting] = useState<Sitting>();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const draftsRef = useRef<Record<string, Draft>>({});
  const pending = useRef(new Map<string, Set<Field>>()); // question -> fields edited since the last save
  const seq = useRef(0);
  const offset = useRef(0); // server clock minus device clock, in ms
  const deadline = useRef(0);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const done = useRef(false);
  const alive = useRef(true); // false once the exam screen has closed
  const flushRef = useRef<() => Promise<void>>(async () => undefined);
  const submitInflight = useRef(false);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    router.replace(`/exam/${examId}/result`);
  }, [examId]);

  const secondsLeft = useCallback(
    () => Math.max(0, Math.round((deadline.current - (Date.now() + offset.current)) / 1000)),
    [],
  );
  const syncClock = useCallback((c: { server_time: string; deadline_at: string }) => {
    offset.current = Date.parse(c.server_time) - Date.now();
    deadline.current = Date.parse(c.deadline_at);
  }, []);

  const mark = useCallback((id: string, fields: Field[]) => {
    const set = pending.current.get(id) ?? new Set<Field>();
    fields.forEach((f) => set.add(f));
    pending.current.set(id, set);
  }, []);

  /**
   * Pending edits as saves, each with a sequence number above every earlier one (also across devices).
   * Only edited fields are sent, so flagging here never overwrites an answer saved from another device.
   */
  const takePending = useCallback((): ResponseSave[] => {
    const entries = [...pending.current];
    pending.current.clear();
    return entries.map(([id, fields]) => {
      seq.current = Math.max(seq.current + 1, Date.now());
      const d = draftsRef.current[id];
      return {
        question_id: id,
        ...(fields.has('answer') ? { answer: d?.answer ?? null } : {}),
        ...(fields.has('flagged') ? { flagged: d?.flagged ?? false } : {}),
        seq: seq.current,
      };
    });
  }, []);

  const requeue = useCallback(
    (batch: ResponseSave[]) =>
      batch.forEach((b) => mark(b.question_id, (['answer', 'flagged'] as const).filter((f) => f in b))),
    [mark],
  );

  const schedule = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    // A closed screen must not keep retrying: its later sequence numbers would beat a resumed screen's newer answers.
    if (alive.current) timer.current = setTimeout(() => void flushRef.current(), ms);
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (inflight.current || done.current || pending.current.size === 0) return;
    let release = () => undefined as void;
    inflight.current = new Promise<void>((r) => (release = r));
    const batch = takePending();
    setSaveState('saving');
    let retry = false;
    try {
      const res = await sittingApi.save(examId, batch);
      syncClock(res);
      setSaveError(null);
      if (res.status === 'submitted') finish();
      else setSaveState(pending.current.size ? 'pending' : 'saved');
    } catch (e) {
      // Re-queue the batch; a question edited again since keeps its newer draft, which is what gets sent.
      requeue(batch);
      if (e instanceof ApiError && e.status === 409) finish();
      else {
        setSaveState(isOffline(e) ? 'offline' : 'error');
        setSaveError(errorMessage(e));
        retry = true;
      }
    } finally {
      inflight.current = null;
      release();
    }
    if (!done.current && pending.current.size) schedule(retry ? RETRY_MS : SAVE_DELAY_MS);
  }, [examId, finish, syncClock, takePending, requeue, schedule]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const edit = useCallback(
    (questionId: string, change: Partial<Draft>) => {
      const next = {
        ...draftsRef.current,
        [questionId]: { ...(draftsRef.current[questionId] ?? { answer: null, flagged: false }), ...change },
      };
      draftsRef.current = next;
      setDrafts(next);
      mark(questionId, Object.keys(change) as Field[]);
      setSaveState('pending');
      schedule(SAVE_DELAY_MS);
    },
    [mark, schedule],
  );

  const setAnswer = useCallback((questionId: string, answer: Answer | null) => edit(questionId, { answer }), [edit]);
  const toggleFlag = useCallback(
    (questionId: string) => edit(questionId, { flagged: !draftsRef.current[questionId]?.flagged }),
    [edit],
  );

  const submit = useCallback(async () => {
    // The countdown keeps firing at zero; a second, empty submit must not overtake the one carrying the final edits.
    if (done.current || submitInflight.current) return;
    submitInflight.current = true;
    if (timer.current) clearTimeout(timer.current);
    setSubmitting(true);
    setSubmitError(null);
    let batch: ResponseSave[] = [];
    try {
      // An autosave still on its way must land first, or its edits would arrive after the submission.
      await inflight.current;
      batch = takePending();
      await sittingApi.submit(examId, batch);
      finish();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) finish();
      else {
        setSubmitError(errorMessage(e));
        requeue(batch); // a second attempt still sends these edits
      }
    } finally {
      submitInflight.current = false;
      setSubmitting(false);
    }
  }, [examId, finish, takePending, requeue]);

  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);

  const load = useCallback(async () => {
    try {
      // Starting again resumes the same sitting, so this also covers reconnects and other devices.
      const s = await sittingApi.start(examId);
      if (s.status === 'submitted') return finish();
      syncClock(s);
      seq.current = Math.max(0, ...s.responses.map((r) => r.seq));
      const initial: Record<string, Draft> = {};
      s.responses.forEach((r) => (initial[r.question_id] = { answer: r.answer, flagged: r.flagged }));
      draftsRef.current = initial;
      setDrafts(initial);
      setRemaining(secondsLeft());
      setSitting(s);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [examId, finish, syncClock, secondsLeft]);

  useEffect(() => {
    // load only sets state after its request settles, so this does not render synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const reload = useCallback(() => {
    setLoadError(null);
    void load();
  }, [load]);

  // Countdown from the server's deadline, corrected for this device's clock; at zero the saved answers are submitted.
  const started = !!sitting;
  useEffect(() => {
    if (!started) return;
    const id = setInterval(() => {
      const left = secondsLeft();
      setRemaining(left);
      if (left === 0 && !done.current) void submitRef.current();
    }, 1000);
    return () => clearInterval(id);
  }, [started, secondsLeft]);

  useEffect(() => {
    const queue = pending.current; // the same Map for the hook's lifetime
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flushRef.current();
    });
    return () => {
      sub.remove();
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      // A submission in progress sends the remaining edits itself.
      if (done.current || submitInflight.current || queue.size === 0) return;
      // One last save, never retried from a closed screen. Its sequence numbers are taken now, so a resumed
      // screen's later answers still win even if this has to wait for an autosave already on its way.
      const batch = takePending();
      void Promise.resolve(inflight.current)
        .then(() => sittingApi.save(examId, batch))
        .catch(() => undefined);
    };
  }, [examId, takePending]);

  return { sitting, loadError, reload, drafts, setAnswer, toggleFlag, flush, saveState, saveError, remaining, submit, submitting, submitError };
}
