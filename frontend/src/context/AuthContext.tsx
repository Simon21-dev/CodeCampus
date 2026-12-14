import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { api, onSessionEnded, post } from "../lib/api";
import { reconnectSocket } from "../lib/socket";
import type { User } from "../lib/types";

export type Portal = "student" | "admin";

export interface SignupInput { name: string; email: string; password: string; rollNumber?: string; batch?: string }

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, portal: Portal) => Promise<User>;
  signup: (input: SignupInput) => Promise<User>;
  completeLogin: (user: User) => void;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
  setUser: (u: User) => void;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setUser(await api<User>("/auth/me"));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => onSessionEnded(() => setUser(null)), []);

  const completeLogin = (u: User) => { setUser(u); reconnectSocket(); };

  const login = async (email: string, password: string, portal: Portal) => {
    const u = await post<User>(`/auth/${portal}/login`, { email, password });
    completeLogin(u);
    return u;
  };

  const signup = async (input: SignupInput) => {
    const u = await post<User>("/auth/signup", input);
    completeLogin(u);
    return u;
  };

  const logout = async () => {
    await post("/auth/logout").catch(() => undefined);
    setUser(null);
    reconnectSocket();
  };

  return <Ctx.Provider value={{ user, loading, login, signup, completeLogin, logout, reload, setUser }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
