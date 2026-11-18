import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SIM_DIR = resolve(__dirname, '../src/sim');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

/** Sources of randomness and time that would make two runs of one seed differ. */
const NON_DETERMINISTIC = [/Math\.random/, /Date\.now/, /new Date\(/, /performance\.now/];

describe('simulation code', () => {
  const files = sourceFiles(SIM_DIR);

  it('exists', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s imports nothing from outside the simulation', (file) => {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1]!;
      expect(specifier.startsWith('.'), `package import "${specifier}"`).toBe(true);
      const target = resolve(dirname(file), specifier);
      expect(target.startsWith(SIM_DIR + sep), `import "${specifier}" leaves src/sim`).toBe(true);
    }
  });

  it.each(files)('%s uses no clock and no unseeded randomness', (file) => {
    const source = readFileSync(file, 'utf8');
    for (const pattern of NON_DETERMINISTIC) {
      expect(source, `${pattern} found`).not.toMatch(pattern);
    }
  });
});
