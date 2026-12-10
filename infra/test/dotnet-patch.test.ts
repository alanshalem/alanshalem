import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// The .NET patch level: 11.0.0 carried three HIGH CVEs in the runtimes (CVE-2026-133298 and CVE-2026-136572 in
// Microsoft.AspNetCore.App.Runtime, CVE-2026-128145 in Microsoft.NETCore.App.Runtime), fixed in 11.0.1. This keeps the
// SDK pin, the base image digests and the runtime-tracking packages from sliding back to 11.0.0.
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The base image digests of the 11.0.0 patch release, which carry the CVEs. */
const vulnerableDigests = [
  'sha256:df45bb838cf806ad4436aac1bf2246187824dd6b87c7c6d08b35238a33a57112',
  'sha256:529e320c926237e4e65460db697c580d8f83c0c573bb340e6846a7e8d46cb8bf',
];

const atLeast = (version: string, minimum: string): boolean => {
  const a = version.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < b.length; i++) {
    if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  }
  return true;
};

describe('the .NET 11.0.1 patch release', () => {
  it('pins an SDK of the 11.0.1xx band that ships the 11.0.1 runtime', () => {
    const { sdk } = JSON.parse(read('apps/api/global.json')) as { sdk: { version: string } };
    assert.ok(atLeast(sdk.version, '11.0.101'), `global.json pins SDK ${sdk.version}`);
  });

  it('pins the SDK and runtime base images by tag and digest, none of them the 11.0.0 ones', () => {
    const froms = read('apps/api/Dockerfile')
      .split('\n')
      .filter((line) => /^FROM mcr\.microsoft\.com\/dotnet\//.test(line));
    assert.equal(froms.length, 2, 'the sdk and the runtime stages');
    const [sdk, runtime] = froms;
    assert.match(sdk, /^FROM mcr\.microsoft\.com\/dotnet\/sdk:(11\.0\.\d+)@sha256:[0-9a-f]{64} AS sdk$/);
    assert.match(runtime, /^FROM mcr\.microsoft\.com\/dotnet\/aspnet:(11\.0\.\d+)@sha256:[0-9a-f]{64} AS runtime$/);
    assert.ok(atLeast(/sdk:([\d.]+)@/.exec(sdk)![1], '11.0.101'), sdk);
    assert.ok(atLeast(/aspnet:([\d.]+)@/.exec(runtime)![1], '11.0.1'), runtime);
    for (const line of froms)
      for (const digest of vulnerableDigests) assert.ok(!line.includes(digest), `${line} is the 11.0.0 image`);
  });

  it('keeps the runtime stage upgrading its packages', () => {
    assert.match(read('apps/api/Dockerfile'), /apt-get upgrade -y/);
  });

  it('keeps the Microsoft packages that track the runtime patch at 11.0.1 or later', () => {
    const props = read('apps/api/Directory.Packages.props');
    const tracked = [
      ...props.matchAll(
        /Include="(Microsoft\.(?:EntityFrameworkCore|Extensions|AspNetCore)\.[^"]+)" Version="([^"]+)"/g,
      ),
    ];
    assert.ok(tracked.length >= 4, 'the runtime and test Microsoft packages');
    for (const [, name, version] of tracked) assert.ok(atLeast(version, '11.0.1'), `${name} is ${version}`);
  });

  it('keeps the dotnet-ef tool in step with the EF Core packages', () => {
    const tools = JSON.parse(read('apps/api/.config/dotnet-tools.json')) as {
      tools: Record<string, { version: string }>;
    };
    assert.ok(atLeast(tools.tools['dotnet-ef'].version, '11.0.1'));
  });
});
