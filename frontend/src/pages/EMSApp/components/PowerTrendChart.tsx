import { useState, useMemo, useRef, useEffect } from 'react';
import { Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, AreaChart, ReferenceLine,ReferenceArea } from 'recharts';
import type { PowerTrendPoint } from '../../../features/dashboard/dashboard.types';
import type { PowerUnit, TimeFormat, DateFormat } from '../../../features/settings/settings.types';
import { formatDateCustom, formatTimeCustom, formatDateTimeCustom, getDateParts, getNextHourInTz } from '../../../features/settings/settings.utils';
import './PowerTrendChart.css';

type PowerTrendField = 'grid' | 'bess' | 'solar' | 'soc';

const POWER_TREND_FIELDS: { key: PowerTrendField; label: string; color: string }[] = [
  { key: 'grid', label: 'Grid Power', color: '#334155' },
  { key: 'bess', label: 'BESS Power', color: '#BFD730' },
  { key: 'solar', label: 'Solar Power', color: '#f59e0b' },
  { key: 'soc', label: 'SOC', color: '#8b5cf6' },
];

export interface PowerTrendChartProps {
  data: PowerTrendPoint[];
  title?: string;
  description?: string;
  domain: [number, number];
  powerUnit?: PowerUnit;
  timeFormat?: TimeFormat;
  dateFormat?: DateFormat;
  timeZone?: string;
  isLive?: boolean;
  isGridLive?: boolean;
  isBessLive?: boolean;
  lastReportedTime?: string | number | null;
  reportingCoverage?: string | null;
}

export interface PowerTrendStatusInfo {
  badgeType: 'live' | 'partial' | 'historical';
  badgeLabel: string;
  subtitle: string;
}

/**
 * Derives independent, signal-specific live/partial/historical status
 * and explanatory subtitle for PowerTrendChart.
 */
export function getPowerTrendStatus(params: {
  isGridLive?: boolean;
  isBessLive?: boolean;
  isLive?: boolean;
  hasData: boolean;
  description?: string;
  lastReportedTime?: string | number | null;
  dateFormat?: DateFormat;
  timeFormat?: TimeFormat;
  timeZone?: string;
}): PowerTrendStatusInfo {
  const {
    isGridLive,
    isBessLive,
    isLive,
    hasData,
    description,
    lastReportedTime,
    dateFormat = 'DD MMM YYYY',
    timeFormat = '12h',
    timeZone,
  } = params;

  if (!hasData) {
    return {
      badgeType: 'historical',
      badgeLabel: 'No data',
      subtitle: 'No telemetry data available for the selected period.',
    };
  }

  // Derive individual series live states (with backward compatible fallback to isLive)
  const gridLive = isGridLive !== undefined ? isGridLive : (isLive ?? false);
  const bessLive = isBessLive !== undefined ? isBessLive : (isLive ?? false);

  if (gridLive && bessLive) {
    return {
      badgeType: 'live',
      badgeLabel: 'Live telemetry',
      subtitle: description || 'Grid and BESS power from live telemetry.',
    };
  }

  if (gridLive && !bessLive) {
    return {
      badgeType: 'partial',
      badgeLabel: 'Partial live telemetry',
      subtitle: 'Grid live telemetry — BESS offline/stale.',
    };
  }

  if (!gridLive && bessLive) {
    return {
      badgeType: 'partial',
      badgeLabel: 'Partial live telemetry',
      subtitle: 'BESS live telemetry — Grid offline/stale.',
    };
  }

  // Both stale or offline
  const formattedTime = lastReportedTime
    ? formatDateTimeCustom(lastReportedTime, dateFormat, timeFormat, false, timeZone)
    : null;

  return {
    badgeType: 'historical',
    badgeLabel: 'Historical telemetry — Live updates unavailable',
    subtitle: formattedTime
      ? `Showing historical records up to ${formattedTime}.`
      : 'Historical telemetry records.',
  };
}

