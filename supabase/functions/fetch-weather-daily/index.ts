// Supabase Edge Function: Ежедневный сбор погоды через Open-Meteo API (§ 3.18)
// Запускается 1 раз в сутки через pg_cron

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

serve(async () => {
  try {
    // По умолчанию координаты Санкт-Петербурга (можно переопределить в Secrets)
    const lat = Deno.env.get('WEATHER_LAT') || '59.9343';
    const lon = Deno.env.get('WEATHER_LON') || '30.3351';
    const tz = Deno.env.get('WEATHER_TZ') || 'Europe/Moscow';

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&daily=temperature_2m_mean,precipitation_sum,wind_speed_10m_max,sunrise,sunset,daylight_duration` +
      `&hourly=surface_pressure,relative_humidity_2m,cloud_cover&timezone=${encodeURIComponent(tz)}&past_days=1&forecast_days=1`;

    const res = await fetch(url);
    const data = await res.json();

    const idx = 0; // Вчерашний/текущий завершенный день
    const weatherDate = data.daily.time[idx];
    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / (arr.length || 1);

    const pressureHpa = avg(data.hourly.surface_pressure.slice(0, 24));
    const pressureMmhg = Number((pressureHpa * 0.750062).toFixed(2));
    const humidity = Number(avg(data.hourly.relative_humidity_2m.slice(0, 24)).toFixed(2));
    const cloud = Number(avg(data.hourly.cloud_cover.slice(0, 24)).toFixed(2));
    const daylightHours = Number((data.daily.daylight_duration[idx] / 3600).toFixed(2));

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const { error } = await supabase.from('weather_daily').upsert({
      weather_date: weatherDate,
      temp_avg_c: data.daily.temperature_2m_mean[idx],
      pressure_mmhg: pressureMmhg,
      humidity_pct: humidity,
      wind_speed_ms: data.daily.wind_speed_10m_max[idx],
      cloud_cover_pct: cloud,
      precipitation_mm: data.daily.precipitation_sum[idx],
      sunrise: data.daily.sunrise[idx],
      sunset: data.daily.sunset[idx],
      daylight_hours: daylightHours,
    });

    if (error) throw error;
    return new Response(JSON.stringify({ ok: true, weather_date: weatherDate }), { status: 200 });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
