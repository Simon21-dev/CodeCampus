#!/bin/bash
# CodeCampus in-container runner.
#
# Usage: cc-run <language> <time_limit_seconds> <test_count> <java_heap_mb> [java_main_class]
#
# Layout of /box (bind-mounted by the worker, one directory per job):
#   main.c | main.cpp | <Class>.java | main.js | main.ts | main.py - student source
#   in/1.txt .. in/N.txt                                          - test inputs only
# Produced by this script:
#   compile.log, compile.status                                   - compiler output / exit code
#   out/<i>.out  out/<i>.err  out/<i>.meta ("exit time_ms mem_kb")
#
# Expected outputs are NEVER mounted into the container: comparison happens in
# the worker, so student code cannot read hidden answers.

LANGUAGE="$1"
TL="$2"
N="$3"
HEAP_MB="${4:-256}"
MAIN_CLASS="${5:-Main}"

cd /box || exit 90
mkdir -p out build

# Cap any single file the program writes (stdout redirect included) at 8 MB.
ulimit -f 8192 2>/dev/null
# Generous stack for recursive solutions (ignored if the hard limit is lower).
ulimit -s 262144 2>/dev/null || ulimit -s unlimited 2>/dev/null

compile() {
  case "$LANGUAGE" in
    c)          gcc -O2 -std=gnu17 -pipe -o build/prog main.c -lm ;;
    cpp)        g++ -O2 -std=gnu++17 -pipe -o build/prog main.cpp ;;
    java)       javac -J-Xmx384m -encoding UTF-8 -d build ./*.java ;;
    typescript) tsc --outDir build --target es2022 --module commonjs \
                    --typeRoots /usr/local/lib/node_modules/@types --types node \
                    --skipLibCheck --pretty false --noEmitOnError main.ts ;;
    javascript) node --check main.js ;;
    python)     python3 -c "import ast,sys; ast.parse(open('main.py').read(), 'main.py')" ;;
    *)          echo "Unsupported language: $LANGUAGE"; return 2 ;;
  esac
}

run_cmd() {
  case "$LANGUAGE" in
    c|cpp)      echo "./build/prog" ;;
    java)       echo "java -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:-UsePerfData -Xss64m -Xmx${HEAP_MB}m -cp build ${MAIN_CLASS}" ;;
    javascript) echo "node main.js" ;;
    typescript) echo "node build/main.js" ;;
    python)     echo "python3 -B main.py" ;;
  esac
}

timeout -s KILL 30 bash -c "$(declare -f compile); LANGUAGE=$LANGUAGE; compile" > compile.log 2>&1
CSTATUS=$?
echo "$CSTATUS" > compile.status
if [ "$CSTATUS" -ne 0 ]; then
  exit 0
fi

CMD="$(run_cmd)"
for ((i = 1; i <= N; i++)); do
  start=$(date +%s%N)
  /usr/bin/time -f "%M" -o "out/$i.mem" \
    timeout -s KILL "$TL" $CMD < "in/$i.txt" > "out/$i.out" 2> "out/$i.err"
  code=$?
  end=$(date +%s%N)
  elapsed=$(( (end - start) / 1000000 ))
  mem=$(tail -n 1 "out/$i.mem" 2>/dev/null | tr -dc '0-9')
  echo "$code $elapsed ${mem:-0}" > "out/$i.meta"
  rm -f "out/$i.mem"
done
exit 0
