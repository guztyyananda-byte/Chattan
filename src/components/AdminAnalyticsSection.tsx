import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, BarChart3, ChevronDown, ChevronUp, Loader2, MessageSquare, Users } from 'lucide-react';
import type { AdminAnalyticsDTO, AdminAnalyticsRangeDays } from '../utils/adminLogic';

interface AdminAnalyticsSectionProps {
  analytics: AdminAnalyticsDTO | null;
  loading: boolean;
  rangeDays: AdminAnalyticsRangeDays;
  onRangeChange: (days: AdminAnalyticsRangeDays) => void;
  onlineNow: number;
  language: 'id' | 'en';
}

interface CustomTooltipPayloadItem {
  value?: number;
  dataKey?: string;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: CustomTooltipPayloadItem[];
  unit: string;
  accentColor: string;
}

function ChartTooltip({ active, label, payload, unit, accentColor }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const value = Number(payload[0]?.value ?? 0);
  return (
    <div className="rounded-[12px] border border-black/[0.08] dark:border-white/[0.14] bg-white/95 dark:bg-[#1C1C1E]/95 px-3 py-2 shadow-lg backdrop-blur-md">
      <p className="text-[11px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2]">{label}</p>
      <div className="mt-0.5 flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: accentColor }} />
        <span className="text-[13.5px] font-bold tabular-nums text-black dark:text-white">
          {value}
        </span>
        <span className="text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2]">{unit}</span>
      </div>
    </div>
  );
}

const RANGE_OPTIONS: AdminAnalyticsRangeDays[] = [7, 14, 30];

