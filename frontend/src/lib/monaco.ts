/**
 * Bundle Monaco locally instead of loading it from a CDN, so the editor works on
 * offline/firewalled college networks.
 */
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import TsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};
loader.config({ monaco });

monaco.editor.defineTheme("codecampus", {
  base: "vs-dark",
  inherit: true,
  rules: [{ token: "comment", foreground: "6b7390", fontStyle: "italic" }],
  colors: {
    "editor.background": "#0d1018",
    "editor.lineHighlightBackground": "#151927",
    "editorLineNumber.foreground": "#3b4259",
    "editorLineNumber.activeForeground": "#9b82ff",
    "editor.selectionBackground": "#7355e855",
    "editorCursor.foreground": "#9b82ff",
  },
});
// Students write whole programs; TS "unused"/"cannot find module" squiggles are noise here.
monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true });
monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true });
