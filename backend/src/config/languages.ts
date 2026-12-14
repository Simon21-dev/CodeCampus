/** Languages the judge supports. Keep ids in sync with worker/src/languages.ts. */
export const LANGUAGES = [
  { id: "c", label: "C (GCC 13, C17)", monaco: "c" },
  { id: "cpp", label: "C++ (G++ 13, C++17)", monaco: "cpp" },
  { id: "java", label: "Java (OpenJDK 21)", monaco: "java" },
  { id: "javascript", label: "JavaScript (Node.js)", monaco: "javascript" },
  { id: "typescript", label: "TypeScript (tsc 5)", monaco: "typescript" },
  { id: "python", label: "Python 3", monaco: "python" },
] as const;

export type LanguageId = (typeof LANGUAGES)[number]["id"];
export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id) as [LanguageId, ...LanguageId[]];

/** Default starter code: stdin → stdout programs. */
export const DEFAULT_STARTER: Record<LanguageId, string> = {
  c: `#include <stdio.h>

int main(void) {
    // Read input from stdin and print the answer to stdout
    int a, b;
    if (scanf("%d %d", &a, &b) != 2) return 0;
    printf("%d\\n", a + b);
    return 0;
}
`,
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // Read input from stdin and print the answer to stdout
    long long a, b;
    cin >> a >> b;
    cout << a + b << "\\n";
    return 0;
}
`,
  java: `import java.io.*;
import java.util.*;

// The class must be named Main
public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st = new StringTokenizer(br.readLine());
        long a = Long.parseLong(st.nextToken());
        long b = Long.parseLong(st.nextToken());
        System.out.println(a + b);
    }
}
`,
  javascript: `const input = require("fs").readFileSync(0, "utf8").trim().split(/\\s+/);
// Read input from stdin and print the answer to stdout
const [a, b] = input.map(Number);
console.log(a + b);
`,
  typescript: `import * as fs from "fs";

const input: string[] = fs.readFileSync(0, "utf8").trim().split(/\\s+/);
// Read input from stdin and print the answer to stdout
const [a, b] = input.map(Number);
console.log(a + b);
`,
  python: `import sys

def main() -> None:
    data = sys.stdin.read().split()
    # Read input from stdin and print the answer to stdout
    a, b = int(data[0]), int(data[1])
    print(a + b)

if __name__ == "__main__":
    main()
`,
};
