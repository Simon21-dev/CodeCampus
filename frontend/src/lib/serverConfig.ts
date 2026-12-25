import { useEffect, useState } from "react";
import { get } from "./api";

export interface ServerConfig { passwordReset: boolean; sso: { label: string } | null; ai: boolean }
let cached: Promise<ServerConfig> | null = null;

/** Optional features this server has switched on; null until known. */
export function useServerConfig() {
  const [config, setConfig] = useState<ServerConfig | null>(null);
  useEffect(() => {
    cached ??= get<ServerConfig>("/auth/config").catch((e) => { cached = null; throw e; });
    cached.then(setConfig).catch(() => undefined);
  }, []);
  return config;
}
