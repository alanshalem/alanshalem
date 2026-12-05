import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// Guards over the weekly ZAP baseline workflow (.github/workflows/zap.yml): what triggers it, what it scans, how the
// staging basic auth reaches ZAP without being printed, and how the gate (.zap/check-findings.mjs) fails only on new
// findings of Medium risk or higher. Textual, like the deploy-workflow tests; actionlint checks the syntax
// (docs/README.md, "How to verify"). The gate itself is tested behavior-level, like the ci-local script tests.
const root = new URL('../../', import.meta.url);
const read = (path: string): string =>
  existsSync(new URL(path, root)) ? readFileSync(new URL(path, root), 'utf8') : '';
const zap = read('.github/workflows/zap.yml');
const rules = read('.zap/rules.tsv');

/** Lines without comments or blank lines. */
const code = (text: string): string[] =>
  text.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
const indent = (line: string): number => line.length - line.trimStart().length;

/** The block under the `key:` line at that indentation, as text (without the key line). */
function block(text: string, key: string, depth = 0): string {
  const all = code(text);
  const start = all.findIndex((line) => indent(line) === depth && line.trim().startsWith(`${key}:`));
  assert.ok(start >= 0, `missing ${key}`);
  const body: string[] = [];
  for (const line of all.slice(start + 1)) {
    if (indent(line) <= depth) break;
    body.push(line);
  }
  return body.join('\n');
}
const job = (text: string, name: string): string => block(block(text, 'jobs'), name, 2);

/** Every `run: |` script of a workflow, as text. */
function scripts(text: string): string[] {
  const all = text.split('\n');
  const found: string[] = [];
  all.forEach((line, index) => {
    const match = /^(\s*)(?:- )?run: \|$/.exec(line);
    if (!match) return;
    const depth = match[1]!.length;
    const body: string[] = [];
    for (const next of all.slice(index + 1)) {
      if (next.trim() !== '' && indent(next) <= depth) break;
      body.push(next);
    }
    found.push(body.join('\n'));
  });
  return found;
}

