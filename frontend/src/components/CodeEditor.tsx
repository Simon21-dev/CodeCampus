import Editor from "@monaco-editor/react";
import "../lib/monaco";
import { Spinner } from "./ui";

const MONACO_LANG: Record<string, string> = { c: "c", cpp: "cpp", java: "java", javascript: "javascript", typescript: "typescript", python: "python" };

export default function CodeEditor({ language, value, onChange, height = "100%", readOnly = false }: {
  language: string; value: string; onChange?: (v: string) => void; height?: string | number; readOnly?: boolean;
}) {
  return (
    <Editor
      height={height}
      language={MONACO_LANG[language] ?? "plaintext"}
      theme="codecampus"
      value={value}
      onChange={(v) => onChange?.(v ?? "")}
      loading={<div className="flex items-center gap-2 text-sm text-muted"><Spinner /> Loading editor…</div>}
      options={{
        readOnly, minimap: { enabled: false }, fontSize: 14, fontFamily: "'JetBrains Mono', Consolas, monospace",
        padding: { top: 14 }, scrollBeyondLastLine: false, automaticLayout: true, tabSize: 4,
        renderLineHighlight: "all", wordWrap: "off", overviewRulerBorder: false, smoothScrolling: true,
      }}
    />
  );
}
