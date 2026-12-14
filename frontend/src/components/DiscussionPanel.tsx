import { CornerUpLeft, Lock, MessageSquare, Pencil, Send, Trash2, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { del, errorMessage, get, patch, post } from "../lib/api";
import { timeAgo } from "../lib/format";
import { getSocket } from "../lib/socket";
import type { ChatMessage } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { Avatar, Badge, Empty, Notice, Spinner } from "./ui";

type Page = { rows: ChatMessage[]; hasMore: boolean; locked: { reason: string; until: string } | null };

/** Realtime per-problem chat. History via REST, new messages pushed over Socket.IO. */
export default function DiscussionPanel({ problemId }: { problemId: string }) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [locked, setLocked] = useState<Page["locked"]>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [error, setError] = useState("");
  const [typing, setTyping] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const lastTypingSent = useRef(0);
  const room = `problem:${problemId}`;

  const scrollDown = () => requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));

  useEffect(() => {
    let alive = true;
    setLoading(true);
    get<Page>(`/discussions/problems/${problemId}/messages?limit=50`)
      .then((p) => { if (!alive) return; setMessages(p.rows); setHasMore(p.hasMore); setLocked(p.locked); scrollDown(); })
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setLoading(false));

    const socket = getSocket();
    const join = () => socket.emit("room:join", room);
    join();
    socket.on("connect", join);
    let typingTimer: ReturnType<typeof setTimeout>;
    const onNew = (m: ChatMessage) => {
      if (m.problemId !== problemId) return;
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      scrollDown();
    };
    const onUpdate = (m: ChatMessage) => setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
    const onTyping = (p: { userId: string }) => {
      if (p.userId === user?.id) return;
      setTyping(true); clearTimeout(typingTimer); typingTimer = setTimeout(() => setTyping(false), 2500);
    };
    socket.on("discussion:new", onNew);
    socket.on("discussion:update", onUpdate);
    socket.on("discussion:typing", onTyping);
    return () => {
      alive = false;
      socket.emit("room:leave", room);
      socket.off("connect", join);
      socket.off("discussion:new", onNew);
      socket.off("discussion:update", onUpdate);
      socket.off("discussion:typing", onTyping);
      clearTimeout(typingTimer);
    };
  }, [problemId, room, user?.id]);

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    const p = await get<Page>(`/discussions/problems/${problemId}/messages?limit=50&before=${encodeURIComponent(first.createdAt)}`);
    setMessages((prev) => [...p.rows, ...prev]);
    setHasMore(p.hasMore);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setError("");
    try {
      if (editing) {
        const m = await patch<ChatMessage>(`/discussions/messages/${editing.id}`, { content: text });
        setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
        setEditing(null);
      } else {
        const m = await post<ChatMessage>(`/discussions/problems/${problemId}/messages`, { content: text, parentId: replyTo?.id });
        setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        setReplyTo(null);
        scrollDown();
      }
      setText("");
    } catch (err) { setError(errorMessage(err)); }
  }

  function onType(v: string) {
    setText(v);
    if (Date.now() - lastTypingSent.current > 1500) { getSocket().emit("discussion:typing", room); lastTypingSent.current = Date.now(); }
  }

  const byId = new Map(messages.map((m) => [m.id, m]));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {loading && <div className="flex justify-center py-6"><Spinner /></div>}
        {hasMore && <button className="btn-ghost mx-auto block text-xs" onClick={loadOlder}>Load older messages</button>}
        {!loading && !messages.length && <Empty icon={MessageSquare} title="No messages yet" hint="Ask a question or share a hint — avoid posting full solutions." />}
        {messages.map((m) => {
          const parent = m.parentId ? byId.get(m.parentId) : null;
          const mine = m.userId === user?.id;
          return (
            <div key={m.id} className="group flex gap-3">
              <Avatar name={m.user.name} size={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs">
                  <b className="text-ink">{m.user.name}</b>
                  {m.user.role === "ADMIN" && <Badge tone="brand">Faculty</Badge>}
                  <span className="text-muted">{timeAgo(m.createdAt)}{m.editedAt && " · edited"}</span>
                  {!m.deletedAt && user && (
                    <span className="ml-auto hidden gap-1 group-hover:flex">
                      {!locked && <button title="Reply" onClick={() => { setReplyTo(m); setEditing(null); }} className="text-muted hover:text-ink"><CornerUpLeft className="h-3.5 w-3.5" /></button>}
                      {mine && <button title="Edit" onClick={() => { setEditing(m); setReplyTo(null); setText(m.content); }} className="text-muted hover:text-ink"><Pencil className="h-3.5 w-3.5" /></button>}
                      {(mine || user.role === "ADMIN") && <button title="Delete" onClick={() => del(`/discussions/messages/${m.id}`).catch((e) => setError(errorMessage(e)))} className="text-muted hover:text-bad"><Trash2 className="h-3.5 w-3.5" /></button>}
                    </span>
                  )}
                </div>
                {parent && <div className="mt-1 truncate border-l-2 border-brand/40 pl-2 text-xs text-muted">↪ {parent.user.name}: {parent.deletedAt ? "deleted message" : parent.content}</div>}
                <p className={`mt-1 whitespace-pre-wrap break-words text-sm ${m.deletedAt ? "italic text-muted" : "text-[#c9cee0]"}`}>
                  {m.deletedAt ? "This message was deleted." : m.content}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-line p-3">
        {typing && <div className="mb-1 text-xs text-muted">Someone is typing…</div>}
        {error && <div className="mb-2"><Notice tone="bad">{error}</Notice></div>}
        {locked ? (
          <div className="flex items-center gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2.5 text-sm text-warn"><Lock className="h-4 w-4" /> {locked.reason}. It reopens when the contest ends.</div>
        ) : !user ? (
          <div className="text-center text-sm text-muted">Sign in to join the discussion.</div>
        ) : (
          <form onSubmit={send} className="space-y-2">
            {(replyTo || editing) && (
              <div className="flex items-center justify-between rounded-md bg-panel2 px-2 py-1 text-xs text-muted">
                <span className="truncate">{editing ? "Editing your message" : `Replying to ${replyTo!.user.name}`}</span>
                <button type="button" onClick={() => { setReplyTo(null); setEditing(null); setText(""); }}><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
            <div className="flex gap-2">
              <textarea className="input min-h-[42px] resize-none" rows={1} maxLength={2000} placeholder="Ask about this problem… (Enter to send, Shift+Enter for a new line)"
                value={text} onChange={(e) => onType(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e as unknown as FormEvent); } }} />
              <button className="btn-primary px-3" disabled={!text.trim()} title="Send"><Send className="h-4 w-4" /></button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