describe('zap.yml (the weekly OWASP ZAP baseline of staging)', () => {
  it('exists and runs every Sunday at 06:00 UTC and by hand, read-only, cancelling a stale run', () => {
    assert.ok(zap, '.github/workflows/zap.yml exists');
    assert.match(zap, /^name: ZAP$/m);
    assert.match(block(zap, 'on'), /schedule:\n {4}- cron: '0 6 \* \* 0'/);
    assert.match(block(zap, 'on'), /workflow_dispatch:/);
    assert.deepEqual(
      code(block(zap, 'permissions')).map((line) => line.trim()),
      ['contents: read'],
    );
    assert.match(block(zap, 'concurrency'), /cancel-in-progress: true/);
  });

  it('is scheduled only: it never runs as a push or pull_request check', () => {
    assert.doesNotMatch(block(zap, 'on'), /\bpush\b|\bpull_request\b/);
  });

  it('scans staging with the official ZAP image pinned by digest, the rules and the auth config mounted', () => {
    const baseline = job(zap, 'baseline');
    assert.match(baseline, /ZAP_IMAGE: ghcr\.io\/zaproxy\/zaproxy:stable@sha256:[0-9a-f]{64}/);
    assert.match(baseline, /timeout-minutes: 20/);
    const scan = scripts(zap).find((s) => s.includes('zap-baseline.py'));
    assert.ok(scan, 'missing the zap-baseline.py step');
    assert.match(scan, /cp \.zap\/rules\.tsv "\$RUNNER_TEMP\/zap-wrk\/rules\.tsv"/);
    assert.match(scan, /--volume "\$RUNNER_TEMP\/zap-wrk:\/zap\/wrk"/);
    assert.match(scan, /-t https:\/\/staging\.alanshalem\.com/);
    assert.match(scan, /-m 1/);
    assert.match(scan, /-I/);
    assert.match(scan, /-c rules\.tsv/);
    assert.match(scan, /-z "-configfile \/zap\/wrk\/zap-auth\.cfg"/);
    assert.match(scan, /-r report\.html/);
    assert.match(scan, /-J report\.json/);
  });

  it('folds the basic auth into the replacer config without echoing it', () => {
    const auth = scripts(zap).find((s) => s.includes('zap-auth.cfg'));
    assert.ok(auth, 'missing the auth config step');
    assert.match(auth, /matchtype=REQ_HEADER/);
    assert.match(auth, /replacement=Basic %s\\n' "\$auth"/);
    assert.match(auth, /mkdir -p "\$RUNNER_TEMP\/zap-wrk"/);
    assert.match(auth, /chmod 777 "\$RUNNER_TEMP\/zap-wrk"/);
    assert.match(auth, /\} > "\$RUNNER_TEMP\/zap-wrk\/zap-auth\.cfg"/);
    assert.doesNotMatch(auth, /set -x|set -o xtrace/);
    assert.doesNotMatch(auth, /echo [^\n]*"\$auth"|echo [^\n]*"\$STAGING_BASIC_AUTH_(USER|PASSWORD)"/);
  });

  it('fails on new Medium+ findings through the shared gate script', () => {
    assert.match(zap, /run: node \.zap\/check-findings\.mjs "\$RUNNER_TEMP\/zap-wrk\/report\.json" \.zap\/rules\.tsv/);
  });

  it('uploads the HTML and JSON reports as a 14-day artifact', () => {
    const baseline = job(zap, 'baseline');
    assert.match(baseline, /uses: actions\/upload-artifact@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}name: zap-reports/);
    assert.match(baseline, /retention-days: 14/);
    assert.match(baseline, /if-no-files-found: ignore/);
  });

  it('secrets only reach a step through its env, and no expression inside a script', () => {
    assert.deepEqual(
      code(zap)
        .filter((line) => line.includes('secrets.'))
        .map((line) => line.trim()),
      [
        'STAGING_BASIC_AUTH_USER: ${{ secrets.STAGING_BASIC_AUTH_USER }}',
        'STAGING_BASIC_AUTH_PASSWORD: ${{ secrets.STAGING_BASIC_AUTH_PASSWORD }}',
      ],
    );
    for (const run of scripts(zap)) assert.doesNotMatch(run, /\$\{\{/);
  });

  it('the rules file lists accepted findings, each as id, IGNORE and a reason', () => {
    assert.ok(rules.length > 0, '.zap/rules.tsv exists');
    const entries = code(rules);
    assert.ok(entries.length > 0);
    for (const line of entries) {
      const parts = line.split('\t');
      assert.equal(parts.length, 3, `every entry is <pluginId><TAB>IGNORE<TAB><reason>: ${line}`);
      assert.match(parts[0]!, /^\d+$/, line);
      assert.equal(parts[1], 'IGNORE', line);
      assert.ok(parts[2]!.trim().length > 0, `a reason is required: ${line}`);
    }
  });
});

describe('.zap/check-findings.mjs (the ZAP baseline gate)', () => {
  const helper = fileURLToPath(new URL('.zap/check-findings.mjs', root));
  const riskNames = ['Informational', 'Low', 'Medium', 'High', 'Critical'];
  const report = (alerts: unknown[]): string =>
    JSON.stringify({ site: [{ '@name': 'https://staging.alanshalem.com', alerts }] });
  const alert = (pluginid: string, riskcode: number, name = 'finding'): unknown => ({
    pluginid,
    riskcode,
    riskdesc: `${riskNames[riskcode]} (High)`,
    name,
    count: 1,
  });

  const run = (alerts: unknown[], rulesText: string): { status: number | null; stdout: string; stderr: string } => {
    const dir = mkdtempSync(join(tmpdir(), 'zap-gate-'));
    writeFileSync(join(dir, 'report.json'), report(alerts));
    writeFileSync(join(dir, 'rules.tsv'), rulesText);
    const result = spawnSync(process.execPath, [helper, join(dir, 'report.json'), join(dir, 'rules.tsv')], {
      encoding: 'utf8',
    });
    rmSync(dir, { recursive: true, force: true });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  it('passes when there are no Medium+ findings, whatever the Informational and Low noise', () => {
    const result = run([alert('10015', 0), alert('90004', 1)], '# accepted findings\n');
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /No new ZAP findings of Medium risk or higher/);
  });

  it('fails on a Medium+ finding that is not accepted, naming it and pointing at the rules file', () => {
    const result = run([alert('10055', 2, 'CSP: Wildcard Directive')], '# accepted findings\n');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CSP: Wildcard Directive \[10055\]/);
    assert.match(result.stderr, /\.zap\/rules\.tsv/);
  });

  it('ignores a Medium+ finding accepted in the rules file (IGNORE action, with a reason)', () => {
    const result = run(
      [alert('10055', 2, 'CSP: Wildcard Directive')],
      '10055\tIGNORE\timg-src https: is intentional\n',
    );
    assert.equal(result.status, 0, result.stderr);
  });

  it('still fails a High finding even when another finding is accepted', () => {
    const result = run(
      [alert('10055', 2, 'CSP: Wildcard Directive'), alert('10020', 3, 'X-Frame-Options Header Not Set')],
      '10055\tIGNORE\tintentional\n',
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /X-Frame-Options Header Not Set \[10020\]/);
  });

  it('fails cleanly when the report file is missing (the scan did not finish)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zap-gate-'));
    writeFileSync(join(dir, 'rules.tsv'), '# accepted findings\n');
    const result = spawnSync(process.execPath, [helper, join(dir, 'report.json'), join(dir, 'rules.tsv')], {
      encoding: 'utf8',
    });
    rmSync(dir, { recursive: true, force: true });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /report/);
  });
});
