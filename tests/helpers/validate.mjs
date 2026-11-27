// Optional: OOXML validator (from the pptx skill) + python-pptx. Detected by actually running them.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const PY = process.env.PYTHON || [join(here, '../../../work/venv/bin/python'), 'python3'].find(p => p === 'python3' || existsSync(p));
const VALIDATOR = process.env.PPTX_VALIDATOR || join(homedir(), 'Library/Application Support/Claude/local-agent-mode-sessions/skills-plugin/18ca2bd3-f822-4704-8b4c-992244319e6f/2843f996-67e2-4368-94c8-8f3e16b95558/skills/pptx/scripts/office/validate.py');
const can = (code) => spawnSync(PY, ['-c', code], { encoding: 'utf8' }).status === 0;
let vOk, ppOk;
/** true only if the validator file exists AND its Python deps import. */
export const validatorAvailable = () => (vOk ??= existsSync(VALIDATOR) && can('import lxml, defusedxml'));
export const pythonPptxAvailable = () => (ppOk ??= can('import pptx'));
export const requireValidator = process.env.REQUIRE_VALIDATOR === '1';   // CI: fail instead of skipping
export function validatePptx(file) {
  const out = execFileSync(PY, [VALIDATOR, file], { encoding: 'utf8' });
  if (/folder entries/i.test(out)) throw new Error('validator warning: ' + out);
  return out;
}
/** Shape names per slide; throws on a file python-pptx cannot open (only "not installed" is a skip). */
export function pythonPptxSummary(file) {
  if (!pythonPptxAvailable()) return null;
  const code = 'import sys,json\nfrom pptx import Presentation\np=Presentation(sys.argv[1])\nprint(json.dumps([[s.name for s in sl.shapes] for sl in p.slides]))';
  return JSON.parse(execFileSync(PY, ['-c', code, file], { encoding: 'utf8' }));
}
