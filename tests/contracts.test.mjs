import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('version.json, otaUpdater.ts, health.js, and telemetry.js are in sync with forceUpdate=true', () => {
  const vj = JSON.parse(fs.readFileSync('public/version.json', 'utf8'));
  const ota = fs.readFileSync('src/services/otaUpdater.ts', 'utf8');
  const apiVer = fs.readFileSync('api/_lib/version.js', 'utf8');
  const health = fs.readFileSync('api/health.js', 'utf8');
  const tel = fs.readFileSync('api/telemetry.js', 'utf8');

  assert.equal(vj.forceUpdate, true);
  assert.equal(vj.minVersion, vj.version);
  assert.match(ota, new RegExp(`CURRENT_APP_VERSION\\s*=\\s*'${vj.version}'`));
  assert.match(ota, new RegExp(`CURRENT_BUILD_ID\\s*=\\s*'${vj.build}'`));
  assert.match(ota, /ALWAYS_FORCE_UPDATE\s*=\s*true/);
  assert.ok(apiVer.includes(vj.version), 'api/_lib/version.js version mismatch');
  assert.ok(apiVer.includes(vj.build), 'api/_lib/version.js build mismatch');
  assert.ok(health.includes("from './_lib/version.js'"), 'api/health.js must use shared version');
  assert.ok(tel.includes("from './_lib/version.js'"), 'api/telemetry.js must use shared version');
});

test('securityMonitor enforces unreadable device penalty and never marks unread data safe', () => {
  const sm = fs.readFileSync('src/services/securityMonitor.ts', 'utf8');
  assert.ok(sm.includes('clientsReadable = true'));
  assert.ok(sm.includes("severity: !clientsReadable ? 'unknown'"));
  assert.ok(sm.includes('if (!clientsReadable) score -= 25;'));
  assert.ok(sm.includes('!clientsReadable || score < 85'));
});

test('no hardcoded hex colors in src/**/*.tsx', () => {
  const checkDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) checkDir(full);
      else if (entry.name.endsWith('.tsx')) {
        const text = fs.readFileSync(full, 'utf8');
        const matches = text.match(/#[0-9a-fA-F]{3,8}\b/g);
        assert.equal(matches, null, `Found hardcoded hex in ${full}: ${matches}`);
      }
    }
  };
  checkDir('src');
});

test('bandTuner provides honest non-root presets and channel congestion scoring', () => {
  const bt = fs.readFileSync('src/services/bandTuner.ts', 'utf8');
  assert.ok(bt.includes("const CHANNELS_24 = [1, 6, 11]"));
  assert.ok(bt.includes("const CHANNELS_5 = [36, 40, 44, 48, 149, 153, 157, 161]"));
  assert.ok(bt.includes('parseChannelFromDetail'));
  assert.ok(bt.includes('analyzeWifiChannels'));
  assert.ok(bt.includes('evaluateCellularFit'));
});
