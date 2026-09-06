import { readdir, readFile } from 'node:fs/promises';

export function latencySummary(values: readonly number[]) {
  const sorted = values.filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const quantile = (p: number) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]! : null;
  return { count: sorted.length, min: sorted[0] ?? null, median: quantile(0.5), p95: quantile(0.95), max: sorted.at(-1) ?? null };
}

export interface ProcessStat {
  pid: number;
  parentPid: number;
  cpuTicks: number;
  startTicks: number;
  rssPages: number;
}

export function parseProcessStat(text: string): ProcessStat | null {
  const end = text.lastIndexOf(')');
  if (end < 0) return null;
  const values = text.slice(end + 2).trim().split(/\s+/);
  const stat = { pid: Number(text.slice(0, text.indexOf(' '))), parentPid: Number(values[1]),
    cpuTicks: Number(values[11]) + Number(values[12]), startTicks: Number(values[19]), rssPages: Number(values[21]) };
  return Object.values(stat).every(value => Number.isFinite(value) && value >= 0) ? stat : null;
}

export function descendantStats(stats: readonly ProcessStat[], rootPid: number): ProcessStat[] {
  const ids = new Set([rootPid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const stat of stats) if (ids.has(stat.parentPid) && !ids.has(stat.pid)) {
      ids.add(stat.pid);
      changed = true;
    }
  }
  return stats.filter(stat => ids.has(stat.pid));
}

export function createProcessTreeSampler(rootPid: number) {
  const getconf = (name: string) => {
    const result = Bun.spawnSync(['getconf', name]);
    const value = Number(result.stdout.toString().trim());
    if (result.exitCode !== 0 || !Number.isFinite(value) || value <= 0) throw new Error(`Cannot read ${name}`);
    return value;
  };
  if (process.platform !== 'linux') throw new Error('Classroom resource sampling requires Linux /proc.');
  const pageBytes = getconf('PAGESIZE');
  const ticksPerSecond = getconf('CLK_TCK');
  let previousTime: number | null = null;
  const previousTicks = new Map<string, number>();
  return async () => {
    const started = performance.now();
    const entries = await readdir('/proc');
    const stats = (await Promise.all(entries.filter(entry => /^\d+$/.test(entry)).map(async entry => {
      // Short-lived children can exit while /proc is being read.
      const text = await readFile(`/proc/${entry}/stat`, 'utf8').catch(() => null);
      return text === null ? null : parseProcessStat(text);
    }))).filter((stat): stat is ProcessStat => stat !== null);
    const descendants = descendantStats(stats, rootPid);
    if (!descendants.some(stat => stat.pid === rootPid)) throw new Error('Backend exited during resource sampling');
    let deltaTicks = 0;
    for (const stat of descendants) {
      const key = `${stat.pid}:${stat.startTicks}`;
      const previous = previousTicks.get(key);
      deltaTicks += previous === undefined ? (previousTime === null ? 0 : stat.cpuTicks) : Math.max(0, stat.cpuTicks - previous);
      previousTicks.set(key, stat.cpuTicks);
    }
    const now = performance.now();
    const cpuCores = previousTime === null ? null : (deltaTicks / ticksPerSecond) / ((now - previousTime) / 1000);
    previousTime = now;
    const meminfo = await readFile('/proc/meminfo', 'utf8');
    const availableKb = Number(/^MemAvailable:\s+(\d+)/m.exec(meminfo)?.[1]);
    return {
      processCount: descendants.length,
      // RSS sums count shared pages more than once; this is not physical-memory/PSS usage.
      treeRssMiB: descendants.reduce((sum, stat) => sum + stat.rssPages * pageBytes, 0) / 1048576,
      cpuCores,
      hostAvailableMiB: Number.isFinite(availableKb) ? availableKb / 1024 : null,
      samplingMs: performance.now() - started,
    };
  };
}
