import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ExamProvider } from "./context/ExamContext";
import Layout from "./components/Layout";
import { RequireAdmin, RequireAuth } from "./components/Guards";
import { Loading } from "./components/ui";
import { AdminLoginPage, ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from "./pages/AuthPages";

// Code-split heavier pages (editor, charts) so the login screen loads instantly.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Problems = lazy(() => import("./pages/Problems"));
const ProblemPage = lazy(() => import("./pages/ProblemPage"));
const Contests = lazy(() => import("./pages/Contests"));
const ContestPage = lazy(() => import("./pages/ContestPage"));
const ContestProblemPage = lazy(() => import("./pages/ContestProblemPage"));
const Leaderboard = lazy(() => import("./pages/Leaderboard"));
const Workspace = lazy(() => import("./pages/Workspace"));
const Submissions = lazy(() => import("./pages/Submissions"));
const Profile = lazy(() => import("./pages/Profile"));
const AdminAnalytics = lazy(() => import("./pages/admin/AdminAnalytics"));
const AdminProblems = lazy(() => import("./pages/admin/AdminProblems"));
const ProblemEditor = lazy(() => import("./pages/admin/ProblemEditor"));
const AdminContests = lazy(() => import("./pages/admin/AdminContests"));
const ContestEditor = lazy(() => import("./pages/admin/ContestEditor"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers"));
const AdminSubmissions = lazy(() => import("./pages/admin/AdminSubmissions"));
const AdminLogins = lazy(() => import("./pages/admin/AdminLogins"));
const ExamMonitor = lazy(() => import("./pages/admin/ExamMonitor"));
const Similarity = lazy(() => import("./pages/admin/Similarity"));
const PhonePage = lazy(() => import("./pages/PhonePage"));

function GuestOnly({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user ? <Navigate to={user.role === "ADMIN" ? "/admin" : "/"} replace /> : children;
}

/** The student dashboard belongs to the student portal; faculty land on their analytics. */
function StudentHome() {
  const { user } = useAuth();
  if (user?.role === "ADMIN") return <Navigate to="/admin" replace />;
  return <Dashboard />;
}

const shell = (el: JSX.Element, guard: "auth" | "admin" | "public" = "auth") => {
  const page = <Layout><Suspense fallback={<Loading />}>{el}</Suspense></Layout>;
  return guard === "admin" ? <RequireAdmin>{page}</RequireAdmin> : guard === "auth" ? <RequireAuth>{page}</RequireAuth> : page;
};

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ExamProvider>
        <Routes>
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/signup" element={<GuestOnly><SignupPage /></GuestOnly>} />
          <Route path="/admin/login" element={<GuestOnly><AdminLoginPage /></GuestOnly>} />

          <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/phone" element={<Suspense fallback={<Loading />}><PhonePage /></Suspense>} />

          <Route path="/" element={shell(<StudentHome />)} />
          <Route path="/problems" element={shell(<Problems />, "public")} />
          <Route path="/problems/:slug" element={shell(<ProblemPage />, "public")} />
          <Route path="/contests" element={shell(<Contests />, "public")} />
          <Route path="/contests/:id" element={shell(<ContestPage />, "public")} />
          <Route path="/contests/:id/problems/:slug" element={shell(<ContestProblemPage />)} />
          <Route path="/leaderboard" element={shell(<Leaderboard />, "public")} />
          <Route path="/workspace" element={shell(<Workspace />)} />
          <Route path="/submissions" element={shell(<Submissions />)} />
          <Route path="/profile" element={shell(<Profile />)} />

          <Route path="/admin" element={shell(<AdminAnalytics />, "admin")} />
          <Route path="/admin/problems" element={shell(<AdminProblems />, "admin")} />
          <Route path="/admin/problems/new" element={shell(<ProblemEditor />, "admin")} />
          <Route path="/admin/problems/:id/edit" element={shell(<ProblemEditor />, "admin")} />
          <Route path="/admin/contests" element={shell(<AdminContests />, "admin")} />
          <Route path="/admin/contests/new" element={shell(<ContestEditor />, "admin")} />
          <Route path="/admin/contests/:id/edit" element={shell(<ContestEditor />, "admin")} />
          <Route path="/admin/contests/:id/monitor" element={shell(<ExamMonitor />, "admin")} />
          <Route path="/admin/contests/:id/similarity" element={shell(<Similarity />, "admin")} />
          <Route path="/admin/logins" element={shell(<AdminLogins />, "admin")} />
          <Route path="/admin/users" element={shell(<AdminUsers />, "admin")} />
          <Route path="/admin/submissions" element={shell(<AdminSubmissions />, "admin")} />

          <Route path="*" element={<Layout><div className="py-24 text-center"><h1 className="font-display text-5xl font-bold">404</h1><p className="mt-2 text-muted">This page does not exist.</p><Link to="/" className="btn-primary mt-6">Go home</Link></div></Layout>} />
        </Routes>
        </ExamProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
