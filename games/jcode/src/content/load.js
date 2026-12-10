// Load content/*.yaml from disk (Node only: build, tests and the check script).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

export const CONTENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../content');

const read = (file) => YAML.parse(fs.readFileSync(file, 'utf8'), { prettyErrors: true });

export function loadContent(dir = CONTENT_DIR) {
  const curriculum = read(path.join(dir, 'curriculum.yaml'));
  const misconceptions = read(path.join(dir, 'misconceptions.yaml'));
  const challenges = [];
  const root = path.join(dir, 'challenges');
  for (const unit of fs.readdirSync(root).sort()) {
    const udir = path.join(root, unit);
    if (!fs.statSync(udir).isDirectory()) continue;
    for (const f of fs.readdirSync(udir).sort()) {
      if (!f.endsWith('.yaml')) continue;
      let c;
      try {
        c = read(path.join(udir, f));
      } catch (e) {
        throw new Error(`content/challenges/${unit}/${f}: ${e.message}`);
      }
      challenges.push({ ...c, _file: f, _dir: unit });
    }
  }
  return { curriculum, misconceptions, challenges };
}
