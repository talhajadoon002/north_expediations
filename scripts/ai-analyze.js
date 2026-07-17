/**
 * AI Quality Gate — Northline Expeditions CI/CD
 * -----------------------------------------------
 * Reads the structured output of tests/test-runner.js and sends the
 * failing cases (if any) to the Claude API, asking for a root-cause
 * summary and a concrete code-level fix suggestion. The response is
 * written to scripts/ai-report.md, which the pipeline then attaches
 * to the workflow run and posts as a PR comment.
 *
 * Requires: ANTHROPIC_API_KEY set as a GitHub Actions repository secret.
 * Run with: node scripts/ai-analyze.js
 */
const fs = require('fs');
const path = require('path');

const RESULTS_PATH = path.join(__dirname, '..', 'tests', 'results.json');
const REPORT_PATH = path.join(__dirname, 'ai-report.md');

async function main() {
  const raw = fs.readFileSync(RESULTS_PATH, 'utf8');
  const data = JSON.parse(raw);
  const failing = data.results.filter(r => !r.passed);

  if (failing.length === 0) {
    const clean = `## AI Quality Gate\n\nAll ${data.results.length} automated test cases passed on ${data.generatedAt}. No anomalies detected — build is clear to deploy.\n`;
    fs.writeFileSync(REPORT_PATH, clean);
    console.log('[ai-analyze] No failures detected. Skipping API call, wrote pass-through report.');
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error('[ai-analyze] ANTHROPIC_API_KEY is not set. Cannot run AI analysis on failing cases.');
    process.exitCode = 1;
    return;
  }

  const prompt = `You are a CI quality gate for a static travel-booking website (Northline Expeditions).
The following automated test cases failed. For each one, give:
1. A one-line likely root cause.
2. A concrete, minimal code fix (function name + description).
Keep the whole answer under 250 words, in Markdown.

Failing cases:
${failing.map(f => `- ${f.id} [${f.category}] ${f.description}\n  detail: ${f.detail}`).join('\n')}`;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 500,
      messages: [{ role: 'user', content: prompt }]
    })
  });

  const json = await response.json();
  const text = (json.content || []).map(b => b.text || '').join('\n');

  const report = `## AI Quality Gate — ${failing.length} failing case(s) detected\n\n${text}\n`;
  fs.writeFileSync(REPORT_PATH, report);
  console.log('[ai-analyze] Wrote AI root-cause report to scripts/ai-report.md');
}

main().catch(err => {
  console.error('[ai-analyze] Error during analysis:', err.message);
  process.exitCode = 1;
});
