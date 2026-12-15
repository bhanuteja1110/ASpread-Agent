import fs from "node:fs";
import path from "node:path";

export interface KnowledgeChunk {
  documentId: string;
  sectionTitle: string;
  content: string;
  score: number;
}

interface IndexedSection {
  documentId: string;
  sectionTitle: string;
  content: string;
  searchableLower: string;
}

const KNOWLEDGE_FILES = [
  "aspread-company.md",
  "services-and-packages.md",
  "pricing-and-terms.md",
  "projects-and-case-studies.md",
  "faq.md",
  "brand-identity.md",
  "operating-policies.md",
] as const;

let cachedSections: IndexedSection[] | null = null;

function parseMarkdownSections(
  documentId: string,
  markdown: string
): IndexedSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: IndexedSection[] = [];
  let currentHeading = documentId;
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join("\n").trim();
    if (body.length > 0) {
      sections.push({
        documentId,
        sectionTitle: currentHeading,
        content: body,
        searchableLower: `${documentId} ${currentHeading} ${body}`.toLowerCase(),
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch?.[1]) {
      flush();
      currentHeading = headingMatch[1].trim();
    } else {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

export function loadKnowledgeIndex(forceReload = false): IndexedSection[] {
  if (cachedSections && !forceReload) {
    return cachedSections;
  }

  const baseDir = path.resolve(process.cwd(), "knowledge");
  const allSections: IndexedSection[] = [];

  for (const fileName of KNOWLEDGE_FILES) {
    const fullPath = path.join(baseDir, fileName);
    if (!fs.existsSync(fullPath)) continue;
    const raw = fs.readFileSync(fullPath, "utf8");
    const docId = `knowledge/${fileName}`;
    allSections.push(...parseMarkdownSections(docId, raw));
  }

  cachedSections = allSections;
  return allSections;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "what",
  "does",
  "about",
  "how",
  "are",
  "can",
  "you",
  "your",
  "our",
  "aspread",
]);

function tokenize(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    )
  );
}

export function searchKnowledge(
  query: string,
  maxResults = 4
): KnowledgeChunk[] {
  const sections = loadKnowledgeIndex();
  const terms = tokenize(query);
  const queryLower = query.trim().toLowerCase();

  if (terms.length === 0 && !queryLower) {
    return [];
  }

  const scored: KnowledgeChunk[] = [];

  for (const sec of sections) {
    let score = 0;
    const headingLower = sec.sectionTitle.toLowerCase();
    const docLower = sec.documentId.toLowerCase();

    if (queryLower.length >= 4 && sec.searchableLower.includes(queryLower)) {
      score += 6;
    }

    for (const term of terms) {
      if (headingLower.includes(term)) score += 3;
      if (docLower.includes(term)) score += 2.5;
      if (sec.searchableLower.includes(term)) score += 1.5;
    }

    if (score > 0) {
      scored.push({
        documentId: sec.documentId,
        sectionTitle: sec.sectionTitle,
        content: sec.content,
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(maxResults, 8)));
}

export function shouldAutoRetrieveKnowledge(message: string): boolean {
  return /\b(package|packages|pricing|price|cost|quote|quotation|service|services|inclusions|optional|extras|policy|policies|terms|brand|timezone|ist|whatsapp|window|template|approval|case stud|company|aspread|faq|onboard|invite|role|roles)\b/i.test(
    message
  );
}
