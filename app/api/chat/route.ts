import { DataAPIClient } from '@datastax/astra-db-ts';
import { streamText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { GoogleGenAI } from '@google/genai';

const {
  ASTRA_DB_NAMESPACE,
  ASTRA_DB_COLLECTION,
  ASTRA_DB_API_ENDPOINT,
  ASTRA_DB_APPLICATION_TOKEN,
  GROQ_API_KEY,
  GEMINI_API_KEY,
} = process.env;

const normalizeEnvValue = (value: string | undefined) =>
  value?.trim().replace(/^['"]|['"]$/g, '').replace(/,+$/, '');

const astraEndpoint = normalizeEnvValue(ASTRA_DB_API_ENDPOINT);
const shouldLogAstraDebug = process.env.ASTRA_DEBUG === 'true';
const groq = createOpenAI({
  apiKey: GROQ_API_KEY,
  baseURL: 'https://api.groq.com/openai/v1',
});
const genAI = GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: GEMINI_API_KEY })
  : null;

if (!GEMINI_API_KEY) {
  console.warn(
    '[BTMS] GEMINI_API_KEY is missing. Vector RAG was seeded with Gemini (see scripts/loadDb.ts); without this key the API falls back to $vectorize, which uses a different embedding space and returns poor matches.',
  );
}

if (
  !astraEndpoint ||
  !ASTRA_DB_NAMESPACE ||
  !ASTRA_DB_COLLECTION ||
  !ASTRA_DB_APPLICATION_TOKEN ||
  !GROQ_API_KEY
) {
  throw new Error('Missing required environment variables for chat route.');
}

const astraClient = new DataAPIClient(ASTRA_DB_APPLICATION_TOKEN);
const db = astraClient.db(astraEndpoint, { keyspace: ASTRA_DB_NAMESPACE });

/** Must match `scripts/loadDb.ts` — DB rows store these vectors under `$vector`. */
const RAG_EMBEDDING_MODEL = 'gemini-embedding-2-preview';
const RAG_EMBEDDING_DIMENSIONS = 1536;

const getDocText = (doc: Record<string, unknown>): string => {
  if (typeof doc.content === 'string' && doc.content.trim()) {
    return doc.content.trim();
  }
  if (typeof doc.text === 'string' && doc.text.trim()) {
    return doc.text.trim();
  }
  return '';
};

const getDocTitle = (doc: Record<string, unknown>): string => {
  if (typeof doc.title === 'string' && doc.title.trim()) {
    return doc.title.trim();
  }
  return '';
};

const getDocSourceUrl = (doc: Record<string, unknown>): string => {
  if (typeof doc.source_url === 'string' && doc.source_url.trim()) {
    return doc.source_url.trim();
  }
  return '';
};

const buildContextFromDocs = (docs: Array<Record<string, unknown>>) =>
  docs
    .map((doc) => {
      const title = getDocTitle(doc);
      const text = getDocText(doc);
      const sourceUrl = getDocSourceUrl(doc);
      if (!text) {
        return '';
      }
      const lines = [title ? `${title}\n${text}` : text];
      if (sourceUrl) {
        lines.push(`Source: ${sourceUrl}`);
      }
      return lines.join('\n');
    })
    .filter(Boolean)
    .join('\n\n---\n\n');

type AstraLogStrategy = '$vectorize' | '$vector' | 'vector+pin';

const logAstraDocs = (
  strategy: AstraLogStrategy,
  docs: Array<Record<string, unknown>>,
  question?: string,
) => {
  if (!shouldLogAstraDebug) {
    return;
  }

  console.log(`[Astra] strategy=${strategy}, docs_found=${docs.length}`);
  if (question) {
    console.log('[Astra] question=', question.slice(0, 160));
  }
  if (docs.length > 0) {
    console.log(
      '[Astra] titles_ranked=',
      docs.map((d) => getDocTitle(d) || '(no title)'),
    );
    console.log('[Astra] sample_doc_keys=', Object.keys(docs[0]));
    console.log('[Astra] sample_text=', getDocText(docs[0]).slice(0, 180));
  }
};

const docIdentity = (doc: Record<string, unknown>): string => {
  if (doc._id !== undefined && doc._id !== null) {
    return String(doc._id);
  }
  return `${getDocTitle(doc)}|${getDocText(doc).slice(0, 48)}`;
};

const dedupeDocs = (
  ...lists: Array<Array<Record<string, unknown>>>
): Array<Record<string, unknown>> => {
  const seen = new Set<string>();
  const out: Array<Record<string, unknown>> = [];
  for (const list of lists) {
    for (const doc of list) {
      const id = docIdentity(doc);
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      out.push(doc);
    }
  }
  return out;
};

/** Vector similarity often ranks generic FAQ chunks above the definition row. */
const wantsBtmsDefinitionIntent = (question: string): boolean => {
  const q = question.trim().toLowerCase();
  return (
    /\bwhat\s+is\s+btms\b/i.test(question) ||
    /\bwhat\s+does\s+btms\s+(stand\s+for|mean)\b/i.test(question) ||
    /\bwhat'?s\s+btms\b/i.test(question) ||
    /\bdefine\s+btms\b/i.test(question) ||
    /^btms\??$/i.test(q) ||
    /\bbtms\s+stand\s+for\b/i.test(question) ||
    /\bdon'?t\s+you\s+know\s+what\s+(is\s+)?btms\b/i.test(question)
  );
};

const fetchPinnedBtmsDefinitionDocs = async (
  collection: Awaited<ReturnType<typeof db.collection>>,
): Promise<Array<Record<string, unknown>>> => {
  try {
    const cursor = collection.find(
      {
        $or: [
          { title: 'What is BTMS?' },
          { title: 'BTMS definition' },
        ],
      },
      {
        limit: 6,
        projection: { title: 1, text: 1, content: 1, source_url: 1 },
      },
    );
    return (await cursor.toArray()) as Array<Record<string, unknown>>;
  } catch (error) {
    if (shouldLogAstraDebug) {
      console.error('[Astra] pinned definition fetch failed:', error);
    }
    return [];
  }
};

const getKeywordFallbackContext = async (
  collection: Awaited<ReturnType<typeof db.collection>>,
  question: string,
): Promise<string> => {
  const cursor = collection.find(
    {},
    {
      limit: 50,
      projection: { title: 1, text: 1, content: 1, source_url: 1 },
    },
  );
  const docs = (await cursor.toArray()) as Array<Record<string, unknown>>;

  const keywords = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3);

  const scored = docs
    .map((doc) => {
      const haystack = `${getDocTitle(doc)} ${getDocText(doc)}`.toLowerCase();
      const score = keywords.reduce(
        (acc, keyword) => (haystack.includes(keyword) ? acc + 1 : acc),
        0,
      );
      return { doc, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((item) => item.doc);

  if (shouldLogAstraDebug) {
    console.log(`[Astra] strategy=keyword, docs_found=${scored.length}`);
  }

  return buildContextFromDocs(scored);
};

const getUserMessage = (messages: unknown): string => {
  if (!Array.isArray(messages)) {
    return '';
  }

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i] as {
      role?: string;
      content?: string;
      parts?: Array<{ type?: string; text?: string }>;
    };

    if (message?.role !== 'user') {
      continue;
    }

    if (typeof message.content === 'string' && message.content.trim()) {
      return message.content.trim();
    }

    if (Array.isArray(message.parts)) {
      const text = message.parts
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text ?? '')
        .join('\n')
        .trim();
      if (text) {
        return text;
      }
    }
  }

  return '';
};