export function AdminAnalyticsSection({
  analytics,
  loading,
  rangeDays,
  onRangeChange,
  onlineNow,
  language,
}: AdminAnalyticsSectionProps) {
  const isEn = language === 'en';
  const [expanded, setExpanded] = useState(true);

  const points = analytics?.points ?? [];
  const xTickInterval = rangeDays === 30 ? 4 : rangeDays === 14 ? 1 : 0;

  return (
    <section className="space-y-2.5" aria-label={isEn ? 'Activity Analytics' : 'Analitik Aktivitas'}>
      {/* Section Header + Range Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-left cursor-pointer group"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[9px] ios-accent-soft ios-accent-text">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-[14px] font-bold text-black dark:text-white">
                {isEn ? 'Activity Analytics' : 'Analitik Aktivitas'}
              </h3>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#8E8E93] group-hover:text-black dark:group-hover:text-white" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#8E8E93] group-hover:text-black dark:group-hover:text-white" />
              )}
            </div>
            <p className="text-[11px] text-[#8E8E93]">
              {isEn
                ? `Daily messages & active users (${rangeDays}d)`
                : `Pesan harian & pengguna aktif (${rangeDays} hari)`}
            </p>
          </div>
        </button>

        {expanded && (
          <div
            className="inline-flex items-center rounded-full bg-[#E5E5EA]/90 dark:bg-[#1C1C1E] p-0.5 border border-black/[0.04] dark:border-white/[0.08]"
            role="group"
            aria-label={isEn ? 'Analytics time range' : 'Rentang waktu analitik'}
          >
            {RANGE_OPTIONS.map((days) => {
              const active = rangeDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => onRangeChange(days)}
                  aria-pressed={active}
                  className={`h-7 rounded-full px-3 text-[11.5px] font-semibold transition-all cursor-pointer tabular-nums ${
                    active
                      ? 'bg-white dark:bg-[#2C2C2E] text-black dark:text-white shadow-xs'
                      : 'text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white'
                  }`}
                >
                  {days}
                  {isEn ? 'D' : 'H'}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {expanded && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Chart 1: Daily Message Activity (AreaChart) */}
          <div className="ios-grouped-card p-3.5 sm:p-4 space-y-3 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-black dark:text-white">
                  <MessageSquare className="h-3.5 w-3.5 text-[#007AFF] shrink-0" />
                  <span className="truncate">
                    {isEn ? 'Daily Message Activity' : 'Aktivitas Pesan Harian'}
                  </span>
                </div>
                <p className="text-[11px] text-[#8E8E93] mt-0.5 tabular-nums">
                  {isEn ? 'Avg' : 'Rata-rata'}{' '}
                  <strong className="text-black dark:text-white">
                    {analytics?.avgMessagesPerDay ?? 0}
                  </strong>
                  /{isEn ? 'day' : 'hari'}
                  {analytics?.peakDate && analytics.peakMessages > 0
                    ? ` · ${isEn ? 'Peak' : 'Puncak'} ${analytics.peakMessages} (${analytics.peakDate})`
                    : ''}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[18px] font-bold leading-none tabular-nums text-[#007AFF]">
                  {analytics?.totalMessagesInRange ?? 0}
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8E8E93] mt-0.5">
                  {isEn ? 'In Range' : 'Periode'}
                </div>
              </div>
            </div>

            <div className="relative h-[190px] w-full min-w-0">
              {loading && !analytics ? (
                <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-[#8E8E93]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isEn ? 'Loading chart...' : 'Memuat grafik...'}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={points} margin={{ top: 8, right: 18, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="adminMsgGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#007AFF" stopOpacity={0.34} />
                        <stop offset="95%" stopColor="#007AFF" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="rgba(142,142,147,0.2)"
                    />
                    <XAxis
                      dataKey="label"
                      interval={xTickInterval}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10.5, fill: '#8E8E93' }}
                      dy={4}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10.5, fill: '#8E8E93' }}
                      domain={[0, (max: number) => Math.max(max + 1, 2)]}
                    />
                    <Tooltip
                      cursor={{ stroke: '#007AFF', strokeWidth: 1, strokeDasharray: '4 4' }}
                      content={
                        <ChartTooltip
                          unit={isEn ? 'messages' : 'pesan'}
                          accentColor="#007AFF"
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="messages"
                      stroke="#007AFF"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#adminMsgGradient)"
                      activeDot={{ r: 5, fill: '#007AFF', stroke: '#fff', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Chart 2: Daily Active Users (BarChart) */}
          <div className="ios-grouped-card p-3.5 sm:p-4 space-y-3 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-black dark:text-white">
                  <Users className="h-3.5 w-3.5 text-[#34C759] shrink-0" />
                  <span className="truncate">
                    {isEn ? 'Daily Active Users' : 'Jumlah Pengguna Aktif'}
                  </span>
                </div>
                <p className="text-[11px] text-[#8E8E93] mt-0.5 flex items-center gap-1 tabular-nums">
                  <Activity className="h-3 w-3 text-[#34C759]" />
                  {isEn ? 'Online now:' : 'Online saat ini:'}{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">{onlineNow}</strong>
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[18px] font-bold leading-none tabular-nums text-[#34C759]">
                  {analytics?.activeUsersInRange ?? 0}
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8E8E93] mt-0.5">
                  {isEn ? 'Unique' : 'Pengguna'}
                </div>
              </div>
            </div>

            <div className="relative h-[190px] w-full min-w-0">
              {loading && !analytics ? (
                <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-[#8E8E93]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isEn ? 'Loading chart...' : 'Memuat grafik...'}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={points} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="rgba(142,142,147,0.2)"
                    />
                    <XAxis
                      dataKey="label"
                      interval={xTickInterval}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10.5, fill: '#8E8E93' }}
                      dy={4}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10.5, fill: '#8E8E93' }}
                      domain={[0, (max: number) => Math.max(max + 1, 2)]}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(52,199,89,0.08)' }}
                      content={
                        <ChartTooltip
                          unit={isEn ? 'active users' : 'pengguna aktif'}
                          accentColor="#34C759"
                        />
                      }
                    />
                    <Bar
                      dataKey="activeUsers"
                      fill="#34C759"
                      radius={[7, 7, 2, 2]}
                      maxBarSize={36}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
