import { DataAPIClient } from '@datastax/astra-db-ts';
import { GoogleGenAI } from '@google/genai';

import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';

import 'dotenv/config';

import btmsTrainingData from './btmsTrainingData.json';
import btmsTrainingData2 from './btmsTrainingData2.json';

type SimilarityMetric = 'dot_product' | 'cosine' | 'euclidean';

type BtmsTrainingEntry = {
  title: string;
  text: string;
  source_url: string;
};

const stripCiteMarkers = (value: string) =>
  value.replace(/\s*\[cite:[^\]]*]/gi, '').trim();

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

const btmsDocuments: BtmsTrainingEntry[] = [
  ...btmsTrainingData2,
  ...btmsTrainingData,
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
  for (const entry of btmsDocuments) {
    const body = stripCiteMarkers(entry.text);
    if (!body) {
      continue;
    }
    const content = `${entry.title}\n\n${body}`;
    const chunks = await splitter.splitText(content);
    for (const chunk of chunks) {
      const result = await googleAI.models.embedContent({
        // Keep in sync with app/api/chat/route.ts (RAG_EMBEDDING_*).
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
        title: entry.title,
        source_url: entry.source_url,
        text: chunk,
      });
      console.log(`Embedded chunk: ${entry.title} (${entry.source_url})`);
      console.log(res);
    }
  }
};

void createCollection().then(() => loadSampleData());
