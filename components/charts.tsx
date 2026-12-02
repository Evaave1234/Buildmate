"use client";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { money, moneyShort } from "@/lib/format";
import { useI18n } from "./I18nProvider";

const tooltipStyle = { borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12 };
const PALETTE = ["#d9771e", "#2f6f9f", "#3f8f6b", "#8a5cc2", "#c2493d", "#c49a1b", "#4f9fb5", "#7a8696"];

export function MonthlySpendChart({ data }: { data: { month: string; amount: number }[] }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef0f3" />
        <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
        <YAxis tickFormatter={(v) => moneyShort(v)} tickLine={false} axisLine={false} fontSize={11} width={70} />
        <Tooltip formatter={(v) => money(Number(v))} contentStyle={tooltipStyle} cursor={{ fill: "#f5f6f8" }} />
        <Bar isAnimationActive={false} dataKey="amount" name={t("Spend (incl. GST)")} fill="#d9771e" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CategoryChart({ data }: { data: { name: string; amount: number }[] }) {
  const { t } = useI18n();
  const rows = data.slice(0, 8).map((r) => ({ ...r, name: t(r.name) }));
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, rows.length * 34)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" width={140} tickLine={false} axisLine={false} fontSize={12} />
        <Tooltip formatter={(v) => money(Number(v))} contentStyle={tooltipStyle} cursor={{ fill: "#f5f6f8" }} />
        <Bar isAnimationActive={false} dataKey="amount" name={t("Spend (incl. GST)")} radius={[0, 4, 4, 0]}>
          {rows.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function BudgetChart({ data }: { data: { name: string; budget: number; spent: number }[] }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef0f3" />
        <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} interval={0}
          tickFormatter={(v: string) => (v.length > 14 ? v.slice(0, 13) + "…" : v)} />
        <YAxis tickFormatter={(v) => moneyShort(v)} tickLine={false} axisLine={false} fontSize={11} width={70} />
        <Tooltip formatter={(v) => money(Number(v))} contentStyle={tooltipStyle} cursor={{ fill: "#f5f6f8" }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar isAnimationActive={false} dataKey="budget" name={t("Budget")} fill="#cfd6df" radius={[4, 4, 0, 0]} />
        <Bar isAnimationActive={false} dataKey="spent" name={t("Spent (incl. GST)")} fill="#d9771e" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
