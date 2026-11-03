import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import type { TelemetryPoint } from '../../data/marketingTelemetry';

interface BatterySOCChartProps {
  data: TelemetryPoint[];
}

export function BatterySOCChart({ data }: BatterySOCChartProps) {
  return (
    <div className="w-full h-80 bg-white p-4 rounded-2xl border border-brand-light/40 shadow-sm">
      <h3 className="text-sm font-semibold text-brand-dark mb-4 ml-2">Battery SOC (%)</h3>
      <ResponsiveContainer width="100%" height="85%">
        <LineChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8E8E8" />
          <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#888888' }} dy={10} />
          <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#888888' }} domain={[0, 100]} />
          <Tooltip 
            contentStyle={{ backgroundColor: '#FFFFFF', color: '#414141', borderRadius: '8px', border: '1px solid #888888', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '12px', fontWeight: 600 }}
            labelStyle={{ color: '#414141', fontWeight: 700, marginBottom: '4px' }}
            itemStyle={{ color: '#414141' }}
          />
          <Line type="monotone" dataKey="batterySOC" name="SOC (%)" stroke="#16a34a" strokeWidth={3} dot={false} activeDot={{ r: 6 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
