import { Lightbulb, ScanSearch } from "lucide-react";
import { useState } from "react";
import { errorMessage, post } from "../lib/api";
import Markdown from "./Markdown";
import { Notice, Spinner } from "./ui";

/** Hints and code review while practising. The server refuses both during any contest. */
export default function AiHelp({ problemId, language, code }: { problemId: string; language: string; code: string }) {
  const [busy, setBusy] = useState<"HINT" | "REVIEW" | null>(null);
  const [answer, setAnswer] = useState<{ kind: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const ask = async (kind: "HINT" | "REVIEW") => {
    setBusy(kind); setError(""); setAnswer(null);
    try { setAnswer(await post("/ai/help", { kind, problemId, language, code })); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <div className="space-y-4 p-5 text-sm">
      <p className="text-muted">Get a nudge in the right direction, or feedback on the code in the editor. Not available during contests.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={!!busy} onClick={() => ask("HINT")}>{busy === "HINT" ? <Spinner /> : <Lightbulb className="h-4 w-4" />} Give me a hint</button>
        <button className="btn-secondary" disabled={!!busy} onClick={() => ask("REVIEW")}>{busy === "REVIEW" ? <Spinner /> : <ScanSearch className="h-4 w-4" />} Review my code</button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {answer && <div className="rounded-lg border border-line bg-[#0d1018] p-4"><div className="eyebrow mb-2">{answer.kind === "HINT" ? "Hint" : "Code review"}</div><Markdown>{answer.text}</Markdown></div>}
      <p className="text-xs text-muted">Written by AI, so it can be wrong. Your code and the problem text are sent to the AI provider; your name is not.</p>
    </div>
  );
}
