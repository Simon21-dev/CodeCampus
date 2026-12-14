import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LANG_LABEL, VERDICT_LABEL } from "../lib/format";
import type { Verdict } from "../lib/types";

const AXIS = { stroke: "#4a5270", fontSize: 11, tickLine: false, axisLine: false } as const;
const TOOLTIP = { contentStyle: { background: "#151927", border: "1px solid #222738", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "#edf0f8" } };
const VERDICT_COLOR: Partial<Record<Verdict, string>> = {
  ACCEPTED: "#5dd6a0", WRONG_ANSWER: "#ff6b81", COMPILATION_ERROR: "#ffb36b", RUNTIME_ERROR: "#e0569b",
  TIME_LIMIT_EXCEEDED: "#f5d76e", MEMORY_LIMIT_EXCEEDED: "#c58bff", INTERNAL_ERROR: "#8991a7", PENDING: "#73a7ff", RUNNING: "#73a7ff",
};
const PALETTE = ["#9b82ff", "#5dd6a0", "#73a7ff", "#ffb36b", "#ff6b81", "#f5d76e"];

export function ActivityChart({ data }: { data: Array<{ date: string; submissions: number; accepted: number }> }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="gSub" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#9b82ff" stopOpacity={0.35} /><stop offset="100%" stopColor="#9b82ff" stopOpacity={0} /></linearGradient>
          <linearGradient id="gAc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5dd6a0" stopOpacity={0.35} /><stop offset="100%" stopColor="#5dd6a0" stopOpacity={0} /></linearGradient>
        </defs>
        <CartesianGrid stroke="#1c2130" vertical={false} />
        <XAxis dataKey="date" {...AXIS} tickFormatter={(d: string) => d.slice(5)} minTickGap={24} />
        <YAxis {...AXIS} allowDecimals={false} />
        <Tooltip {...TOOLTIP} />
        <Area type="monotone" dataKey="submissions" name="Submissions" stroke="#9b82ff" fill="url(#gSub)" strokeWidth={2} />
        <Area type="monotone" dataKey="accepted" name="Accepted" stroke="#5dd6a0" fill="url(#gAc)" strokeWidth={2} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function VerdictPie({ data }: { data: Array<{ verdict: Verdict; count: number }> }) {
  const rows = data.map((d) => ({ name: VERDICT_LABEL[d.verdict], value: d.count, color: VERDICT_COLOR[d.verdict] ?? "#8991a7" }));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie data={rows} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={2} stroke="none">
          {rows.map((r) => <Cell key={r.name} fill={r.color} />)}
        </Pie>
        <Tooltip {...TOOLTIP} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "#8991a7" }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function TopicBars({ data, a, b, aLabel, bLabel }: { data: Array<Record<string, string | number>>; a: string; b: string; aLabel: string; bLabel: string }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(180, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ left: 10, right: 16 }}>
        <CartesianGrid stroke="#1c2130" horizontal={false} />
        <XAxis type="number" {...AXIS} allowDecimals={false} />
        <YAxis type="category" dataKey="topic" {...AXIS} width={120} />
        <Tooltip {...TOOLTIP} cursor={{ fill: "#ffffff08" }} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey={a} name={aLabel} fill="#3b3466" radius={[0, 4, 4, 0]} barSize={12} />
        <Bar dataKey={b} name={bLabel} fill="#9b82ff" radius={[0, 4, 4, 0]} barSize={12} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LanguageBars({ data }: { data: Array<{ language: string; count: number }> }) {
  const rows = data.map((d) => ({ name: LANG_LABEL[d.language] ?? d.language, count: d.count }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={rows} margin={{ left: -20 }}>
        <CartesianGrid stroke="#1c2130" vertical={false} />
        <XAxis dataKey="name" {...AXIS} />
        <YAxis {...AXIS} allowDecimals={false} />
        <Tooltip {...TOOLTIP} cursor={{ fill: "#ffffff08" }} />
        <Bar dataKey="count" name="Submissions" radius={[4, 4, 0, 0]} barSize={28}>
          {rows.map((r, i) => <Cell key={r.name} fill={PALETTE[i % PALETTE.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
