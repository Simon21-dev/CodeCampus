import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Renders problem statements. Raw HTML is not rendered (react-markdown default), so content is XSS-safe. */
export default function Markdown({ children }: { children: string }) {
  return <div className="prose-cc text-sm leading-relaxed"><ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown></div>;
}
