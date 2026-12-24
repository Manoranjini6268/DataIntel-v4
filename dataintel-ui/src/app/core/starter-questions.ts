import { Manifest, ManifestColumn, ManifestModel } from './models';

const DATE = /^(date|datetime|timestamp)/i;
const LABEL = /^(name|title|label)$|_(name|title)$/i;
const MIN_VALUES = 2;

const words = (name: string) => name.replace(/[_\-.]+/g, ' ').trim().toLowerCase();

/**
 * Questions worth asking first, worked out from the schema: how a table moves over time,
 * how it splits, and who has most of it. Each one names real tables and columns, so each
 * can be answered.
 */
export function starterQuestions(manifest: Manifest, limit = 4): string[] {
  const models = new Map(manifest.models.map((m) => [m.name, m]));
  const dated = (m: ManifestModel) => m.columns.some((c) => DATE.test(c.type));
  const links = (m: ManifestModel) => m.columns.filter((c) => c.references).length;
  // Tables of events (dated, pointing at others) hold the interesting questions.
  const ranked = [...manifest.models].sort((a, b) => score(b) - score(a));
  function score(m: ManifestModel): number {
    return (dated(m) ? 4 : 0) + Math.min(links(m), 2) + ((m.rowEstimate ?? 0) > 0 ? 1 : 0);
  }

  const overTime = ranked.filter(dated).slice(0, 1).map((m) => `How many ${words(m.name)} are there each month?`);
  const splits = ranked.flatMap((m) => m.columns.filter(isCategory).map((c) => `How do ${words(m.name)} split by ${words(c.name)}?`));
  const leaders = ranked.flatMap((m) =>
    m.columns.flatMap((c) => {
      const parent = c.references && models.get(c.references.slice(0, c.references.lastIndexOf('.')));
      return parent && parent.columns.some((p) => LABEL.test(p.name)) ? [`Which ${words(parent.name)} have the most ${words(m.name)}?`] : [];
    }),
  );

  // One of each kind before a second of any.
  const picked: string[] = [];
  for (let i = 0; picked.length < limit && i < manifest.models.length * 4; i++) {
    for (const list of [overTime, leaders, splits]) if (list[i] && picked.length < limit && !picked.includes(list[i])) picked.push(list[i]);
  }
  return picked;
}

function isCategory(c: ManifestColumn): boolean {
  return !c.primaryKey && !c.references && (c.values?.length ?? 0) >= MIN_VALUES;
}