const CustomTooltip = ({
  active,
  payload,
  label,
  isMW = false,
  timeFormat = '12h',
  dateFormat = 'DD MMM YYYY',
  durationHours = 24,
  timeZone,
}: any) => {
  if (active && payload && payload.length) {
    const timeLabel = durationHours <= 26
      ? formatTimeCustom(label, timeFormat, false, timeZone)
      : formatDateTimeCustom(label, dateFormat, timeFormat, false, timeZone);
    const unit = isMW ? 'MW' : 'kW';
    return (
      <div className="bg-white p-3 border border-border-control shadow-lg rounded-lg min-w-[180px]">
        <p className="text-sm font-bold text-brand-dark mb-2 border-b border-border-subtle pb-2">{timeLabel}</p>
        <div className="space-y-1.5">
          {payload.map((entry: any, index: number) => {
            const isSoc = entry.dataKey === 'soc';
            const decimals = isSoc ? 1 : isMW ? 2 : 1;
            const displayVal = entry.value !== null && entry.value !== undefined
              ? `${Number(entry.value).toFixed(decimals)} ${isSoc ? '%' : unit}`
              : '-- (No data)';
            return (
              <div key={index} className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="text-sm font-medium text-text-secondary">{entry.name}</span>
                </div>
                <span className="text-sm font-bold text-brand-dark">
                  {displayVal}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  return null;
};

export const PowerTrendChart = ({
  data,
  title = 'Power Flow',
  description = 'Grid and battery power over the last 24 hours',
  domain,
  powerUnit = 'kW',
  timeFormat = '12h',
  dateFormat = 'DD MMM YYYY',
  timeZone,
  isLive = true,
  isGridLive,
  isBessLive,
  lastReportedTime,
  reportingCoverage,
}: PowerTrendChartProps) => {
  const isMW = powerUnit === 'MW';
  const hasData = useMemo(() => {
    return data.some(pt =>
      (pt.grid !== undefined && pt.grid !== null && Number.isFinite(pt.grid)) ||
      (pt.bess !== undefined && pt.bess !== null && Number.isFinite(pt.bess)) ||
      (pt.solar !== undefined && pt.solar !== null && Number.isFinite(pt.solar)) ||
      (pt.soc !== undefined && pt.soc !== null && Number.isFinite(pt.soc))
    );
  }, [data]);
  const [hoveredLine, setHoveredLine] = useState<string | null>(null);
  const [selectedFields, setSelectedFields] = useState<PowerTrendField[]>(['grid', 'bess', 'solar', 'soc']);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement | null>(null);
  const [zoomDomain, setZoomDomain] = useState<[number, number] | null>(null);
  const [refAreaLeft, setRefAreaLeft] = useState<number | null>(null);
  const [refAreaRight, setRefAreaRight] = useState<number | null>(null);

  useEffect(() => {
    if (!isFilterOpen) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsFilterOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFilterOpen]);

  // Derive effective zoom domain so switching to a non-overlapping date range
  // (e.g. on ReportsPage) clears zoom without resetting on live Dashboard ticks.
  const effectiveZoomDomain: [number, number] | null =
    zoomDomain && zoomDomain[1] > domain[0] && zoomDomain[0] < domain[1]
      ? zoomDomain
      : null;

  const activeDomain: [number, number] = effectiveZoomDomain ?? domain;
  const isZoomed = effectiveZoomDomain !== null;

  const showGrid = selectedFields.includes('grid');
  const showBess = selectedFields.includes('bess');
  const showSolar = selectedFields.includes('solar');
  const showSoc = selectedFields.includes('soc');

  const hasGridOrBess = showGrid || showBess;
  const showSolarOnLeftAxis = showSolar && !hasGridOrBess;
  const showLeftPowerAxis = hasGridOrBess || showSolarOnLeftAxis;
  const allSelected = selectedFields.length === POWER_TREND_FIELDS.length;

  const handleToggleAllFields = () => {
    setSelectedFields(allSelected ? [] : POWER_TREND_FIELDS.map((field) => field.key));
  };

  const handleToggleField = (fieldKey: PowerTrendField) => {
    setSelectedFields((prev) =>
      prev.includes(fieldKey) ? prev.filter((item) => item !== fieldKey) : [...prev, fieldKey]
    );
  };

  const getFilterButtonLabel = () => {
    if (allSelected) return 'All Fields';
    if (selectedFields.length === 0) return 'Select Fields';
    if (selectedFields.length === 1) {
      return POWER_TREND_FIELDS.find((f) => f.key === selectedFields[0])?.label ?? '1 Field';
    }
    return `${selectedFields.length} Fields Selected`;
  };

  const handleChartMouseDown = (e: { activeLabel?: string | number }) => {
    if (e?.activeLabel === undefined) return;
    const ts = Number(e.activeLabel);
    if (!Number.isFinite(ts)) return;
    setRefAreaLeft(ts);
    setRefAreaRight(ts);
  };

  const handleChartMouseMove = (e: { activeLabel?: string | number }) => {
    if (refAreaLeft === null || e?.activeLabel === undefined) return;
    const ts = Number(e.activeLabel);
    if (!Number.isFinite(ts)) return;
    setRefAreaRight(ts);
  };

  const handleChartMouseUp = () => {
    if (refAreaLeft === null || refAreaRight === null) {
      setRefAreaLeft(null);
      setRefAreaRight(null);
      return;
    }

    const left = Math.min(refAreaLeft, refAreaRight);
    const right = Math.max(refAreaLeft, refAreaRight);

    setRefAreaLeft(null);
    setRefAreaRight(null);

    // Ignore accidental single clicks or tiny drags (< 5 minutes)
    const MIN_ZOOM_MS = 5 * 60 * 1000;
    if (right - left < MIN_ZOOM_MS) return;

    setZoomDomain([left, right]);
  };

  const handleResetZoom = () => {
    setZoomDomain(null);
    setRefAreaLeft(null);
    setRefAreaRight(null);
  };

  const statusInfo = useMemo(() => {
    return getPowerTrendStatus({
      isGridLive,
      isBessLive,
      isLive,
      hasData,
      description,
      lastReportedTime,
      dateFormat,
      timeFormat,
      timeZone,
    });
  }, [isGridLive, isBessLive, isLive, hasData, description, lastReportedTime, dateFormat, timeFormat, timeZone]);

  const chartData = useMemo(() => {
    return data.map(pt => ({
      ...pt,
      grid: pt.grid !== undefined && pt.grid !== null && Number.isFinite(pt.grid) ? (isMW ? pt.grid / 1000 : pt.grid) : null,
      bess: pt.bess !== undefined && pt.bess !== null && Number.isFinite(pt.bess) ? (isMW ? pt.bess / 1000 : pt.bess) : null,
      solar: pt.solar !== undefined && pt.solar !== null && Number.isFinite(pt.solar) ? (isMW ? pt.solar / 1000 : pt.solar) : null,
      soc: pt.soc !== undefined && pt.soc !== null && Number.isFinite(pt.soc) ? pt.soc : null,
    }));
  }, [data, isMW]);
  
  const durationMs = activeDomain[1] - activeDomain[0];
  const durationHours = durationMs / (1000 * 60 * 60);
  const durationDays = durationHours / 24;

  let tickIntervalMinutes = 60;
  if (durationHours <= 0.5) {
    tickIntervalMinutes = 5;
  } else if (durationHours <= 1.5) {
    tickIntervalMinutes = 15;
  } else if (durationHours < 4) {
    tickIntervalMinutes = 30;
  } else if (durationHours <= 26) {
    tickIntervalMinutes = 60;
  } else if (durationDays <= 7) {
    tickIntervalMinutes = 12 * 60;
  } else if (durationDays <= 31) {
    tickIntervalMinutes = 24 * 60;
  } else {
    tickIntervalMinutes = 7 * 24 * 60;
  }

  const tickIntervalMs = tickIntervalMinutes * 60 * 1000;
  const xTicks: number[] = [];
  let startTs = getNextHourInTz(activeDomain[0], timeZone);
  if (tickIntervalMinutes < 60) {
    while (startTs - tickIntervalMs >= activeDomain[0]) {
      startTs -= tickIntervalMs;
    }
  }
  for (let t = startTs; t <= activeDomain[1]; t += tickIntervalMs) {
    xTicks.push(t);
  }

  const formatZoomTime = (ts: number) => {
    const parts = getDateParts(new Date(ts), timeZone);
    return `${parts.hours24.toString().padStart(2, '0')}:${parts.minutes}`;
  };

  const handleLegendMouseEnter = (o: any) => {
    const { dataKey } = o;
    setHoveredLine(dataKey);
  };

  const handleLegendMouseLeave = () => {
    setHoveredLine(null);
  };

  const getLineOpacity = (dataKey: string) => {
    if (!hoveredLine) return 1;
    return hoveredLine === dataKey ? 1 : 0.3;
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-brand-light/40 p-6 flex flex-col h-full w-full">
      <div className="mb-6 flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="text-lg font-bold text-brand-dark">{title}</h3>
            {hasData && (
              statusInfo.badgeType === 'live' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {statusInfo.badgeLabel}
                </span>
              ) : statusInfo.badgeType === 'partial' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  {statusInfo.badgeLabel}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-text-secondary border border-brand-light/40">
                  {statusInfo.badgeLabel}
                </span>
              )
            )}
            {reportingCoverage && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                {reportingCoverage}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-1">
            {statusInfo.subtitle}
          </p>
        </div>

        <div className="power-trend-header-actions">
          {hasData && (
            <div className="power-trend-dropdown" ref={filterDropdownRef}>
              <button
                type="button"
                aria-label="Filter chart fields"
                aria-expanded={isFilterOpen}
                aria-haspopup="listbox"
                onClick={() => setIsFilterOpen((prev) => !prev)}
                className="power-trend-field-trigger"
              >
                <span>{getFilterButtonLabel()}</span>
                <span className="power-trend-dropdown-arrow" aria-hidden="true">
                  {isFilterOpen ? '▲' : '▼'}
                </span>
              </button>

              {isFilterOpen && (
                <div className="power-trend-dropdown-menu" role="listbox" aria-multiselectable="true">
                  <label className="power-trend-dropdown-option power-trend-dropdown-option-all">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={handleToggleAllFields}
                    />
                    <span>All Fields</span>
                  </label>

                  {POWER_TREND_FIELDS.map((field) => (
                    <label key={field.key} className="power-trend-dropdown-option">
                      <input
                        type="checkbox"
                        checked={selectedFields.includes(field.key)}
                        onChange={() => handleToggleField(field.key)}
                      />
                      <span
                        className="power-trend-field-dot"
                        style={{ backgroundColor: field.color }}
                        aria-hidden="true"
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {isZoomed && effectiveZoomDomain && (
            <div className="power-trend-zoom-controls">
              <span className="power-trend-zoom-badge">
                Zoomed: {formatZoomTime(effectiveZoomDomain[0])} - {formatZoomTime(effectiveZoomDomain[1])}
              </span>
              <button
                type="button"
                onClick={handleResetZoom}
                className="power-trend-reset-btn"
              >
                ↺ Reset Zoom
              </button>
            </div>
          )}
        </div>
      </div>

      {!hasData ? (
        <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
          No telemetry data available for the selected period.
        </div>
      ) : (
        <div className="power-trend-chart-area flex-1 w-full min-h-[340px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 20, right: 20, left: 10, bottom: 20 }}
              onMouseDown={handleChartMouseDown}
              onMouseMove={handleChartMouseMove}
              onMouseUp={handleChartMouseUp}
              onMouseLeave={handleChartMouseUp}
            >
              <defs>
                <linearGradient id="colorGrid" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#334155" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#334155" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorBess" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#BFD730" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#BFD730" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorSolar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorSoc" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              
              {showLeftPowerAxis && (
                <ReferenceLine y={0} stroke="#cbd5e1" strokeDasharray="4 4" strokeWidth={1} />
              )}
              
              <XAxis
                dataKey="timestamp"
                type="number"
                domain={activeDomain}
                allowDataOverflow={true}
                ticks={xTicks}
                tickFormatter={(val) => {
                  const d = new Date(val);
                  if (durationDays > 7) {
                    return formatDateCustom(d, dateFormat, timeZone);
                  } else if (durationDays > 2) {
                    return formatDateTimeCustom(d, dateFormat, timeFormat, false, timeZone);
                  } else if (tickIntervalMinutes < 60) {
                    return formatTimeCustom(d, timeFormat, false, timeZone);
                  } else if (durationHours <= 26) {
                    const parts = getDateParts(d, timeZone);
                    if (timeFormat === '24h') {
                      return `${parts.hours24.toString().padStart(2, '0')}:00`;
                    }
                    const hours = parts.hours24;
                    const ampm = hours >= 12 ? 'PM' : 'AM';
                    const hour12 = hours % 12 || 12;
                    const paddedHour = hour12 < 10 ? `0${hour12}` : hour12;
                    return `${paddedHour} ${ampm}`;
                  }
                  return formatTimeCustom(d, timeFormat, false, timeZone);
                }}
                interval={durationHours <= 26 ? 0 : "preserveEnd"}
                minTickGap={durationHours <= 26 ? 0 : 30}
                tick={
                  durationHours <= 26 
                    ? { fill: '#888888', fontSize: 10, angle: -45, textAnchor: 'end' }
                    : { fill: '#888888', fontSize: 12 }
                }
                tickMargin={durationHours <= 26 ? 4 : 12}
                height={durationHours <= 26 ? 50 : 30}
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
              />
              <YAxis
                hide={!showLeftPowerAxis}
                label={{ value: isMW ? 'Power (MW)' : 'Power (kW)', angle: -90, position: 'insideLeft', offset: 0, fill: '#888888', fontSize: 12 }}
                tick={{ fill: '#888888', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value) => `${Number(value.toFixed(2))}`}
                width={showLeftPowerAxis ? (isMW ? 55 : 50) : 0}
                domain={([dataMin, dataMax]: any) => {
                  if (showSolarOnLeftAxis) {
                    const maxVal = Math.max(Number.isFinite(dataMax) ? dataMax : 0, 0);
                    if (isMW) {
                      const scale = Math.max(maxVal, 0.01);
                      const step = scale > 1 ? 0.5 : scale > 0.1 ? 0.05 : 0.01;
                      const rounded = Number((Math.ceil(scale / step) * step).toFixed(2));
                      return [0, rounded];
                    }
                    const scale = Math.max(maxVal, 10);
                    const rounded = Math.ceil(scale / 10) * 10;
                    return [0, rounded];
                  }
                  const safeMin = Number.isFinite(dataMin) ? dataMin : 0;
                  const safeMax = Number.isFinite(dataMax) ? dataMax : 0;
                  const maxAbs = Math.max(Math.abs(safeMin), Math.abs(safeMax));
                  if (isMW) {
                    const scale = Math.max(maxAbs, 0.01);
                    const step = scale > 1 ? 0.5 : scale > 0.1 ? 0.05 : 0.01;
                    const rounded = Number((Math.ceil(scale / step) * step).toFixed(2));
                    return [-rounded, rounded];
                  }
                  const scale = Math.max(maxAbs, 10);
                  const rounded = Math.ceil(scale / 10) * 10;
                  return [-rounded, rounded];
                }}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                hide={!showSoc}
                domain={[0, 100]}
                tick={{ fill: '#888888', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value) => `${value}%`}
                width={showSoc ? 40 : 0}
              />
              {/* Separate axis for large magnitude signals (Solar) to prevent squashing Grid/BESS */}
              <YAxis
                yAxisId="solar"
                hide={true}
                domain={[0, 'auto']}
              />
              <Tooltip
                content={
                  <CustomTooltip
                    isMW={isMW}
                    timeFormat={timeFormat}
                    dateFormat={dateFormat}
                    durationHours={durationHours}
                    timeZone={timeZone}
                  />
                }
                cursor={{ stroke: '#94a3b8', strokeWidth: 1, strokeDasharray: '4 4' }}
              />
              
              <Legend 
                verticalAlign="top" 
                align="center"
                wrapperStyle={{ paddingBottom: '20px' }} 
                iconType="circle" 
                onMouseEnter={handleLegendMouseEnter}
                onMouseLeave={handleLegendMouseLeave}
              />

              {showGrid && (
                <Area
                  type="monotone"
                  dataKey="grid"
                  name="Grid Power"
                  stroke="#334155"
                  fill="url(#colorGrid)"
                  strokeWidth={2}
                  strokeOpacity={getLineOpacity('grid')}
                  fillOpacity={getLineOpacity('grid')}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0, fill: '#334155' }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}

              {showBess && (
                <Area
                  type="monotone"
                  dataKey="bess"
                  name="BESS Power"
                  stroke="#BFD730"
                  fill="url(#colorBess)"
                  strokeWidth={2}
                  strokeOpacity={getLineOpacity('bess')}
                  fillOpacity={getLineOpacity('bess')}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0, fill: '#BFD730' }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}

              {showSolar && (
                <Area
                  yAxisId={showSolarOnLeftAxis ? 0 : 'solar'}
                  type="monotone"
                  dataKey="solar"
                  name="Solar Power"
                  stroke="#f59e0b"
                  fill="url(#colorSolar)"
                  strokeWidth={2}
                  strokeOpacity={getLineOpacity('solar')}
                  fillOpacity={getLineOpacity('solar')}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0, fill: '#f59e0b' }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}

              {showSoc && (
                <Area
                  yAxisId="right"
                  type="monotone"
                  dataKey="soc"
                  name="SOC"
                  stroke="#8b5cf6"
                  fill="url(#colorSoc)"
                  strokeWidth={2}
                  strokeOpacity={getLineOpacity('soc')}
                  fillOpacity={getLineOpacity('soc')}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0, fill: '#8b5cf6' }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}

              {refAreaLeft !== null && refAreaRight !== null && selectedFields.length > 0 && (
                <ReferenceArea
                  yAxisId={showLeftPowerAxis ? 0 : 'right'}
                  x1={Math.min(refAreaLeft, refAreaRight)}
                  x2={Math.max(refAreaLeft, refAreaRight)}
                  stroke="#BFD730"
                  strokeOpacity={0.5}
                  fill="#BFD730"
                  fillOpacity={0.2}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};