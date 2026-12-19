import type { Question, Ref, TopicPath } from '@/api/types';

/** A question's place in the syllabus, in the same shape as an exam's topic list. */
export const questionPath = (q: Question): TopicPath => ({
  topic: q.topic,
  group: q.chapter,
  category: q.category,
});

/** "Category › Chapter" for one topic. */
export const topicTrail = (p: TopicPath) => `${p.category.name} › ${p.group.name}`;

/**
 * The name to show for an exam: its topic, both topics, or the first topic and how many more.
 * `total` is the full topic count when only a preview of the paths is available.
 */
export function topicHeadline(paths: TopicPath[], total = paths.length): string | null {
  const [first, second] = paths;
  if (!first) return null;
  if (total === 1) return first.topic.name;
  if (total === 2 && second) return `${first.topic.name} & ${second.topic.name}`;
  return `${first.topic.name} + ${total - 1} more`;
}

/** One line under the headline: where a single topic sits, or what a multi-topic exam spans. */
export function topicSubline(paths: TopicPath[], total = paths.length): string | null {
  const [first] = paths;
  if (!first) return null;
  if (total === 1) return topicTrail(first);
  const categories = new Set(paths.map((p) => p.category.name));
  return categories.size === 1 && total === paths.length ? `${total} topics · ${first.category.name}` : `${total} topics`;
}

/** An exam or result row's name: its topics when known, otherwise its stored title. */
export const examHeadline = (e: { title: string; topic_count: number; topics_preview: TopicPath[] }) =>
  topicHeadline(e.topics_preview, e.topic_count) ?? e.title;

export type CategoryTopics = {
  category: Ref;
  chapters: { chapter: Ref; topics: Ref[] }[];
};

/** Groups topics by category, then chapter, keeping syllabus order. */
export function groupTopics(paths: TopicPath[]): CategoryTopics[] {
  const out: CategoryTopics[] = [];
  for (const p of paths) {
    let cat = out.find((c) => c.category.id === p.category.id);
    if (!cat) out.push((cat = { category: p.category, chapters: [] }));
    let ch = cat.chapters.find((c) => c.chapter.id === p.group.id);
    if (!ch) cat.chapters.push((ch = { chapter: p.group, topics: [] }));
    ch.topics.push(p.topic);
  }
  return out;
}
