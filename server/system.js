/**
 * System / release metadata endpoints.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const systemRouter = express.Router();

const __dirname = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch { return process.cwd(); } })();
let pkg = { version: '0.1.0' };
try { pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')); } catch { /* SEA / packaged build */ }

export function compareSemver(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(String(n).replace(/^v/, ''), 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(String(n).replace(/^v/, ''), 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function currentVersion() {
  return String(process.env.APP_VERSION || pkg.version || '0.1.0');
}

function minimumClientVersion() {
  return String(process.env.MINIMUM_CLIENT_VERSION || currentVersion());
}

function apiVersion() {
  return String(process.env.API_VERSION || '1');
}

function maintenanceMode() {
  return process.env.MAINTENANCE_MODE === 'true';
}

systemRouter.get('/version', (_req, res) => {
  const version = currentVersion();
  const minimum = minimumClientVersion();
  res.json({
    version,
    apiVersion: apiVersion(),
    minimumClientVersion: minimum,
    maintenanceMode: maintenanceMode(),
  });
});