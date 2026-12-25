/*
 * keylock.exe <parent-pid>
 *
 * Blocks the Windows shortcuts that switch or close programs, and brings the exam window back if
 * something else still takes the foreground. Runs as its own small process so that a busy page can
 * never delay the keyboard. It ends, and the keyboard is normal again, as soon as the parent
 * process ends for any reason, so a crash cannot leave the computer locked.
 *
 * Prints one line per event: "READY", "KEY Alt+Tab", "FOCUS chrome.exe".
 * Ctrl+Alt+Del is handled by Windows itself and cannot be blocked by any program.
 */
#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static DWORD parent;
static HWND exam;

static void say(const char *kind, const char *text) {
  printf("%s %s\n", kind, text);
  fflush(stdout);
}

static int down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }

/* Name of the blocked shortcut, or NULL to let the key through. */
static const char *blocked(const KBDLLHOOKSTRUCT *k) {
  int alt = (k->flags & LLKHF_ALTDOWN) || down(VK_MENU);
  int ctrl = down(VK_CONTROL), shift = down(VK_SHIFT);
  switch (k->vkCode) {
    case VK_LWIN: case VK_RWIN: return "Windows key";
    case VK_APPS: return "Menu key";
    case VK_SNAPSHOT: return "Print Screen";
    case VK_SLEEP: return "Sleep key";
    case VK_LAUNCH_APP1: case VK_LAUNCH_APP2: case VK_LAUNCH_MAIL: case VK_LAUNCH_MEDIA_SELECT:
    case VK_BROWSER_HOME: case VK_BROWSER_SEARCH: return "Launch key";
    case VK_TAB: return alt ? "Alt+Tab" : NULL;
    case VK_F4: return alt ? "Alt+F4" : NULL;
    case VK_SPACE: return alt ? "Alt+Space" : NULL;
    case VK_ESCAPE:
      if (ctrl && shift) return "Ctrl+Shift+Esc";
      return alt ? "Alt+Esc" : ctrl ? "Ctrl+Esc" : NULL;
  }
  /* The Windows key itself is swallowed, but one held down before the lock would still combine. */
  if (down(VK_LWIN) || down(VK_RWIN)) return "Windows shortcut";
  return NULL;
}

static LRESULT CALLBACK on_key(int code, WPARAM w, LPARAM l) {
  if (code == HC_ACTION) {
    const char *name = blocked((const KBDLLHOOKSTRUCT *)l);
    if (name) {
      if (w == WM_KEYDOWN || w == WM_SYSKEYDOWN) say("KEY", name);
      return 1;
    }
  }
  return CallNextHookEx(NULL, code, w, l);
}

static BOOL CALLBACK find_exam(HWND h, LPARAM unused) {
  DWORD pid;
  (void)unused;
  GetWindowThreadProcessId(h, &pid);
  if (pid == parent && IsWindowVisible(h) && GetWindow(h, GW_OWNER) == NULL && GetWindowTextLengthA(h) > 0) {
    exam = h;
    return FALSE;
  }
  return TRUE;
}

static void bring_back(HWND thief) {
  DWORD other = GetWindowThreadProcessId(thief, NULL), me = GetCurrentThreadId();
  exam = NULL;
  EnumWindows(find_exam, 0);
  if (!exam) return;
  /* Windows only lets the thread that owns the foreground give it away, so join it for a moment. */
  AttachThreadInput(me, other, TRUE);
  ShowWindow(exam, SW_SHOW);
  BringWindowToTop(exam);
  SetForegroundWindow(exam);
  AttachThreadInput(me, other, FALSE);
}

static void check_foreground(void) {
  static HWND reported;
  char path[MAX_PATH] = "", *name;
  DWORD pid = 0, size = MAX_PATH;
  HANDLE p;
  HWND h = GetForegroundWindow();
  if (!h) return;
  GetWindowThreadProcessId(h, &pid);
  if (pid == parent || pid == GetCurrentProcessId()) { reported = NULL; return; }
  if (h != reported) {
    p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (p) { QueryFullProcessImageNameA(p, 0, path, &size); CloseHandle(p); }
    name = strrchr(path, '\\');
    say("FOCUS", name ? name + 1 : "another program");
    reported = h;
  }
  bring_back(h);
}

int main(int argc, char **argv) {
  HANDLE process;
  HHOOK hook;
  MSG msg;
  parent = argc > 1 ? strtoul(argv[1], NULL, 10) : 0;
  process = OpenProcess(SYNCHRONIZE, FALSE, parent);
  if (!process) { say("ERROR", "parent process not found"); return 2; }
  hook = SetWindowsHookExA(WH_KEYBOARD_LL, on_key, GetModuleHandleA(NULL), 0);
  if (!hook) { say("ERROR", "keyboard hook refused"); return 3; }
  say("READY", "");
  for (;;) {
    DWORD r = MsgWaitForMultipleObjects(1, &process, FALSE, 250, QS_ALLINPUT);
    if (r == WAIT_OBJECT_0 || r == WAIT_FAILED) break;
    while (PeekMessageA(&msg, NULL, 0, 0, PM_REMOVE)) {
      if (msg.message == WM_QUIT) goto done;
      DispatchMessageA(&msg);
    }
    check_foreground();
  }
done:
  UnhookWindowsHookEx(hook);
  return 0;
}
