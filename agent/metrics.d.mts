export type GpuSample = {
  gpu_index: number;
  name: string;
  temp: number | null;
  util: number | null;
  mem_util: number | null;
  mem_used: number | null;
  mem_total: number | null;
  power: number | null;
  power_limit: number | null;
  sm_clock: number | null;
};

export type SystemSample = {
  cpu_util: number | null;
  cpu_temp: number | null;
  mem_used: number;
  mem_total: number;
  swap_used: number;
  swap_total: number;
  disk_used: number;
  disk_total: number;
  load1: number;
  load5: number;
  load15: number;
  net_rx: number | null;
  net_tx: number | null;
};

export type GpuProcess = { pid: number; name: string; used_memory: number | null };

export type Sample = {
  cpus: number;
  system: SystemSample;
  gpus: GpuSample[];
  processes: GpuProcess[];
};

export function collect(): Promise<Sample>;
