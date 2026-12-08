import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import styles from './connectors.module.css';

// Names match the optional extras in pyproject.toml and modules/marketplace.toml.
const MODULES = [
  ['onnx', 'Small Models', 'Search', 'The default embedder and reranker as int8 ONNX on the CPU, with no PyTorch.'],
  ['vector', 'Vector Search', 'Search', 'Sentence-transformers embeddings and a cross-encoder reranker.'],
  ['multilingual', 'Multilingual Search', 'Search', 'Snowball stemming, so keyword search works beyond English.'],
  ['tiktoken', 'Exact Token Counts', 'Search', 'Count tokens with OpenAI’s tokenizer, so token budgets are exact.'],
  ['documents', 'PDF and Word Text', 'Documents', 'Reads the text of PDF and Word files, with no models.'],
  ['docling', 'PDF and Office Parsing', 'Documents', 'Layout-aware parsing of PDF and Word files with Docling.'],
  ['postgres', 'PostgreSQL Store', 'Storage', 'Keep spaces in PostgreSQL with pgvector, for production and many replicas.'],
  ['qdrant', 'Qdrant Store', 'Storage', 'Keep spaces in Qdrant for large vector collections.'],
  ['nats', 'NATS Events', 'Operations', 'Take document changes in over NATS, and stream audit records out.'],
  ['presidio', 'Presidio PII Detection', 'Guardrails', 'Find names, addresses and other personal data, then redact it.'],
  ['quality', 'Retrieval Evaluation', 'Quality', 'Score retrieval against a golden set with cx eval.'],
  ['train', 'Embedding Fine-Tuning', 'Quality', 'Fine-tune the embedding model on your own knowledge with cx train.'],
  ['conformance', 'Conformance Kit', 'Quality', 'Check any context provider for discovery, schemas, errors, auth and isolation.'],
];

const CATEGORIES = ['All', ...new Set(MODULES.map((m) => m[2]))];

export default function Marketplace() {
  const [category, setCategory] = useState('All');
  return (
    <Layout title="Marketplace" description="Optional modules for Context Gateway: models, parsers, stores, events, guardrails and evaluation.">
      <main className={`container ${styles.page}`}>
        <h1>Marketplace</h1>
        <p className={styles.lead}>
          The core runs on its own. Add a module when you need it, with pip or from the console.
        </p>
        <div className={styles.filters} role="group" aria-label="Category">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" aria-pressed={c === category} onClick={() => setCategory(c)}>{c}</button>
          ))}
        </div>
        <ul className={styles.grid}>
          {MODULES.filter((m) => category === 'All' || m[2] === category).map(([id, name, group, text]) => (
            <li key={id}>
              <div className={styles.head}><h2>{name}</h2></div>
              <span className={styles.badge}>{group}</span>
              <p>{text}</p>
              <div className={styles.footer}>
                <CodeBlock language="bash">{`pip install -e ".[${id}]"`}</CodeBlock>
              </div>
            </li>
          ))}
        </ul>
        <p>
          Console installs are off by default. See <Link to="/docs/installation/optional-modules">optional modules</Link> to
          turn them on or to publish your own marketplace.
        </p>
      </main>
    </Layout>
  );
}
