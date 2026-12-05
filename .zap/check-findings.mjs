#!/usr/bin/env node
// The gate of the weekly ZAP baseline scan (.github/workflows/zap.yml): reads ZAP's JSON report and .zap/rules.tsv and
// fails when a finding of Medium risk or higher (ZAP riskcode >= 2) is not accepted (IGNORE) in the rules file.
// Informational (0) and Low (1) findings never fail: the scan only blocks on Medium, High and Critical.
//
// Usage: node .zap/check-findings.mjs <zap-report.json> <rules.tsv>

import { readFileSync } from 'node:fs';

const [, , reportPath, rulesPath] = process.argv;
if (!reportPath || !rulesPath) {
  console.error('Usage: node .zap/check-findings.mjs <zap-report.json> <rules.tsv>');
  process.exit(1);
}

// The plugin ids accepted in the rules file: one per line, id<TAB>IGNORE<TAB>reason.
const accepted = new Set();
for (const line of readFileSync(rulesPath, 'utf8').split('\n')) {
  if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
  const [pluginId, action] = line.split('\t');
  if (action === 'IGNORE') accepted.add(pluginId.trim());
}

let report;
try {
  report = JSON.parse(readFileSync(reportPath, 'utf8'));
} catch {
  console.error(`Could not read the ZAP JSON report at ${reportPath}: the scan did not finish.`);
  process.exit(1);
}

const findings = [];
for (const site of report.site ?? []) {
  for (const alert of site.alerts ?? []) {
    // ZAP risk codes: 0 Informational, 1 Low, 2 Medium, 3 High, 4 Critical.
    if (Number(alert.riskcode) < 2) continue;
    if (accepted.has(String(alert.pluginid))) continue;
    findings.push(alert);
  }
}

if (findings.length === 0) {
  console.log('No new ZAP findings of Medium risk or higher.');
  process.exit(0);
}

console.error(`New ZAP findings of Medium risk or higher: ${findings.length}`);
for (const alert of findings) {
  console.error(`- ${alert.name} [${alert.pluginid}] ${alert.riskdesc} (x ${alert.count ?? '?'})`);
  console.error(`  https://www.zaproxy.org/docs/alerts/${alert.pluginid}/`);
}
console.error('Add each accepted finding to .zap/rules.tsv as "<pluginId>\\tIGNORE\\t<reason>", or fix it.');
process.exit(1);