const findDocsByGeminiVector = async (
  collection: Awaited<ReturnType<typeof db.collection>>,
  question: string,
): Promise<Array<Record<string, unknown>>> => {
  if (!genAI) {
    return [];
  }
  const embeddingResponse = await genAI.models.embedContent({
    model: RAG_EMBEDDING_MODEL,
    contents: [question],
    config: {
      outputDimensionality: RAG_EMBEDDING_DIMENSIONS,
    },
  });
  const vector = embeddingResponse.embeddings?.[0]?.values;
  if (!vector?.length) {
    return [];
  }

  const cursor = collection.find(
    {},
    {
      sort: { $vector: vector },
      limit: 8,
      projection: { title: 1, text: 1, content: 1, source_url: 1 },
    },
  );
  return (await cursor.toArray()) as Array<Record<string, unknown>>;
};

/**
 * Documents are indexed with Gemini vectors (see `npm run seed` / loadDb.ts).
 * `$vectorize` uses Astra's *server* embedder for the query, which is a
 * different vector space than Gemini — similarity is wrong and the model sees
 * irrelevant chunks. Always prefer Gemini + `$vector` when `GEMINI_API_KEY`
 * is set.
 */
const getContext = async (question: string): Promise<string> => {
  const collection = await db.collection(ASTRA_DB_COLLECTION);

  if (genAI) {
    try {
      const vectorDocs = await findDocsByGeminiVector(collection, question);
      const pinned = wantsBtmsDefinitionIntent(question)
        ? await fetchPinnedBtmsDefinitionDocs(collection)
        : [];
      const merged = dedupeDocs(pinned, vectorDocs);
      logAstraDocs(
        pinned.length > 0 ? 'vector+pin' : '$vector',
        merged,
        question,
      );
      const context = buildContextFromDocs(merged);
      if (context.trim()) {
        return context;
      }
    } catch (error) {
      if (shouldLogAstraDebug) {
        console.error('[Astra] Gemini $vector search failed:', error);
      }
    }
    return getKeywordFallbackContext(collection, question);
  }

  try {
    const cursor = collection.find(
      {},
      {
        sort: { $vectorize: question },
        limit: 6,
        projection: { title: 1, text: 1, content: 1, source_url: 1 },
      },
    );
    const docs = (await cursor.toArray()) as Array<Record<string, unknown>>;
    logAstraDocs('$vectorize', docs, question);
    const context = buildContextFromDocs(docs);
    if (context.trim()) {
      return context;
    }
  } catch (error) {
    if (shouldLogAstraDebug) {
      console.error('[Astra] $vectorize search failed:', error);
    }
  }

  return getKeywordFallbackContext(collection, question);
};

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { messages?: unknown };
    const question = getUserMessage(body.messages);

    if (!question) {
      return new Response('Missing user message.', { status: 400 });
    }

    const context = await getContext(question);

    const prompt = `You are BTMS BOT, the assistant for BTMS (Bus Transport Management System).

Use the CONTEXT below to answer the QUESTION.
- Prefer answers grounded in the context; mention the Source line when it helps the user trace documentation.
- If CONTEXT states what BTMS stands for or describes BTMS, use that even when other chunks discuss benefits or workflows.
- If the context is empty or clearly unrelated to the question, say you could not find it in the knowledge base—do not invent BTMS facts.
- Be concise and practical.

CONTEXT:
${context || 'No relevant context found in vector DB.'}

QUESTION:
${question}`;

    const result = streamText({
      model: groq('llama-3.3-70b-versatile'),
      prompt,
    });

    return result.toUIMessageStreamResponse();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown server error';
    return new Response(`Chat route error: ${message}`, { status: 500 });
  }
}
