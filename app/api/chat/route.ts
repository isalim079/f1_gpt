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

const logAstraDocs = (
  strategy: '$vectorize' | '$vector',
  docs: Array<Record<string, unknown>>,
) => {
  if (!shouldLogAstraDebug) {
    return;
  }

  console.log(`[Astra] strategy=${strategy}, docs_found=${docs.length}`);
  if (docs.length > 0) {
    console.log('[Astra] sample_doc_keys=', Object.keys(docs[0]));
    console.log('[Astra] sample_title=', docs[0].title ?? 'N/A');
    console.log('[Astra] sample_text=', getDocText(docs[0]).slice(0, 180));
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

const getContext = async (question: string): Promise<string> => {
  const collection = await db.collection(ASTRA_DB_COLLECTION);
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
    logAstraDocs('$vectorize', docs);
    const context = buildContextFromDocs(docs);
    if (context) {
      return context;
    }
    return getKeywordFallbackContext(collection, question);
  } catch (error) {
    const canFallbackToGemini =
      genAI &&
      error instanceof Error &&
      error.message.toLowerCase().includes('embedding service');
    if (!canFallbackToGemini) {
      throw error;
    }

    try {
      const embeddingResponse = await genAI.models.embedContent({
        model: 'gemini-embedding-2-preview',
        contents: [question],
        config: {
          outputDimensionality: 1536,
        },
      });
      const vector = embeddingResponse.embeddings?.[0]?.values;
      if (!vector) {
        return '';
      }

      const cursor = collection.find(
        {},
        {
          sort: { $vector: vector },
          limit: 6,
          projection: { title: 1, text: 1, content: 1, source_url: 1 },
        },
      );
      const docs = (await cursor.toArray()) as Array<Record<string, unknown>>;
      logAstraDocs('$vector', docs);
      const context = buildContextFromDocs(docs);
      if (context) {
        return context;
      }
      return getKeywordFallbackContext(collection, question);
    } catch {
      return getKeywordFallbackContext(collection, question);
    }
  }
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
- If the context is empty or clearly unrelated, say you could not find it in the knowledge base—do not invent BTMS facts.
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
