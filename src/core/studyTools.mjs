const MAX_PASSAGE_VERSES = 100;
const MAX_CONTEXT_VERSES = 10;

export function resolveAvailableTranslation(requested, defaultTranslation, availableTranslations) {
  const target = (requested?.trim() || defaultTranslation).toUpperCase();
  const match = availableTranslations.find(code => code.trim().toUpperCase() === target);
  if (!match) throw new Error(`Translation is not available: ${requested ?? target}`);
  return match;
}

export function getPassageFromBible(bible, input, translation) {
  const book = Object.keys(bible).find(
    candidate => candidate.toLowerCase() === input.book.trim().toLowerCase(),
  );
  if (!book) throw new Error(`Book not found: ${input.book}`);
  if (!Number.isInteger(input.chapter) || input.chapter < 1) {
    throw new Error("Chapter must be a positive integer.");
  }
  if (!Number.isInteger(input.startVerse) || input.startVerse < 1) {
    throw new Error("Start verse must be a positive integer.");
  }

  const endVerse = input.endVerse ?? input.startVerse;
  if (!Number.isInteger(endVerse) || endVerse < 1) {
    throw new Error("End verse must be a positive integer.");
  }
  if (endVerse < input.startVerse) {
    throw new Error("End verse must be greater than or equal to start verse.");
  }
  if (endVerse - input.startVerse + 1 > MAX_PASSAGE_VERSES) {
    throw new Error(`Passage range cannot exceed ${MAX_PASSAGE_VERSES} verses.`);
  }

  const contextVerses = input.contextVerses ?? 0;
  if (!Number.isInteger(contextVerses) || contextVerses < 0 || contextVerses > MAX_CONTEXT_VERSES) {
    throw new Error(`Context verses must be an integer between 0 and ${MAX_CONTEXT_VERSES}.`);
  }

  const chapterData = bible[book]?.[input.chapter];
  if (!Array.isArray(chapterData)) throw new Error(`Chapter not found: ${book} ${input.chapter}.`);
  const lastVerse = chapterData.length - 1;
  if (endVerse > lastVerse) {
    throw new Error(`Verse not found: ${book} ${input.chapter}:${endVerse}.`);
  }

  const toItem = verse => ({
    reference: `${book} ${input.chapter}:${verse}`,
    text: chapterData[verse],
  });
  const collect = (start, end) =>
    Array.from({ length: Math.max(end - start + 1, 0) }, (_, index) => toItem(start + index));
  const endLabel = endVerse === input.startVerse ? "" : `-${endVerse}`;

  return {
    reference: `${book} ${input.chapter}:${input.startVerse}${endLabel}`,
    translation,
    contextBefore: collect(Math.max(1, input.startVerse - contextVerses), input.startVerse - 1),
    passage: collect(input.startVerse, endVerse),
    contextAfter: collect(endVerse + 1, Math.min(lastVerse, endVerse + contextVerses)),
  };
}

export function rankCrossReferences(crossReferences, osis, limit = 20) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("Cross-reference limit must be an integer between 1 and 50.");
  }
  return (crossReferences[osis] ?? [])
    .filter(([reference, score]) => typeof reference === "string" && Number.isFinite(score))
    .slice()
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([reference, votes]) => ({ reference, votes }));
}

export function searchNaveTopics(nodes, query, limit = 10) {
  const normalized = String(query).trim().toLowerCase();
  if (!normalized) throw new Error("Topic query cannot be empty.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("Topic search limit must be an integer between 1 and 50.");
  }
  return nodes
    .filter(topic =>
      [topic.title, topic.fullTitle, ...(topic.relatedTopics ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
    )
    .slice(0, limit);
}

export function getNaveTopic(nodes, topicId) {
  return nodes.find(topic => topic.id === topicId);
}
