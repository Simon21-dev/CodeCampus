import clsx from "clsx";
import {
  BarChart3, Braces, Code2, FileCode2, LayoutDashboard, LogOut, Menu, ShieldCheck, Trophy, UserRound, Users, X, LogIn, ListChecks, Swords,
} from "lucide-react";
import { ReactNode, useState } from "react";
import { Navigate, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ExamBar, useExam } from "../context/ExamContext";
import { errorMessage } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Avatar, Notice } from "./ui";

const studentNav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/problems", label: "Problems", icon: Braces },
  { to: "/contests", label: "Contests", icon: Swords },
  { to: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { to: "/workspace", label: "Workspace", icon: Code2 },
  { to: "/submissions", label: "My Submissions", icon: ListChecks },
];
const facultyPreviewNav = studentNav.filter((n) => ["/problems", "/contests", "/leaderboard", "/workspace"].includes(n.to));
const adminNav = [
  { to: "/admin", label: "Analytics", icon: BarChart3, end: true },
  { to: "/admin/problems", label: "Problem Bank", icon: FileCode2 },
  { to: "/admin/contests", label: "Contests", icon: Trophy },
  { to: "/admin/submissions", label: "Submissions", icon: ListChecks },
  { to: "/admin/users", label: "Users", icon: Users },
  { to: "/admin/logins", label: "Login History", icon: LogIn },
];

function NavItem({ to, label, icon: Icon, end, onClick }: { to: string; label: string; icon: typeof Code2; end?: boolean; onClick?: () => void }) {
  return (
    <NavLink to={to} end={end} onClick={onClick}
      className={({ isActive }) => clsx(
        "flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-semibold transition",
        isActive ? "bg-gradient-to-r from-[#34275d80] to-[#251e403d] text-[#c3b4ff] shadow-[inset_2px_0_#9c83ff]" : "text-[#929bb0] hover:bg-[#171c2a] hover:text-ink",
      )}>
      <Icon className="h-[17px] w-[17px]" /> {label}
    </NavLink>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const close = () => setOpen(false);
  const { exam, elsewhere, finish } = useExam();
  const { pathname } = useLocation();

  // During an exam there is only the exam: no menu, no other pages.
  if (exam) {
    const home = `/contests/${exam.contestId}`;
    if (!pathname.startsWith(home)) return <Navigate to={home} replace />;
    const end = () => {
      if (confirm("Finish the exam? You cannot open it again.")) finish().then(() => navigate(home)).catch((e) => alert(errorMessage(e)));
    };
    return <div className="min-h-full"><ExamBar onFinish={end} /><main className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6">{children}</main></div>;
  }

  return (
    <div className="min-h-full">
      <aside className={clsx(
        "fixed inset-y-0 left-0 z-30 flex w-[244px] flex-col border-r border-[#1c2230] bg-[#0d1018] px-4 pb-4 pt-6 transition-transform lg:translate-x-0",
        open ? "translate-x-0" : "-translate-x-full",
      )}>
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-[11px] bg-gradient-to-br from-brand to-[#6545d7] font-mono text-sm font-bold text-white shadow-[0_7px_22px_#7656e54a]">&gt;_</div>
          <div className="leading-tight">
            <div className="font-display text-lg font-bold tracking-tight">Code<span className="text-[#a68fff]">Campus</span></div>
            <div className="text-[8px] font-semibold tracking-[1.8px] text-[#66708a]">ASSESSMENT · ANALYTICS</div>
          </div>
          <button className="ml-auto lg:hidden" onClick={close}><X className="h-5 w-5 text-muted" /></button>
        </div>

        {user?.role === "ADMIN" ? (
          <>
            {/* Faculty portal: management first, plus a read-only view of what students see. */}
            <div className="flex items-center gap-1.5 px-3 pb-2 text-[10px] font-bold tracking-[1.5px] text-[#606a82]"><ShieldCheck className="h-3 w-3" /> FACULTY PORTAL</div>
            <nav className="grid gap-1">{adminNav.map((n) => <NavItem key={n.to} {...n} onClick={close} />)}</nav>
            <div className="mt-6 px-3 pb-2 text-[10px] font-bold tracking-[1.5px] text-[#606a82]">STUDENT VIEW</div>
            <nav className="grid gap-1">{facultyPreviewNav.map((n) => <NavItem key={n.to} {...n} onClick={close} />)}</nav>
          </>
        ) : (
          <>
            <div className="px-3 pb-2 text-[10px] font-bold tracking-[1.5px] text-[#606a82]">PRACTICE</div>
            <nav className="grid gap-1">{studentNav.map((n) => <NavItem key={n.to} {...n} onClick={close} />)}</nav>
          </>
        )}

        <div className="mt-auto border-t border-[#202535] pt-4">
          {user ? (
            <div className="flex items-center gap-2.5 px-1">
              <Avatar name={user.name} size={34} />
              <button className="min-w-0 flex-1 text-left" onClick={() => { navigate("/profile"); close(); }}>
                <div className="truncate text-xs font-semibold">{user.name}</div>
                <div className="truncate text-[10px] text-muted">{user.role === "ADMIN" ? "Faculty" : user.rollNumber || user.email}</div>
              </button>
              <button title="Profile" className="rounded-md p-1.5 text-muted hover:bg-panel2 hover:text-ink" onClick={() => { navigate("/profile"); close(); }}><UserRound className="h-4 w-4" /></button>
              <button title="Log out" className="rounded-md p-1.5 text-muted hover:bg-panel2 hover:text-bad" onClick={() => { const to = user.role === "ADMIN" ? "/admin/login" : "/login"; logout().then(() => navigate(to)); }}><LogOut className="h-4 w-4" /></button>
            </div>
          ) : (
            <button className="btn-primary w-full" onClick={() => navigate("/login")}>Sign in</button>
          )}
        </div>
      </aside>

      {open && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={close} />}

      <div className="lg:pl-[244px]">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <span className="font-display font-bold">CodeCampus</span>
        </header>
        <main className="mx-auto max-w-[1400px] px-4 py-7 sm:px-8">{elsewhere && <div className="mb-4"><Notice tone="warn">You are in an exam on another device. Problems, notes and discussion are closed here until you finish it.</Notice></div>}{children}</main>
      </div>
    </div>
  );
}
