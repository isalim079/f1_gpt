import { DataAPIClient } from '@datastax/astra-db-ts';
import { GoogleGenAI } from '@google/genai';

import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';

import 'dotenv/config';

type SimilarityMetric = 'dot_product' | 'cosine' | 'euclidean';

const {
  ASTRA_DB_NAMESPACE,
  ASTRA_DB_COLLECTION,
  ASTRA_DB_API_ENDPOINT,
  ASTRA_DB_APPLICATION_TOKEN,
  GEMINI_API_KEY,
} = process.env;

const normalizeEnvValue = (value: string | undefined) =>
  value?.trim().replace(/^['"]|['"]$/g, '').replace(/,+$/, '');

const astraEndpoint = normalizeEnvValue(ASTRA_DB_API_ENDPOINT);
const googleAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

const f1Data = [
  'https://en.wikipedia.org/wiki/Formula_One',
  'https://www.skysports.com/f1/news/27451/12822277/the-f1-show-podcast-sky-sports',
  'https://www.formula1.com/en/latest/article/f1-driver-contracts-from-max-verstappen-to-lewis-hamilton-how-long-do-the-drivers-current-deals-last.4ub4xFggoaKgzMCTZhdSXw',
];

if (!astraEndpoint || !ASTRA_DB_NAMESPACE || !ASTRA_DB_COLLECTION) {
  throw new Error('Missing required Astra DB environment variables.');
}
if (!GEMINI_API_KEY) {
  throw new Error('Missing GEMINI_API_KEY in .env.');
}

const client = new DataAPIClient(ASTRA_DB_APPLICATION_TOKEN);
const db = client.db(astraEndpoint, { keyspace: ASTRA_DB_NAMESPACE });

const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: 512,
  chunkOverlap: 100,
});

const createCollection = async (
  similarityMetric: SimilarityMetric = 'dot_product',
) => {
  const res = await db.createCollection(ASTRA_DB_COLLECTION, {
    vector: {
      dimension: 1536,
      metric: similarityMetric,
    },
  });
  console.log(res);
};

const loadSampleData = async () => {
  const collection = await db.collection(ASTRA_DB_COLLECTION);
  for await (const url of f1Data) {
    const content = await scrapePage(url);
    if (!content) {
      continue;
    }
    const chunks = await splitter.splitText(content);
    for await (const chunk of chunks) {
      const result = await googleAI.models.embedContent({
        model: 'gemini-embedding-2-preview',
        contents: [chunk],
        config: {
          outputDimensionality: 1536,
        },
      });
      const vector = result.embeddings?.[0]?.values;
      if (!vector) {
        continue;
      }

      const res = await collection.insertOne({
        $vector: vector,
        text: chunk,
      });
      console.log(`Successfully embedded chunk from: ${url}`);
      console.log(res);
    }
  }
};

const scrapePage = async (url: string) => {
  const html = await fetch(url).then((res) => res.text());
  return html.replace(/<[^>]*>?/gm, '');
};

void createCollection().then(() => loadSampleData());
